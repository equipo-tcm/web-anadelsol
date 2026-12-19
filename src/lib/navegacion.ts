/**
 * Menú principal: el mismo en todas las páginas (antes «Sobre mí» solo salía en la home y en el resto
 * desaparecía). Fuente única de la cabecera de escritorio y del menú móvil (src/components/Cabecera.astro).
 */
export interface Enlace {
	url: string;
	texto: string;
	subtitulo?: string;
}

export const menu: Enlace[] = [
	{ url: '/', texto: '¡Bienvenida!' },
	{ url: '/sesiones1-1', texto: 'A TU RITMO', subtitulo: 'Sesiones sueltas' },
	{ url: '/proceso-individual-crisalida', texto: 'CRISÁLIDA', subtitulo: 'Proceso individual' },
	{ url: '/acompanamiento-tribu-colmena', texto: 'COLMENA', subtitulo: 'Acompañamiento en tribu' },
	{ url: '/#sobre-mi', texto: 'Sobre mí' },
];

/** Botón de la derecha (y último del menú móvil): la acción principal de cada página */
export interface Accion {
	texto: string;
	url: string;
}
export const CALENDLY: Accion = { texto: 'Reserva tu llamada', url: 'https://calendly.com/anag-gonzalez-hurtado/30min' };
export const WHATSAPP_SESION: Accion = { texto: 'Agenda tu sesión', url: 'https://wa.me/34694223991' };
export const WHATSAPP_ESCRIBEME: Accion = { texto: 'Escríbeme', url: 'https://wa.me/34694223991' };

export const accionDe: Record<string, Accion> = {
	'/': CALENDLY,
	'/sesiones1-1': WHATSAPP_SESION,
	'/proceso-individual-crisalida': CALENDLY,
	// COLMENA no tenía botón (inscripciones cerradas): una conversación por WhatsApp es la única acción posible hoy
	'/acompanamiento-tribu-colmena': WHATSAPP_ESCRIBEME,
};
