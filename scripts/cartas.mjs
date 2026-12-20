// Convierte las cartas (src/cartas/*.md) en src/data/cartas.json, que el Worker usa para enviarlas.
// Se ejecuta antes de compilar (npm run build). Sin dependencias: las cartas usan un Markdown mínimo (ver src/cartas/LEEME.md).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const DIR = 'src/cartas';
const errores = [];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Formato en línea: **negrita**, *cursiva*, [texto](url). */
function enLinea(s, html) {
	if (!html) return s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
	return esc(s)
		.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
		.replace(/\*(.+?)\*/g, '<em>$1</em>')
		.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}

/** Devuelve los bloques de la carta como una lista neutra; el Worker la pinta en HTML y en texto. */
function bloques(cuerpo, archivo) {
	const out = [];
	for (const parrafo of cuerpo.trim().split(/\n\s*\n/)) {
		const lineas = parrafo.split('\n').map((l) => l.trimEnd());
		const boton = parrafo.trim().match(/^\[\[\s*(.+?)\s*\|\s*(.+?)\s*\]\]$/);
		if (boton) out.push({ tipo: 'boton', texto: boton[1], url: boton[2] });
		else if (/^# /.test(lineas[0]) && lineas.length === 1) out.push({ tipo: 'titulo', html: enLinea(lineas[0].slice(2), true), texto: lineas[0].slice(2) });
		else {
			// Texto y listas pueden ir seguidos en el mismo párrafo: se separan en tramos
			let tramo = [];
			const cerrar = () => {
				if (!tramo.length) return;
				if (/^- /.test(tramo[0])) out.push({ tipo: 'lista', items: tramo.map((l) => ({ html: enLinea(l.slice(2), true), texto: enLinea(l.slice(2), false) })) });
				else out.push({ tipo: 'parrafo', html: tramo.map((l) => enLinea(l, true)).join('<br />'), texto: tramo.map((l) => enLinea(l, false)).join('\n') });
				tramo = [];
			};
			for (const l of lineas) {
				if (/^#/.test(l)) errores.push(`${archivo}: el título va solo en su párrafo`);
				if (tramo.length && /^- /.test(l) !== /^- /.test(tramo[0])) cerrar();
				tramo.push(l);
			}
			cerrar();
		}
	}
	return out;
}

const cartas = [];
for (const archivo of readdirSync(DIR).filter((f) => f.endsWith('.md') && f !== 'LEEME.md').sort()) {
	const crudo = readFileSync(`${DIR}/${archivo}`, 'utf8');
	const m = crudo.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
	if (!m) {
		errores.push(`${archivo}: falta la cabecera entre ---`);
		continue;
	}
	const cab = Object.fromEntries(
		m[1].split('\n').filter(Boolean).map((l) => {
			const i = l.indexOf(':');
			return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
		}),
	);
	for (const campo of ['id', 'secuencia', 'orden', 'cuando', 'asunto', 'estado']) if (!cab[campo]) errores.push(`${archivo}: falta «${campo}»`);
	if (!['captacion', 'inscritas'].includes(cab.secuencia)) errores.push(`${archivo}: secuencia «${cab.secuencia}» no válida`);
	if (!['borrador', 'validada'].includes(cab.estado)) errores.push(`${archivo}: estado «${cab.estado}» no válido`);
	if (cab.secuencia === 'captacion' && !/^\d+$/.test(cab.cuando)) errores.push(`${archivo}: en captación, «cuando» son días (número)`);
	if (cab.secuencia === 'inscritas' && !/^(pago|cierre\+\d+|taller-\d+)$/.test(cab.cuando)) errores.push(`${archivo}: «cuando» debe ser pago, cierre+N o taller-N`);
	const cuerpo = bloques(m[2], archivo);
	if (cab.estado === 'validada' && /PENDIENTE/.test(m[2])) errores.push(`${archivo}: está validada pero tiene texto PENDIENTE`);
	cartas.push({
		id: cab.id,
		secuencia: cab.secuencia,
		orden: Number(cab.orden),
		cuando: cab.cuando,
		asunto: cab.asunto,
		preheader: cab.preheader ?? '',
		firma: cab.firma ?? '',
		venta: cab.venta === 'si',
		estado: cab.estado,
		bloques: cuerpo,
	});
}
const ids = cartas.map((c) => c.id);
for (const id of ids.filter((x, i) => ids.indexOf(x) !== i)) errores.push(`id repetido: ${id}`);

if (errores.length) {
	console.error('✗ Cartas:\n  ' + errores.join('\n  '));
	process.exit(1);
}
writeFileSync('src/data/cartas.json', JSON.stringify({ cartas }, null, '\t') + '\n');
const pend = cartas.filter((c) => c.estado !== 'validada').map((c) => c.id);
console.log(`Cartas: ${cartas.length} (${cartas.length - pend.length} validadas${pend.length ? `; en borrador: ${pend.join(', ')}` : ''})`);
