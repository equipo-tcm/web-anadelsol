/**
 * Contactos, secuencias y envío de las cartas. Datos en D1 (binding DB); envío en correo.ts.
 * - Alta en las cartas → se programan las cartas de captación (días desde el alta).
 * - Pago → se programan las de inscritas (fechas de su edición).
 * - Cada 15 minutos (cron) y justo después de cada alta, se envía lo que toque.
 * Reglas: en producción solo salen las cartas «validadas» (salvo CORREO_BORRADORES=si, para Previews);
 * como mucho una carta de captación por persona y día; las de servicio pasan antes que las de captación;
 * nunca se supera el límite diario (CORREO_LIMITE_DIARIO).
 */
import datosCartas from '../src/data/cartas.json';
import datosEdiciones from '../src/data/ediciones.json';
import { enviar, firmaBaja, montar, type Carta, type EnvCorreo } from './correo';

export interface EnvCartas extends EnvCorreo {
	DB?: D1Database;
	/** Variable. Dirección pública de la web (enlaces de los emails). Por defecto, https://anadelsol.es. */
	WEB_URL?: string;
	/** Variable. «si» para enviar también las cartas en borrador (solo en Previews, para probar). */
	CORREO_BORRADORES?: string;
}

interface Edicion {
	id: string;
	fecha: string;
	hora: string | null;
	cierre: string;
	zoom: string | null;
}
export const CARTAS = (datosCartas as { cartas: Carta[] }).cartas;
const EDICIONES = datosEdiciones.ediciones as Edicion[];
const carta = (id: string) => CARTAS.find((c) => c.id === id);
const VENTA = CARTAS.filter((c) => c.venta).map((c) => c.id);

const ESQUEMA = [
	`CREATE TABLE IF NOT EXISTS contactos (
		id TEXT PRIMARY KEY,
		email TEXT NOT NULL UNIQUE,
		suscrita INTEGER NOT NULL DEFAULT 0,
		estado TEXT NOT NULL DEFAULT 'activo',
		origen TEXT,
		alta TEXT NOT NULL,
		consentimiento TEXT,
		consentimiento_en TEXT,
		baja_en TEXT
	)`,
	`CREATE TABLE IF NOT EXISTS envios (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		contacto_id TEXT NOT NULL,
		carta_id TEXT NOT NULL,
		edicion TEXT NOT NULL DEFAULT '',
		tipo TEXT NOT NULL,
		enviar_desde TEXT NOT NULL,
		estado TEXT NOT NULL DEFAULT 'pendiente',
		intentos INTEGER NOT NULL DEFAULT 0,
		ultimo_error TEXT,
		enviado_en TEXT,
		proveedor_id TEXT,
		UNIQUE (contacto_id, carta_id, edicion)
	)`,
	`CREATE INDEX IF NOT EXISTS envios_pendientes ON envios (estado, enviar_desde)`,
	`CREATE TABLE IF NOT EXISTS inscripciones (
		stripe_sesion TEXT PRIMARY KEY,
		contacto_id TEXT NOT NULL,
		edicion TEXT NOT NULL,
		importe_cent INTEGER,
		fecha TEXT NOT NULL,
		condiciones TEXT,
		grabacion TEXT
	)`,
];
let esquemaListo = false;
/** Crea las tablas si no existen (idempotente). Así no hace falta ejecutar migraciones a mano. */
export async function esquema(db: D1Database) {
	if (esquemaListo) return;
	await db.batch(ESQUEMA.map((s) => db.prepare(s)));
	esquemaListo = true;
}

