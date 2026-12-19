# Redirecciones desde la web de Replit

Aplicadas en `worker/index.ts`, siempre con un único 301 (sin cadenas).

| Origen | Destino | Motivo |
|---|---|---|
| `/landing-colmena` (y `/landing-COLMENA`, con o sin barra final) | `/acompanamiento-tribu-colmena` | Contenido duplicado de la página de COLMENA (decisión de Jorge, 19/12/2026) |
| `/admin/reservas` | — (404) | Panel de reservas de COLMENA retirado. Cuando COLMENA reabra se monta en Cloudflare |
| `www.anadelsol.es/*` | `https://anadelsol.es/*` | Dominio canónico sin www |
| `http://` | `https://` | |
| `/ruta/`, `/ruta.html`, `/Ruta` | `/ruta` | URL canónica |

Se mantienen igual: `/`, `/sesiones1-1`, `/proceso-individual-crisalida`, `/acompanamiento-tribu-colmena`, `/aviso-legal`, `/politica-privacidad` y `/trabaja-conmigo` (con `noindex`).

anadelsol.es no tenía propiedad en Search Console el 19/12/2026, así que no hay datos de impresiones de URLs antiguas que proteger.
