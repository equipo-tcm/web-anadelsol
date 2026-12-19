// main sin web (19/12/2026): la web llega a producción solo con el visto bueno de Jorge (PR desarrollo → main).
// Este Worker mínimo existe para que Workers Builds pueda crear el proyecto y las vistas previas de las ramas.
export default {
	async fetch(): Promise<Response> {
		return new Response('anadelsol.es · en preparación', {
			status: 503,
			headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Retry-After': '86400' },
		});
	},
};