// ── Fechas en hora de Madrid ────────────────────────────────────────────────
const fechaMadrid = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d); // AAAA-MM-DD
/** Instante UTC de las HH:00 de Madrid en un día AAAA-MM-DD (tiene en cuenta el horario de verano). */
export function aLasMadrid(dia: string, hora: number): Date {
	for (const off of ['+01:00', '+02:00']) {
		const d = new Date(`${dia}T${String(hora).padStart(2, '0')}:00:00${off}`);
		const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23' }).format(d));
		if (h === hora) return d;
	}
	return new Date(`${dia}T${String(hora).padStart(2, '0')}:00:00+01:00`);
}
const sumarDias = (dia: string, n: number) => {
	const d = new Date(`${dia}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
};
const HORA_ENVIO = 9;
const max = (a: Date, b: Date) => (a > b ? a : b);

function momentoCaptacion(c: Carta, alta: Date): Date {
	const dias = Number(c.cuando);
	return dias === 0 ? alta : max(alta, aLasMadrid(sumarDias(fechaMadrid(alta), dias), HORA_ENVIO));
}
function momentoInscritas(c: Carta, e: Edicion, pago: Date): Date {
	if (c.cuando === 'pago') return pago;
	const m = c.cuando.match(/^(cierre|taller)([+-])(\d+)$/)!;
	const base = m[1] === 'cierre' ? fechaMadrid(new Date(e.cierre)) : e.fecha;
	return max(pago, aLasMadrid(sumarDias(base, (m[2] === '+' ? 1 : -1) * Number(m[3])), HORA_ENVIO));
}

// ── Altas, inscripciones y bajas ────────────────────────────────────────────
async function contacto(db: D1Database, email: string, origen: string, ahora: Date): Promise<string> {
	const id = crypto.randomUUID();
	await db.prepare(`INSERT INTO contactos (id, email, origen, alta) VALUES (?, ?, ?, ?) ON CONFLICT (email) DO NOTHING`).bind(id, email, origen, ahora.toISOString()).run();
	const r = await db.prepare(`SELECT id FROM contactos WHERE email = ?`).bind(email).first<{ id: string }>();
	return r!.id;
}

/** Alta en las cartas (con consentimiento). Devuelve el id del contacto. */
export async function alta(db: D1Database, email: string, origen: string, consentimiento: string, ahora = new Date()): Promise<string> {
	await esquema(db);
	const id = await contacto(db, email, origen, ahora);
	const insc = await db.prepare(`SELECT 1 FROM inscripciones WHERE contacto_id = ? LIMIT 1`).bind(id).first();
	const ops = [
		db.prepare(`UPDATE contactos SET suscrita = 1, consentimiento = ?, consentimiento_en = ?, baja_en = NULL WHERE id = ?`).bind(consentimiento, ahora.toISOString(), id),
		// Si se dio de baja y vuelve: se reactivan las que quedaron sin enviar (las enviadas no se repiten)
		db
			.prepare(
				`UPDATE envios SET estado = 'pendiente' WHERE contacto_id = ? AND tipo = 'captacion' AND estado = 'cancelado' ${insc ? `AND carta_id NOT IN (${VENTA.map(() => '?').join(',') || "''"})` : ''}`,
			)
			.bind(id, ...(insc ? VENTA : [])),
	];
	for (const c of CARTAS.filter((c) => c.secuencia === 'captacion' && !(c.venta && insc))) {
		ops.push(
			db
				.prepare(`INSERT INTO envios (contacto_id, carta_id, tipo, enviar_desde) VALUES (?, ?, 'captacion', ?) ON CONFLICT DO NOTHING`)
				.bind(id, c.id, momentoCaptacion(c, ahora).toISOString()),
		);
	}
	await db.batch(ops);
	return id;
}

/** Pago completado: inscripción (idempotente) y cartas de inscritas. */
export async function inscribir(
	db: D1Database,
	d: { email: string; edicion: string; sesion: string; importe: number | null; condiciones: string; grabacion: string },
	ahora = new Date(),
): Promise<string | null> {
	const e = EDICIONES.find((x) => x.id === d.edicion);
	if (!e) return null;
	await esquema(db);
	const id = await contacto(db, d.email, 'pago', ahora);
	const ops = [
		db
			.prepare(`INSERT INTO inscripciones (stripe_sesion, contacto_id, edicion, importe_cent, fecha, condiciones, grabacion) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`)
			.bind(d.sesion, id, e.id, d.importe, ahora.toISOString(), d.condiciones, d.grabacion),
	];
	for (const c of CARTAS.filter((c) => c.secuencia === 'inscritas')) {
		ops.push(
			db
				.prepare(`INSERT INTO envios (contacto_id, carta_id, edicion, tipo, enviar_desde) VALUES (?, ?, ?, 'servicio', ?) ON CONFLICT DO NOTHING`)
				.bind(id, c.id, e.id, momentoInscritas(c, e, ahora).toISOString()),
		);
	}
	// Quien ya se ha inscrito no recibe la carta que invita a inscribirse
	for (const c of CARTAS.filter((c) => c.venta)) {
		ops.push(db.prepare(`UPDATE envios SET estado = 'cancelado' WHERE contacto_id = ? AND carta_id = ? AND estado = 'pendiente'`).bind(id, c.id));
	}
	await db.batch(ops);
	return id;
}

export async function baja(db: D1Database, contactoId: string, ahora = new Date()): Promise<boolean> {
	await esquema(db);
	const r = await db.batch([
		db.prepare(`UPDATE contactos SET suscrita = 0, baja_en = ? WHERE id = ?`).bind(ahora.toISOString(), contactoId),
		db.prepare(`UPDATE envios SET estado = 'cancelado' WHERE contacto_id = ? AND tipo = 'captacion' AND estado = 'pendiente'`).bind(contactoId),
	]);
	return (r[0].meta.changes ?? 0) > 0;
}

/** Rebote (no existe el buzón) o queja de spam, avisados por el proveedor. */
export async function incidencia(db: D1Database, email: string, tipo: 'rebotado' | 'queja', ahora = new Date()) {
	await esquema(db);
	const c = await db.prepare(`SELECT id FROM contactos WHERE email = ?`).bind(email.toLowerCase()).first<{ id: string }>();
	if (!c) return;
	await db.batch([
		db.prepare(`UPDATE contactos SET estado = ?, suscrita = 0, baja_en = COALESCE(baja_en, ?) WHERE id = ?`).bind(tipo, ahora.toISOString(), c.id),
		// Rebote: no sale nada más. Queja: solo se cancelan las de captación (las del taller que pagó siguen).
		db.prepare(`UPDATE envios SET estado = 'cancelado' WHERE contacto_id = ? AND estado = 'pendiente' ${tipo === 'queja' ? "AND tipo = 'captacion'" : ''}`).bind(c.id),
	]);
}

// ── Envío ───────────────────────────────────────────────────────────────────
interface Fila {
	id: number;
	contacto_id: string;
	carta_id: string;
	edicion: string;
	tipo: 'captacion' | 'servicio';
	intentos: number;
	email: string;
	suscrita: number;
}

const fechaLarga = (dia: string) =>
	new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${dia}T12:00:00+01:00`)).replace(',', '');

