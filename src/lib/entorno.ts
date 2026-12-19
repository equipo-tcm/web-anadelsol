/**
 * En qué versión de la web estamos, decidido al compilar (mismo modelo que web-tcm).
 * Cloudflare Workers Builds pasa la rama en WORKERS_CI_BRANCH:
 *   - main        → producción: sin barra.
 *   - desarrollo  → desarrollo: barra de color arriba.
 *   - otra rama   → vista previa de esa rama: barra de color.
 * Sin la variable (compilación en local) se trata como desarrollo, para que una copia local nunca
 * se confunda con la web publicada.
 */
export const rama: string | null = process.env.WORKERS_CI_BRANCH ?? null;
export const enProduccion = rama === 'main';
export const commit: string | null = process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 7) ?? null;

/** Medición (los mismos IDs que la web de Replit) */
export const GTM = 'GTM-W6CNPBFL';
export const PIXEL_META = '1398626689133698';
