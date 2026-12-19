/**
 * Worker de anadelsol.es. Se ejecuta antes que los archivos estáticos (wrangler.jsonc › assets.run_worker_first):
 * 1. Redirecciones 301 de la web antigua (sin cadenas): /landing-colmena → /acompanamiento-tribu-colmena.
 * 2. URL canónica con 301: http → https, www → sin www, sin barra final, sin «.html», en minúsculas.
 * 3. Indexación por dominio: solo anadelsol.es se indexa; workers.dev y desarrollo llevan X-Robots-Tag: noindex.
 *    Lanzar = conectar el dominio; no hay que tocar código.
 * 4. Lo que no existe → 404 de verdad (assets.not_found_handling = 404-page).
 * 5. POST /api/suscribir: alta en las cartas de DEL SOL (landing /descubre) → lista de Brevo.
 */
interface Env {
	ASSETS: Fetcher;
	/** Secreto. Clave API v3 de Brevo. Producción y Previews se configuran por separado en Cloudflare. */
	BREVO_API_KEY?: string;
	/** Variable. Id numérico de la lista «01 Captación» de Brevo, la que dispara la automatización de las cartas. */
	BREVO_LISTA_CARTAS?: string;
	/** Variable opcional. «si» cuando existan en Brevo los atributos FECHA_ALTA (fecha) y ORIGEN (texto). */
	BREVO_ATRIBUTOS?: string;
}

const DOMINIO = 'anadelsol.es';
const CON_WWW = 'www.anadelsol.es';

/** Redirecciones de la web antigua. Clave en minúsculas y sin barra final. */
const REDIRECCIONES: Record<string, string> = {
	'/landing-colmena': '/acompanamiento-tribu-colmena',
};

const r301 = (url: URL) => new Response(null, { status: 301, headers: { Location: url.toString(), 'Cache-Control': 'public, max-age=3600' } });

function canonica(req: Request): Response | null {
	if (req.method !== 'GET' && req.method !== 'HEAD') return null;
	const url = new URL(req.url);
	let cambia = false;
	if (url.hostname === CON_WWW) {
		url.hostname = DOMINIO;
		cambia = true;
	}
	if (url.hostname === DOMINIO && url.protocol === 'http:') {
		url.protocol = 'https:';
		cambia = true;
	}
	let ruta = url.pathname;
	if (!ruta.startsWith('/api/') && !ruta.startsWith('/_astro/') && !ruta.startsWith('/cdn-cgi/')) {
		ruta = ruta.replace(/\/index\.html$/i, '/').replace(/\.html$/i, '');
		if (ruta.length > 1) ruta = ruta.replace(/\/+$/, '');
		const clave = ruta.toLowerCase();
		// Redirección de la web antigua: un solo salto, aunque llegue con mayúsculas o barra final
		if (REDIRECCIONES[clave]) ruta = REDIRECCIONES[clave];
		else if (!/\.[a-z0-9]{2,5}$/i.test(ruta) && ruta !== clave) ruta = clave;
		if (ruta === '') ruta = '/';
	}
	if (ruta !== url.pathname) {
		url.pathname = ruta;
		cambia = true;
	}
	return cambia ? r301(url) : null;
}

function indexacion(req: Request, res: Response): Response {
	if (new URL(req.url).hostname === DOMINIO) return res;
	const r = new Response(res.body, res);
	r.headers.set('X-Robots-Tag', 'noindex');
	return r;
}

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

/** Respuesta del formulario: 303 a la página que toca (funciona sin JavaScript). */
const volver = (req: Request, ruta: string) => {
	const r = new Response(null, { status: 303, headers: { Location: new URL(ruta, req.url).toString(), 'Cache-Control': 'no-store' } });
	return r;
};

async function suscribir(req: Request, env: Env): Promise<Response> {
	if (req.method !== 'POST') return new Response('Método no permitido', { status: 405, headers: { Allow: 'POST' } });
	// Solo formularios de esta misma web
	const origen = req.headers.get('Origin');
	if (origen && new URL(origen).host !== new URL(req.url).host) return new Response('Origen no permitido', { status: 403 });
	let datos: FormData;
	try {
		datos = await req.formData();
	} catch {
		return volver(req, '/descubre?error#cartas');
	}
	const email = String(datos.get('email') ?? '').trim().toLowerCase();
	const consentimiento = datos.get('consentimiento') === 'si';
	const trampa = String(datos.get('web') ?? '');
	const t = Number(datos.get('t') ?? 0);
	// Bots: campo trampa relleno o envío en menos de 2 s desde que se pintó la página → se finge éxito y no se guarda nada
	if (trampa || (t > 0 && Date.now() - t < 2000)) return volver(req, '/descubre/gracias');
	if (!EMAIL.test(email) || email.length > 254 || !consentimiento) return volver(req, '/descubre?error#cartas');

	const lista = Number(env.BREVO_LISTA_CARTAS);
	if (!env.BREVO_API_KEY || !lista) {
		// Sin Brevo configurado: en producción es un error; en desarrollo, modo prueba (no se guarda nada)
		if (new URL(req.url).hostname === DOMINIO) {
			console.error('suscribir: falta BREVO_API_KEY o BREVO_LISTA_CARTAS en producción');
			return volver(req, '/descubre?error#cartas');
		}
		console.log('suscribir: modo prueba, sin Brevo');
		return volver(req, '/descubre/gracias?ok&prueba');
	}

	const cuerpo: Record<string, unknown> = { email, listIds: [lista], updateEnabled: true };
	if (env.BREVO_ATRIBUTOS === 'si') {
		cuerpo.attributes = {
			FECHA_ALTA: new Date().toISOString().slice(0, 10),
			ORIGEN: String(datos.get('origen') ?? 'directo').slice(0, 60),
		};
	}
	let r: Response;
	try {
		r = await fetch('https://api.brevo.com/v3/contacts', {
			method: 'POST',
			headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify(cuerpo),
		});
	} catch (e) {
		console.error('suscribir: no se pudo llamar a Brevo', String(e));
		return volver(req, '/descubre?error#cartas');
	}
	// 201 = contacto nuevo; 204 = ya existía y se ha actualizado. En los dos casos, misma respuesta
	// (no se revela si el email ya estaba). La automatización de Brevo solo se dispara una vez por contacto.
	if (r.status === 201 || r.status === 204) return volver(req, '/descubre/gracias?ok');
	console.error('suscribir: Brevo respondió', r.status, (await r.text()).slice(0, 300));
	return volver(req, '/descubre?error#cartas');
}

export default {
	async fetch(req: Request, env: Env): Promise<Response> {
		const redir = canonica(req);
		if (redir) return redir;
		const url = new URL(req.url);
		if (url.pathname === '/api/suscribir') return indexacion(req, await suscribir(req, env));
		if (url.pathname.startsWith('/api/')) {
			return indexacion(req, new Response(JSON.stringify({ error: 'No encontrado' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));
		}
		return indexacion(req, await env.ASSETS.fetch(req));
	},
};
