# web-anadelsol

Web de Ana G. González · DEL SOL (anadelsol.es). Piloto del proceso **Web vIvA** de The Chief Marketing: la web del cliente como parte de su sistema de marketing, construida desde su memoria y conectada con ella.

## La memoria manda
- **Memoria TCM, conector «Memoria TCM», cliente `102` (Ana Del Sol).** Lo único que manda para decidir qué cuenta la web son las **respuestas validadas** de esa memoria (léelas con `contexto` antes de producir nada).
- Nunca inventes precios, servicios, cifras, credenciales ni testimonios. Si un dato no está validado en la memoria ni publicado ya en la web, no va.
- Lo que se saque de la web o de documentos se guarda en la memoria como **hipótesis** (`responder`, estado `hipotesis`, con fuente). Nunca se valida desde aquí: valida una persona.
- Hoy (19/12/2026) la memoria solo tiene hipótesis sacadas de la web actual. Mientras no haya respuestas validadas, la web mantiene lo que ya estaba publicado.

## Web estable
- La web no cambia lo que cuenta a cada momento (perdería SEO y GEO). Los cambios se proponen, se validan y se publican.
- No hay CMS: código y contenido viven juntos en este repositorio y Claude edita directamente aquí.

## Stack
- Astro, salida estática, sin depender de JavaScript para el contenido. JavaScript solo para: aviso de cookies, menú móvil y movimiento (aparición y paralaje).
- Cloudflare Workers (archivos estáticos + `worker/index.ts`) con Workers Builds desde GitHub.
- Ramas que no son `main`: Worker Previews (`npx wrangler preview`), cada una con su URL y su configuración (bloque `previews` de `wrangler.jsonc`). Los secretos de las Previews se guardan aparte de los de producción.
- `worker/index.ts`: 301 a la URL canónica (`https://anadelsol.es`, sin www, sin barra final, sin `.html`, en minúsculas), redirecciones de la web antigua, `X-Robots-Tag: noindex` fuera de anadelsol.es y 404 de verdad.

## Dónde está cada cosa
| Qué | Dónde |
|---|---|
| Páginas: URL, título, descripción, indexación | `src/lib/paginas.ts` |
| Cuerpo de cada página (fase 1: HTML de la web de Replit) | `src/paginas/*.html` (la marca `<!--CABECERA-->` indica dónde va la cabecera común) |
| Landing de las cartas (/descubre) y su página de gracias | `src/components/LandingCartas.astro`, `src/pages/descubre.astro`, `src/pages/descubre/gracias.astro` |
| Cartas por email (texto, fechas, estado borrador/validada) | `src/cartas/*.md` (instrucciones en `src/cartas/LEEME.md`). `scripts/cartas.mjs` los convierte al compilar |
| Contactos, secuencias y envío | `worker/cartas.ts` (D1, binding `DB`; tablas creadas solas), `worker/correo.ts` (plantilla y envío con Resend; el proveedor solo está aquí). Cron cada 15 min (solo producción: las Previews no tienen cron; ahí se lanza con `POST /api/interno/procesar` y `PROCESAR_TOKEN`) |
| Alta (POST /api/suscribir), baja (/baja, POST /api/baja), rebotes y quejas (POST /api/correo-eventos) | `worker/index.ts`. Secretos/variables: `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `CORREO_SECRETO`, `CORREO_REMITENTE`, `CORREO_RESPUESTAS`, `CORREO_LIMITE_DIARIO`, `WEB_URL`, `CORREO_BORRADORES` (solo Previews) |
| Landing del taller (/iluminando-la-profundidad), condiciones y confirmación | `src/components/LandingTaller.astro`, `src/pages/iluminando-la-profundidad.astro`, `src/paginas/condiciones-taller.html`, `src/pages/reserva/confirmada.astro` |
| Ediciones del taller (fecha, hora, cierre, precio, enlace de Zoom) | `src/data/ediciones.json` (único sitio que se toca). El Worker deja visible solo la vigente según la fecha de cierre; sin hora → «Avísame» en vez de pago |
| Pago (POST /api/checkout → Stripe) y webhook (POST /api/stripe-webhook → inscripción y cartas de inscritas) | `worker/index.ts`. Secretos: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (prueba en Previews, real en producción) |
| Cabecera y menú (iguales en todas las páginas) | `src/components/Cabecera.astro`, `src/lib/navegacion.ts` (menú y botón de acción de cada página) |
| Estilos originales (Tailwind compilado de Replit) | `src/styles/original.css` (no se toca a mano) |
| Ajustes de la versión estática | `src/styles/ajustes.css` |
| `<head>`, consentimiento, barra de desarrollo | `src/layouts/Base.astro`, `src/components/AvisoCookies.astro` |
| Medición (IDs) | `src/lib/entorno.ts` |
| Redirecciones | `worker/index.ts` (`REDIRECCIONES`) y `base/redirecciones.md` |
| Cómo se sacó la copia | `scripts/convertir-original.py` |
| Comprobaciones SEO/GEO | `scripts/check.mjs` (`npm run check`) |

## Versiones
| Versión | Rama | Para qué |
|---|---|---|
| Desarrollo | `desarrollo` | Worker Preview de Cloudflare (`npx wrangler preview`). Barra ámbar arriba y siempre `noindex` |
| Producción | `main` | Solo lo que Jorge aprueba. Sin barra |

## Reglas de trabajo
- Se trabaja en ramas (`tipo/descripcion-corta`) o en `desarrollo`, y se llega a `main` **solo** con un pull request que Jorge aprueba. Jorge revisa la vista previa y fusiona; no hace de intermediario ni ejecuta comandos.
- Antes de subir: `npm run check` en verde y revisión visual en local. `npm run build` ya incluye las comprobaciones.
- Textos a medio decidir se marcan con «PENDIENTE DE VALIDAR»: en desarrollo es un aviso; en `main` la compilación falla, así que no pueden llegar a producción.
- Producción y el dominio, solo con el visto bueno expreso de Jorge.
- No añadas dependencias sin explicar el motivo en el commit.

## Email (estándar Web vIvA)
- Cartas, contactos y secuencias viven en la web (repositorio + D1). Solo la entrega es externa: **una cuenta de Resend por cliente** (cupo y reputación separados; nunca la cuenta de TCM ni la de otro cliente).
- En producción solo salen las cartas con `estado: validada`. Validar una carta = Jorge (o Ana a través de Jorge) lo dice en la conversación; nunca se valida por iniciativa propia.
- Los datos de las cartas de captación necesitan consentimiento (casilla) y se guarda el texto aceptado. Las de inscritas son parte del servicio y no dependen de la suscripción.

## Medición y consentimiento
- Google Tag Manager `GTM-W6CNPBFL` (trae GA4 `G-656R828CX6` y Clarity `yi1n9gur4d`) y píxel de Meta `1398626689133698`.
- Consent Mode v2 con todo denegado por defecto. GTM se carga solo si se aceptan las cookies de medición; el píxel, solo si se aceptan las de publicidad, y siempre sin emparejamiento avanzado.
- Para pasar a Consent Mode avanzado (GTM cargado siempre) primero hay que poner la condición de consentimiento a la etiqueta de Clarity dentro de GTM: hoy se dispara en todas las páginas sin comprobarlo.

## Registro del piloto
Horas, gasto de IA, problemas y decisiones: proyecto «AnaDelSol» de Claude, `claude/webviva-registro-piloto.md`.
