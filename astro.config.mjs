// @ts-check
import { defineConfig } from 'astro/config';

// URLs como en la web de Replit: dominio sin www y sin barra final (/sesiones1-1, no /sesiones1-1/).
// Cada página se genera como archivo .html y Cloudflare la sirve sin extensión (wrangler.jsonc → assets.html_handling).
export default defineConfig({
	site: 'https://anadelsol.es',
	trailingSlash: 'never',
	build: { format: 'file' },
});
