/**
 * Worker de anadelsol.es. Se ejecuta antes que los archivos estáticos (wrangler.jsonc › assets.run_worker_first):
 * 1. Redirecciones 301 de la web antigua (sin cadenas): /landing-colmena → /acompanamiento-tribu-colmena.
 * 2. URL canónica con 301: http → https, www → sin www, sin barra final, sin «.html», en minúsculas.
 * 3. Indexación por dominio: solo anadelsol.es se indexa; workers.dev y desarrollo llevan X-Robots-Tag: noindex.
 *    Lanzar = conectar el dominio; no hay que tocar código.
 * 4. Lo que no existe → 404 de verdad (assets.not_found_handling = 404-page).
 * 5. POST /api/suscribir: alta en las cartas de DEL SOL (landing /descubre) → lista de Brevo.
 * 6. /iluminando-la-profundidad: deja solo la convocatoria vigente según la fecha (src/data/ediciones.json).
 * 7. POST /api/checkout: pago con Stripe Checkout de la edición vigente.
 * 8. POST /api/stripe-webhook: pago completado → alta en la lista de inscritas de Brevo (la confirmación la envía Brevo).
 */
import datosEdiciones from '../src/data/ediciones.json';
interface Env {
	ASSETS: Fetcher;
	/** Secreto. Clave API v3 de Brevo. Producción y Previews se configuran por separado en Cloudflare. */
	BREVO_API_KEY?: string;
	/** Variable. Id numérico de la lista «01 Captación» de Brevo, la que dispara la automatización de las cartas. */
	BREVO_LISTA_CARTAS?: string;
	/** Variable opcional. «si» cuando existan en Brevo los atributos FECHA_ALTA (fecha) y ORIGEN (texto). */
	BREVO_ATRIBUTOS?: string;
	/** Variable. Id de la lista de inscritas de Brevo, si la edición no tiene la suya en ediciones.json (lista_brevo). */
	BREVO_LISTA_INSCRITAS?: string;
	/** Secreto. Clave secreta de Stripe (sk_test_… en Previews, sk_live_… en producción). */
	STRIPE_SECRET_KEY?: string;
	/** Secreto. Secreto de firma del webhook de Stripe (whsec_…). */
	STRIPE_WEBHOOK_SECRET?: string;
}

interface Edicion {
	id: string;
	fecha: string;
	hora: string | null;
	cierre: string;
	precio_eur: number;
	lista_brevo: number | null;
}
const EDICIONES = datosEdiciones.ediciones as Edicion[];
const edicionVigente = (ahora = Date.now()) => EDICIONES.find((e) => new Date(e.cierre).getTime() > ahora) ?? null;
const nombreEdicion = (e: Edicion) => {
	const f = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
		.format(new Date(`${e.fecha}T12:00:00+01:00`))
		.replace(',', '');
	return `Iluminando la profundidad · ${f}${e.hora ? `, ${e.hora} h` : ''}`;
};

