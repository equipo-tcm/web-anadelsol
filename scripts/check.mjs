// Comprobaciones SEO/GEO sobre dist/ (npm run check). Falla si algo no cumple.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
const errores = [];
const avisos = [];
const html = readdirSync('dist').filter((f) => f.endsWith('.html'));
for (const f of html) {
	const h = readFileSync(`dist/${f}`, 'utf8');
	const t = (h.match(/<title>([^<]*)<\/title>/) ?? [])[1] ?? '';
	const d = (h.match(/<meta name="description" content="([^"]*)"/) ?? [])[1] ?? '';
	const h1 = (h.match(/<h1[\s>]/g) ?? []).length;
	const dec = (s) => s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
	if (!/<html lang="es">/.test(h)) errores.push(`${f}: lang distinto de es`);
	if (h1 !== 1) errores.push(`${f}: ${h1} H1`);
	if (f !== '404.html') {
		if (dec(t).length < 30 || dec(t).length > 60) errores.push(`${f}: título de ${dec(t).length} caracteres («${dec(t)}»)`);
		if (dec(d).length < 120 || dec(d).length > 160) errores.push(`${f}: descripción de ${dec(d).length} caracteres`);
		if (!/<link rel="canonical" href="https:\/\/anadelsol\.es[^"]*"/.test(h)) errores.push(`${f}: sin canonical`);
		if (!/application\/ld\+json/.test(h)) errores.push(`${f}: sin datos estructurados`);
	}
	if (/\/assets\/[a-z-]+-[A-Za-z0-9_]{8}\.(jpg|png)/.test(h)) errores.push(`${f}: imagen antigua sin optimizar`);
	if (/fonts\.googleapis|connect\.facebook\.net\/en_US\/fbevents\.js"/.test(h.replace(/<script[\s\S]*?<\/script>/g, ''))) errores.push(`${f}: tercero cargado fuera del consentimiento`);
	const imgs = h.match(/<img [^>]*>/g) ?? [];
	for (const i of imgs) if (!/ alt="/.test(i)) errores.push(`${f}: imagen sin alt`);
}
for (const a of ['robots.txt', 'sitemap.xml', 'llms.txt', '404.html']) if (!existsSync(`dist/${a}`)) errores.push(`falta ${a}`);
const robots = readFileSync('dist/robots.txt', 'utf8');
for (const bot of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) if (!robots.includes(bot)) errores.push(`robots.txt sin ${bot}`);
const sitemap = readFileSync('dist/sitemap.xml', 'utf8');
if (sitemap.includes('trabaja-conmigo')) errores.push('sitemap incluye /trabaja-conmigo (noindex)');
if (!/noindex/.test(readFileSync('dist/trabaja-conmigo.html', 'utf8'))) errores.push('/trabaja-conmigo sin noindex');
console.log(`Revisadas ${html.length} páginas.`);
avisos.forEach((a) => console.log('Aviso:', a));
if (errores.length) {
	errores.forEach((e) => console.error('✗', e));
	process.exit(1);
}
console.log('✓ Todo en orden');
