/**
 * Las páginas de la web: URL, archivo de contenido, título, descripción e indexación.
 * Es la fuente del <head> de cada página, del sitemap y de llms.txt.
 *
 * Fase 1 (copia exacta, 19/12/2026): el contenido de cada página es el HTML que pintaba la web de Replit,
 * guardado en src/paginas/*.html. Los títulos y descripciones son nuevos (la web anterior tenía el mismo
 * título en todas y ninguna descripción) y solo resumen lo que ya dice cada página.
 */
export interface Pagina {
	url: string;
	archivo: string;
	titulo: string;
	descripcion: string;
	/** false = noindex y fuera del sitemap */
	indexar: boolean;
	/** Prioridad para llms.txt (orden) */
	resumen: string;
}

export const paginas: Pagina[] = [
	{
		url: '/',
		archivo: 'inicio',
		titulo: 'Ana G. González · Neurocoach emocional para madres',
		descripcion:
			'Acompañamiento emocional online para madres desbordadas por la culpa y la exigencia: sesiones sueltas, proceso individual CRISÁLIDA y grupo COLMENA.',
		indexar: true,
		resumen: 'Quién es Ana y las tres formas de acompañamiento.',
	},
	{
		url: '/sesiones1-1',
		archivo: 'sesiones1-1',
		titulo: 'A TU RITMO · Sesiones sueltas online · Ana Del Sol',
		descripcion:
			'Sesiones individuales online de unos 90 minutos para parar, escucharte y trabajar lo que necesitas hoy, sin compromiso de continuidad. 85 € la sesión.',
		indexar: true,
		resumen: 'Sesión individual suelta de unos 90 minutos, online, 85 €.',
	},
	{
		url: '/proceso-individual-crisalida',
		archivo: 'proceso-individual-crisalida',
		titulo: 'CRISÁLIDA · Proceso individual de neurocoaching',
		descripcion:
			'Ocho sesiones individuales de 90 minutos en cuatro fases para salir de la culpa y la autoexigencia. Empieza con una llamada de valoración gratuita.',
		indexar: true,
		resumen: 'Proceso individual de 8 sesiones de 90 minutos en cuatro fases, 690 €, con llamada de valoración gratuita.',
	},
	{
		url: '/acompanamiento-tribu-colmena',
		archivo: 'acompanamiento-tribu-colmena',
		titulo: 'COLMENA · Acompañamiento en tribu para madres',
		descripcion:
			'Proceso grupal online de cinco encuentros para madres: entender qué te pasa por dentro, salir con herramientas concretas y no hacerlo sola.',
		indexar: true,
		resumen: 'Proceso grupal online de cinco encuentros. Próxima edición sin fecha publicada.',
	},
	{
		url: '/descubre',
		archivo: '',
		titulo: 'Descubre lo que tu curiosidad puede traerte · DEL SOL',
		descripcion:
			'Cuatro cartas gratuitas de Ana G. González, por email, durante dos semanas. La primera etapa de un viaje que empieza con un poco de curiosidad.',
		indexar: true,
		resumen: 'Entrada a las cuatro cartas gratuitas de Ana por email (landing de la bio de Instagram).',
	},
	{
		url: '/iluminando-la-profundidad',
		archivo: '',
		titulo: 'Iluminando la profundidad · Taller online · DEL SOL',
		descripcion:
			'Primera etapa de la expedición DEL SOL: dos horas en directo por Zoom para comprender cómo somos y qué nos mueve. 65 €. Próxima salida e inscripción.',
		indexar: true,
		resumen: 'Taller online de 2 horas por Zoom, 65 €, primera etapa de la expedición DEL SOL. Fechas e inscripción.',
	},
	{
		url: '/condiciones-taller',
		archivo: 'condiciones-taller',
		titulo: 'Condiciones del taller · Ana G. González · DEL SOL',
		descripcion:
			'Condiciones de inscripción en el taller online Iluminando la profundidad: qué incluye, precio y pago, inscripción, cancelaciones, grabación y datos.',
		indexar: true,
		resumen: 'Condiciones del taller Iluminando la profundidad.',
	},
	{
		url: '/trabaja-conmigo',
		archivo: 'trabaja-conmigo',
		titulo: '¿Qué necesitas ahora? · Ana G. González · DEL SOL',
		descripcion:
			'Elige cómo quieres empezar con Ana: sesiones sueltas A TU RITMO, el proceso individual CRISÁLIDA o el acompañamiento en tribu COLMENA.',
		indexar: false,
		resumen: 'Selector de servicios (sin indexar).',
	},
	{
		url: '/aviso-legal',
		archivo: 'aviso-legal',
		titulo: 'Aviso legal y condiciones de uso · Ana Del Sol',
		descripcion:
			'Datos identificativos, propiedad intelectual y exclusión de responsabilidad del sitio web anadelsol.es de Ana G. González · DEL SOL.',
		indexar: true,
		resumen: 'Aviso legal.',
	},
	{
		url: '/politica-cookies',
		archivo: 'politica-cookies',
		titulo: 'Política de cookies · Ana G. González · DEL SOL',
		descripcion:
			'Qué cookies usa anadelsol.es (Google Analytics, Microsoft Clarity y píxel de Meta), solo si las aceptas, para qué sirven y cómo cambiar tu elección.',
		indexar: true,
		resumen: 'Política de cookies.',
	},
	{
		url: '/politica-privacidad',
		archivo: 'politica-privacidad',
		titulo: 'Política de privacidad · Ana G. González · DEL SOL',
		descripcion:
			'Cómo trata Ana G. González · DEL SOL tus datos personales: responsable, finalidad, legitimación, conservación, destinatarios y tus derechos.',
		indexar: true,
		resumen: 'Política de privacidad.',
	},
];

export const paginaDe = (url: string) => {
	const p = paginas.find((x) => x.url === url);
	if (!p) throw new Error(`La página ${url} no está en src/lib/paginas.ts`);
	return p;
};
