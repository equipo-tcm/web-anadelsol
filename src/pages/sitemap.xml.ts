import type { APIRoute } from 'astro';
import { paginas } from '../lib/paginas';
// Solo las páginas indexables (sin /trabaja-conmigo). Lastmod: fecha de compilación.
export const GET: APIRoute = ({ site }) => {
	const hoy = new Date().toISOString().slice(0, 10);
	const urls = paginas
		.filter((p) => p.indexar)
		.map((p) => `  <url><loc>${new URL(p.url, site)}</loc><lastmod>${hoy}</lastmod></url>`)
		.join('\n');
	return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, {
		headers: { 'Content-Type': 'application/xml; charset=utf-8' },
	});
};