/** Envía lo que toque. Devuelve un resumen para el registro. */
export async function procesar(env: EnvCartas, opts: { ahora?: Date; contactoId?: string } = {}) {
	const db = env.DB;
	if (!db) return { enviados: 0, nota: 'sin base de datos' };
	await esquema(db);
	const ahora = opts.ahora ?? new Date();
	const base = env.WEB_URL ?? 'https://anadelsol.es';
	const limite = Number(env.CORREO_LIMITE_DIARIO ?? 90);
	const hoy = aLasMadrid(fechaMadrid(ahora), 0).toISOString();
	const yaHoy = (await db.prepare(`SELECT COUNT(*) AS n FROM envios WHERE estado = 'enviado' AND enviado_en >= ?`).bind(hoy).first<{ n: number }>())!.n;
	let quedan = limite - yaHoy;
	const borradores = env.CORREO_BORRADORES === 'si';
	const secreto = env.CORREO_SECRETO ?? (env.RESEND_API_KEY ? null : 'modo-prueba');
	const hace20h = new Date(ahora.getTime() - 20 * 3600e3).toISOString();

	const { results } = await db
		.prepare(
			`SELECT e.id, e.contacto_id, e.carta_id, e.edicion, e.tipo, e.intentos, c.email, c.suscrita
			FROM envios e JOIN contactos c ON c.id = e.contacto_id
			WHERE e.estado = 'pendiente' AND e.enviar_desde <= ? AND c.estado = 'activo' ${opts.contactoId ? 'AND e.contacto_id = ?' : ''}
			ORDER BY e.tipo DESC, e.enviar_desde, e.id LIMIT 300`,
		)
		.bind(...(opts.contactoId ? [ahora.toISOString(), opts.contactoId] : [ahora.toISOString()]))
		.all<Fila>();

	const atendidos = new Set<string>(); // una carta de captación por persona en cada pasada
	let enviados = 0;
	const avisos: string[] = [];
	for (const f of results) {
		if (quedan <= 0) {
			avisos.push('límite diario alcanzado');
			break;
		}
		const c = carta(f.carta_id);
		if (!c) {
			await db.prepare(`UPDATE envios SET estado = 'cancelado', ultimo_error = 'la carta ya no existe' WHERE id = ?`).bind(f.id).run();
			continue;
		}
		if (c.estado !== 'validada' && !borradores) continue; // espera a que se valide
		let bajaUrl: string | undefined, bajaPost: string | undefined;
		if (f.tipo === 'captacion') {
			if (!f.suscrita) {
				await db.prepare(`UPDATE envios SET estado = 'cancelado' WHERE id = ?`).bind(f.id).run();
				continue;
			}
			if (atendidos.has(f.contacto_id)) continue;
			const reciente = await db
				.prepare(`SELECT 1 FROM envios WHERE contacto_id = ? AND tipo = 'captacion' AND estado = 'enviado' AND enviado_en > ? LIMIT 1`)
				.bind(f.contacto_id, hace20h)
				.first();
			if (reciente) continue;
			// En orden: si una carta anterior sigue sin salir (p. ej. en borrador), esta espera
			const anteriores = CARTAS.filter((x) => x.secuencia === 'captacion' && x.orden < c.orden).map((x) => x.id);
			if (anteriores.length) {
				const antes = await db
					.prepare(`SELECT 1 FROM envios WHERE contacto_id = ? AND estado = 'pendiente' AND carta_id IN (${anteriores.map(() => '?').join(',')}) LIMIT 1`)
					.bind(f.contacto_id, ...anteriores)
					.first();
				if (antes) continue;
			}
			atendidos.add(f.contacto_id);
			if (!secreto) {
				avisos.push('falta CORREO_SECRETO');
				break;
			}
			const firma = await firmaBaja(f.contacto_id, secreto);
			bajaUrl = `${base}/baja?c=${f.contacto_id}&f=${firma}`;
			bajaPost = `${base}/api/baja?c=${f.contacto_id}&f=${firma}`;
		}
		const e = EDICIONES.find((x) => x.id === f.edicion);
		const pieza = montar(c, {
			base,
			datos: { fecha: e ? fechaLarga(e.fecha) : null, hora: e?.hora ?? null, zoom: e?.zoom ?? null },
			baja: bajaUrl,
		});
		if (pieza.faltan.length) {
			await db.prepare(`UPDATE envios SET ultimo_error = ? WHERE id = ?`).bind(`falta: ${pieza.faltan.join(', ')}`, f.id).run();
			avisos.push(`${c.id}: falta ${pieza.faltan.join(', ')}`);
			continue;
		}
		const r = await enviar(env, { para: f.email, pieza, bajaUrl, bajaPost, clave: `${f.contacto_id}-${c.id}-${f.edicion}` });
		if (r.ok) {
			await db.prepare(`UPDATE envios SET estado = 'enviado', enviado_en = ?, proveedor_id = ?, ultimo_error = NULL WHERE id = ?`).bind(ahora.toISOString(), r.id, f.id).run();
			enviados++;
			quedan--;
		} else {
			await db
				.prepare(`UPDATE envios SET intentos = intentos + 1, ultimo_error = ?, estado = CASE WHEN intentos + 1 >= 5 THEN 'error' ELSE estado END WHERE id = ?`)
				.bind(r.error.slice(0, 300), f.id)
				.run();
			avisos.push(`${c.id}: ${r.error}`);
			if (r.limite) break;
		}
	}
	return { enviados, avisos: [...new Set(avisos)] };
}
