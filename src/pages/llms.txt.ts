import type { APIRoute } from 'astro';
import { paginas } from '../lib/paginas';
// llms.txt (https://llmstxt.org): resumen para asistentes de IA, solo con lo que ya dice la web.
export const GET: APIRoute = ({ site }) => {
	const lista = paginas
		.filter((p) => p.indexar)
		.map((p) => `- [${p.titulo}](${new URL(p.url, site)}): ${p.resumen}`)
		.join('\n');
	const txt = `# Ana G. González · DEL SOL

> Neurocoach emocional para madres. Acompañamiento online para madres desbordadas por la culpa y la exigencia en la crianza: sesiones sueltas (A TU RITMO), proceso individual (CRISÁLIDA) y acompañamiento en grupo (COLMENA).

Ana G. González es neurocoach y experta en inteligencia emocional certificada por EMOCIONA (spin-off de la Universidad de Granada), formadora en Disciplina Positiva para familias y especializada en maternidad consciente y regulación emocional. Contacto: hola@anadelsol.es · WhatsApp +34 694 22 39 91 · Instagram @ana_del_sol.

## Páginas

${lista}
`;
	return new Response(txt, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
