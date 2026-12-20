/**
 * Convocatorias de «Iluminando la profundidad». Fuente: src/data/ediciones.json (la usan también el Worker
 * para decidir qué convocatoria enseña la landing y para cobrar en /api/checkout).
 */
import datos from '../data/ediciones.json';

export interface Edicion {
	id: string;
	fecha: string; // AAAA-MM-DD
	hora: string | null; // HH:MM (hora peninsular) o null = por confirmar
	cierre: string; // ISO con zona
	precio_eur: number;
	lista_brevo: number | null;
}

export const TALLER = datos.taller;
export const ediciones = datos.ediciones as Edicion[];

/** La primera edición cuyo cierre aún no ha pasado */
export const edicionActiva = (ahora = new Date()) => ediciones.find((e) => new Date(e.cierre).getTime() > ahora.getTime()) ?? null;

const fmt = (opts: Intl.DateTimeFormatOptions, d: Date) =>
	new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', ...opts }).format(d).replace(',', '');
/** «sábado 30 de enero de 2027» */
export const fechaLarga = (e: Edicion) => fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, new Date(`${e.fecha}T12:00:00+01:00`));
/** «sábado 30 de enero» */
export const fechaCorta = (e: Edicion) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }, new Date(`${e.fecha}T12:00:00+01:00`));
/** «jueves 15 de enero» */
export const cierreLargo = (e: Edicion) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }, new Date(e.cierre));
export const reservable = (e: Edicion) => e.hora !== null;
