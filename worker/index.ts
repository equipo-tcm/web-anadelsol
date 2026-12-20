/**
 * Worker de anadelsol.es. Se ejecuta antes que los archivos estáticos (wrangler.jsonc › assets.run_worker_first):
 * 1. Redirecciones 301 de la web antigua (sin cadenas): /landing-colmena → /acompanamiento-tribu-colmena.
 * 2. URL canónica con 301: http → https, www → sin www, sin barra final, sin «.html», en minúsculas.
 * 3. Indexación por dominio: solo anadelsol.es se indexa; workers.dev y desarrollo llevan X-Robots-Tag: noindex.
 *    Lanzar = conectar el dominio; no hay que tocar código.
 * 4. Lo que no existe → 404 de verdad (assets.not_found_handling = 404-page).
 * 5. POST /api/suscribir: alta en las cartas de DEL SOL (landings /descubre y del taller) → D1 + primera carta.
 * 6. /iluminando-la-profundidad: deja solo la convocatoria vigente según la fecha (src/data/ediciones.json).
 * 7. POST /api/checkout: pago con Stripe Checkout de la edición vigente.
 * 8. POST /api/stripe-webhook: pago completado → inscripción en D1 + confirmación y cartas de inscritas.
 * 9. /baja y POST /api/baja: baja de las cartas (también la de un clic de Gmail y Apple Mail).
 * 10. POST /api/correo-eventos: rebotes y quejas avisados por Resend.
 * 11. Cron cada 15 minutos (y POST /api/interno/procesar con token): envía las cartas que toquen (worker/cartas.ts).
 */
import datosEdiciones from '../src/data/ediciones.json';
import { alta, baja, incidencia, inscribir, procesar, type EnvCartas } from './cartas';
import { firmaBajaValida, firmaResendValida } from './correo';