/** Deja en la landing del taller solo la convocatoria vigente (o el bloque «sin convocatoria»). */
async function convocatoria(res: Response): Promise<Response> {
	if (!(res.headers.get('Content-Type') ?? '').includes('text/html')) return res;
	const vigente = edicionVigente();
	const r = new HTMLRewriter()
		.on('[data-convocatoria]', {
			element(el) {
				if (!vigente || el.getAttribute('data-edicion') !== vigente.id) el.remove();
			},
		})
		.on('[data-sin-convocatoria]', {
			element(el) {
				if (vigente) el.remove();
			},
		})
		.transform(res);
	const h = new Response(r.body, r);
	h.headers.set('Cache-Control', 'no-store');
	return h;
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

const altaBrevo = async (env: Env, email: string, lista: number, atributos?: Record<string, string>) =>
	fetch('https://api.brevo.com/v3/contacts', {
		method: 'POST',
		headers: { 'api-key': env.BREVO_API_KEY ?? '', 'Content-Type': 'application/json', Accept: 'application/json' },
		body: JSON.stringify({ email, listIds: [lista], updateEnabled: true, ...(atributos && env.BREVO_ATRIBUTOS === 'si' ? { attributes: atributos } : {}) }),
	});

/** POST /api/checkout: crea la sesión de pago de Stripe de la edición vigente y redirige a ella. */
async function checkout(req: Request, env: Env): Promise<Response> {
	if (req.method !== 'POST') return new Response('Método no permitido', { status: 405, headers: { Allow: 'POST' } });
	const origen = req.headers.get('Origin');
	if (origen && new URL(origen).host !== new URL(req.url).host) return new Response('Origen no permitido', { status: 403 });
	const error = () => volver(req, '/iluminando-la-profundidad?error#reserva');
	let datos: FormData;
	try {
		datos = await req.formData();
	} catch {
		return error();
	}
	const vigente = edicionVigente();
	// La edición del formulario tiene que ser la vigente y reservable (por si la página se quedó abierta tras el cierre)
	if (!vigente || !vigente.hora || datos.get('edicion') !== vigente.id) return volver(req, '/iluminando-la-profundidad#reserva');
	if (datos.get('condiciones') !== 'si' || datos.get('grabacion') !== 'si') return error();

	const base = new URL(req.url).origin;
	if (!env.STRIPE_SECRET_KEY) {
		if (new URL(req.url).hostname === DOMINIO) {
			console.error('checkout: falta STRIPE_SECRET_KEY en producción');
			return error();
		}
		return volver(req, '/reserva/confirmada?prueba');
	}
	const p = new URLSearchParams({
		mode: 'payment',
		locale: 'es',
		'line_items[0][quantity]': '1',
		'line_items[0][price_data][currency]': 'eur',
		'line_items[0][price_data][unit_amount]': String(Math.round(vigente.precio_eur * 100)),
		'line_items[0][price_data][product_data][name]': nombreEdicion(vigente),
		'line_items[0][price_data][product_data][description]': 'Taller online por Zoom, 2 horas. Primera etapa de la expedición DEL SOL.',
		success_url: `${base}/reserva/confirmada?session_id={CHECKOUT_SESSION_ID}`,
		cancel_url: `${base}/iluminando-la-profundidad?cancelado#reserva`,
		'metadata[edicion]': vigente.id,
		'metadata[acepta_condiciones]': 'si',
		'metadata[consiente_grabacion]': 'si',
		'payment_intent_data[metadata][edicion]': vigente.id,
		'payment_intent_data[description]': nombreEdicion(vigente),
		// La sesión caduca al cierre de inscripciones (mínimo de Stripe: 30 minutos; máximo: 24 horas)
		expires_at: String(Math.floor(Math.min(Math.max(new Date(vigente.cierre).getTime(), Date.now() + 31 * 60e3), Date.now() + 23.5 * 3600e3) / 1000)),
	});
	let r: Response;
	try {
		r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
			method: 'POST',
			headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
			body: p,
		});
	} catch (e) {
		console.error('checkout: no se pudo llamar a Stripe', String(e));
		return error();
	}
	const j = (await r.json().catch(() => ({}))) as { url?: string; error?: { message?: string } };
	if (!r.ok || !j.url) {
		console.error('checkout: Stripe respondió', r.status, j.error?.message);
		return error();
	}
	return new Response(null, { status: 303, headers: { Location: j.url, 'Cache-Control': 'no-store' } });
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** Comprueba la firma Stripe-Signature (t=…,v1=…) con el secreto del webhook. Tolerancia: 5 minutos. */
async function firmaValida(cuerpo: string, cabecera: string | null, secreto: string): Promise<boolean> {
	if (!cabecera) return false;
	const partes = Object.fromEntries(cabecera.split(',').map((x) => x.split('=') as [string, string]));
	const t = Number(partes.t);
	const firmas = cabecera.split(',').filter((x) => x.startsWith('v1=')).map((x) => x.slice(3));
	if (!t || !firmas.length || Math.abs(Date.now() / 1000 - t) > 300) return false;
	const clave = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const esperada = hex(await crypto.subtle.sign('HMAC', clave, new TextEncoder().encode(`${t}.${cuerpo}`)));
	return firmas.some((f) => f.length === esperada.length && crypto.subtle.timingSafeEqual(new TextEncoder().encode(f), new TextEncoder().encode(esperada)));
}

/** POST /api/stripe-webhook: checkout.session.completed pagado → contacto en la lista de inscritas de su edición. */
async function webhook(req: Request, env: Env): Promise<Response> {
	if (req.method !== 'POST') return new Response('Método no permitido', { status: 405 });
	if (!env.STRIPE_WEBHOOK_SECRET) return new Response('Webhook sin configurar', { status: 503 });
	const cuerpo = await req.text();
	if (!(await firmaValida(cuerpo, req.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET))) return new Response('Firma no válida', { status: 400 });
	const ev = JSON.parse(cuerpo) as { type: string; data: { object: { payment_status?: string; metadata?: Record<string, string>; customer_details?: { email?: string } } } };
	if (ev.type !== 'checkout.session.completed' && ev.type !== 'checkout.session.async_payment_succeeded') return new Response('ok');
	const s = ev.data.object;
	if (s.payment_status !== 'paid') return new Response('ok');
	const email = s.customer_details?.email?.toLowerCase();
	const edicion = EDICIONES.find((e) => e.id === s.metadata?.edicion);
	const lista = edicion?.lista_brevo ?? Number(env.BREVO_LISTA_INSCRITAS);
	if (!email || !lista || !env.BREVO_API_KEY) {
		console.error('webhook: falta email, lista de inscritas o BREVO_API_KEY', { edicion: s.metadata?.edicion });
		return new Response('Falta configuración', { status: 500 }); // Stripe lo reintentará
	}
	const r = await altaBrevo(env, email, lista, { EDICION: edicion?.id ?? '', FECHA_ALTA: new Date().toISOString().slice(0, 10) });
	if (r.status === 201 || r.status === 204) return new Response('ok');
	console.error('webhook: Brevo respondió', r.status, (await r.text()).slice(0, 300));
	return new Response('Error en Brevo', { status: 502 }); // Stripe lo reintentará
}

export default {
	async fetch(req: Request, env: Env): Promise<Response> {
		const redir = canonica(req);
		if (redir) return redir;
		const url = new URL(req.url);
		if (url.pathname === '/api/suscribir') return indexacion(req, await suscribir(req, env));
		if (url.pathname === '/api/checkout') return indexacion(req, await checkout(req, env));
		if (url.pathname === '/api/stripe-webhook') return webhook(req, env);
		if (url.pathname.startsWith('/api/')) {
			return indexacion(req, new Response(JSON.stringify({ error: 'No encontrado' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));
		}
		const res = await env.ASSETS.fetch(req);
		if (url.pathname === '/iluminando-la-profundidad') return indexacion(req, await convocatoria(res));
		return indexacion(req, res);
	},
};
