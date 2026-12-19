/**
 * Worker de anadelsol.es. Se ejecuta antes que los archivos estáticos (wrangler.jsonc › assets.run_worker_first):
 * 1. Redirecciones 301 de la web antigua (sin cadenas): /landing-colmena → /acompanamiento-tribu-colmena.
 * 2. URL canónica con 301: http → https, www → sin www, sin barra final, sin «.html», en minúsculas.
 * 3. Indexación por dominio: solo anadelsol.es se indexa; workers.dev y desarrollo llevan X-Robots-Tag: noindex.
 *    Lanzar = conectar el dominio; no hay que tocar código.
 * 4. Lo que no existe → 404 de verdad (assets.not_found_handling = 404-page).
 * /api/* queda reservado para los formularios (Iluminando la profundidad); hoy no hay ninguno.
 */
interface Env {
	ASSETS: Fetcher;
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

export default {
	async fetch(req: Request, env: Env): Promise<Response> {
		const redir = canonica(req);
		if (redir) return redir;
		const url = new URL(req.url);
		if (url.pathname.startsWith('/api/')) {
			return indexacion(req, new Response(JSON.stringify({ error: 'No encontrado' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));
		}
		return indexacion(req, await env.ASSETS.fetch(req));
	},
};