interface Env extends EnvCartas {
	ASSETS: Fetcher;
	/** Secreto. Token para lanzar el envío a mano (POST /api/interno/procesar). Sin él, ese endpoint no existe. */
	PROCESAR_TOKEN?: string;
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
	zoom: string | null;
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

async function suscribir(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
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

	if (!env.DB) {
		// Sin base de datos: en producción es un error; en desarrollo, modo prueba (no se guarda nada)
		if (new URL(req.url).hostname === DOMINIO) {
			console.error('suscribir: falta la base de datos (binding DB) en producción');
			return volver(req, '/descubre?error#cartas');
		}
		return volver(req, '/descubre/gracias?ok&prueba');
	}
	try {
		const id = await alta(env.DB, email, String(datos.get('origen') ?? 'directo').slice(0, 60), CONSENTIMIENTO);
		// La primera carta sale ya (si está validada), sin esperar al cron
		ctx.waitUntil(procesar({ ...env, WEB_URL: env.WEB_URL ?? new URL(req.url).origin }, { contactoId: id }).catch((e) => console.error('suscribir: envío', String(e))));
	} catch (e) {
		console.error('suscribir: no se pudo guardar', String(e));
		return volver(req, '/descubre?error#cartas');
	}
	// Misma respuesta si el email ya estaba (no se revela) y sin repetir cartas ya enviadas
	return volver(req, `/descubre/gracias?ok${env.RESEND_API_KEY ? '' : '&prueba'}`);
}

/** Texto de la casilla que se aceptó (queda guardado con cada alta como prueba del consentimiento). */
const CONSENTIMIENTO =
	'Acepto recibir las cartas y otras comunicaciones de DEL SOL por email, y la política de privacidad. (v1, 20/12/2026)';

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

/** POST /api/stripe-webhook: checkout.session.completed pagado → inscripción y cartas de inscritas. */
async function webhook(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
	if (req.method !== 'POST') return new Response('Método no permitido', { status: 405 });
	if (!env.STRIPE_WEBHOOK_SECRET) return new Response('Webhook sin configurar', { status: 503 });
	const cuerpo = await req.text();
	if (!(await firmaValida(cuerpo, req.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET))) return new Response('Firma no válida', { status: 400 });
	const ev = JSON.parse(cuerpo) as {
		type: string;
		data: { object: { id: string; payment_status?: string; amount_total?: number; metadata?: Record<string, string>; customer_details?: { email?: string } } };
	};
	if (ev.type !== 'checkout.session.completed' && ev.type !== 'checkout.session.async_payment_succeeded') return new Response('ok');
	const s = ev.data.object;
	if (s.payment_status !== 'paid') return new Response('ok');
	const email = s.customer_details?.email?.toLowerCase();
	if (!email || !env.DB) {
		console.error('webhook: falta email o base de datos', { sesion: s.id });
		return new Response('Falta configuración', { status: 500 }); // Stripe lo reintentará
	}
	const id = await inscribir(env.DB, {
		email,
		edicion: s.metadata?.edicion ?? '',
		sesion: s.id,
		importe: s.amount_total ?? null,
		condiciones: s.metadata?.acepta_condiciones ?? '',
		grabacion: s.metadata?.consiente_grabacion ?? '',
	});
	if (!id) {
		console.error('webhook: edición desconocida', s.metadata?.edicion, s.id);
		return new Response('Edición desconocida', { status: 500 });
	}
	ctx.waitUntil(procesar(env, { contactoId: id }).catch((e) => console.error('webhook: envío', String(e))));
	return new Response('ok');
}

/** Página de baja (GET /baja) y baja (POST /api/baja, también la de un clic de los gestores de correo). */
async function bajaCartas(req: Request, env: Env): Promise<Response> {
	const url = new URL(req.url);
	const c = url.searchParams.get('c') ?? '';
	const f = url.searchParams.get('f') ?? '';
	const secreto = env.CORREO_SECRETO ?? (env.RESEND_API_KEY ? '' : 'modo-prueba');
	const valida = !!(secreto && /^[0-9a-f-]{36}$/.test(c) && (await firmaBajaValida(c, f, secreto)));
	if (req.method === 'POST' && url.pathname === '/api/baja') {
		if (!valida || !env.DB) return paginaBaja('error', 400);
		const unClic = (await req.text()).includes('List-Unsubscribe=One-Click');
		await baja(env.DB, c);
		// Un clic desde Gmail o Apple Mail: basta con un 200. Desde la página: la confirmación.
		return unClic ? new Response('ok') : paginaBaja('hecho');
	}
	if (url.pathname === '/api/baja') return volver(req, `/baja?c=${c}&f=${f}`);
	return paginaBaja(valida ? 'confirmar' : 'error', valida ? 200 : 400, `/api/baja?c=${c}&f=${f}`);
}

function paginaBaja(estado: 'confirmar' | 'hecho' | 'error', status = 200, accion = ''): Response {
	const contenido = {
		confirmar: `<h1>¿Dejar de recibir las cartas?</h1><p>No te llegará ninguna carta más de DEL SOL. Si te has inscrito en un taller, seguirás recibiendo lo necesario para asistir.</p><form method="post" action="${accion}"><button type="submit">Sí, darme de baja</button></form><p class="p"><a href="/">No, volver a la web</a></p>`,
		hecho: `<h1>Hecho</h1><p>Ya no recibirás más cartas. Gracias por haber leído hasta aquí.</p><p>Si un día quieres volver, en <a href="/descubre">anadelsol.es/descubre</a> te puedes apuntar de nuevo.</p><p class="firma">Ana</p>`,
		error: `<h1>Este enlace no funciona</h1><p>Puede que esté incompleto. Usa el enlace «Darme de baja» del final de cualquier carta, o escribe a <a href="mailto:hola@anadelsol.es">hola@anadelsol.es</a> y te doy de baja yo.</p>`,
	}[estado];
	const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Baja de las cartas · DEL SOL</title>
<style>body{margin:0;min-height:100vh;background:#f1ede9;color:#1e3147;font:300 17px/1.8 system-ui,-apple-system,'Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center;padding:24px}main{max-width:32rem;background:#fbf9f6;padding:48px 32px;text-align:center}h1{font:400 1.8rem/1.3 Georgia,serif;margin:0 0 20px}p{color:#3f4a57;margin:0 0 18px}a{color:#1e3147}button{margin-top:8px;padding:14px 26px;background:#1e3147;color:#fff;border:0;font:500 .8rem/1 system-ui,sans-serif;letter-spacing:.15em;text-transform:uppercase;cursor:pointer}button:focus-visible,a:focus-visible{outline:2px solid #86632b;outline-offset:3px}.p{margin-top:24px;font-size:.9rem}.firma{font:italic 1.2rem Georgia,serif;color:#1e3147}.marca{letter-spacing:.4em;font-size:.75rem;color:#86632b;margin-bottom:28px}</style></head>
<body><main><p class="marca">DEL SOL</p>${contenido}</main></body></html>`;
	return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

/** POST /api/correo-eventos: rebotes y quejas de spam avisados por Resend. */
async function eventosCorreo(req: Request, env: Env): Promise<Response> {
	if (req.method !== 'POST') return new Response('Método no permitido', { status: 405 });
	if (!env.RESEND_WEBHOOK_SECRET || !env.DB) return new Response('Sin configurar', { status: 503 });
	const cuerpo = await req.text();
	if (!(await firmaResendValida(cuerpo, req.headers, env.RESEND_WEBHOOK_SECRET))) return new Response('Firma no válida', { status: 400 });
	const ev = JSON.parse(cuerpo) as { type: string; data?: { to?: string[] } };
	const tipo = ev.type === 'email.bounced' ? 'rebotado' : ev.type === 'email.complained' ? 'queja' : null;
	if (tipo) for (const email of ev.data?.to ?? []) await incidencia(env.DB, email, tipo);
	return new Response('ok');
}

/** POST /api/interno/procesar (Authorization: Bearer PROCESAR_TOKEN): envía ya lo pendiente. Fuera de producción admite ?ahora=ISO para probar fechas. */
async function procesarAMano(req: Request, env: Env): Promise<Response> {
	if (!env.PROCESAR_TOKEN || req.method !== 'POST' || req.headers.get('Authorization') !== `Bearer ${env.PROCESAR_TOKEN}`) {
		return new Response(JSON.stringify({ error: 'No encontrado' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
	}
	const url = new URL(req.url);
	const ahora = url.hostname !== DOMINIO && url.searchParams.get('ahora') ? new Date(url.searchParams.get('ahora')!) : undefined;
	const r = await procesar({ ...env, WEB_URL: env.WEB_URL ?? url.origin }, { ahora });
	return new Response(JSON.stringify(r), { headers: { 'Content-Type': 'application/json' } });
}

export default {
	async scheduled(_ev: ScheduledController, env: Env, ctx: ExecutionContext) {
		ctx.waitUntil(
			procesar(env).then(
				(r) => (r.enviados || r.avisos?.length) && console.log('cartas:', JSON.stringify(r)),
				(e) => console.error('cartas: error en el envío programado', String(e)),
			),
		);
	},

	async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const redir = canonica(req);
		if (redir) return redir;
		const url = new URL(req.url);
		if (url.pathname === '/api/suscribir') return indexacion(req, await suscribir(req, env, ctx));
		if (url.pathname === '/api/checkout') return indexacion(req, await checkout(req, env));
		if (url.pathname === '/api/stripe-webhook') return webhook(req, env, ctx);
		if (url.pathname === '/api/baja' || url.pathname === '/baja') return bajaCartas(req, env);
		if (url.pathname === '/api/correo-eventos') return eventosCorreo(req, env);
		if (url.pathname === '/api/interno/procesar') return procesarAMano(req, env);
		if (url.pathname.startsWith('/api/')) {
			return indexacion(req, new Response(JSON.stringify({ error: 'No encontrado' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));
		}
		const res = await env.ASSETS.fetch(req);
		if (url.pathname === '/iluminando-la-profundidad') return indexacion(req, await convocatoria(res));
		return indexacion(req, res);
	},
};
