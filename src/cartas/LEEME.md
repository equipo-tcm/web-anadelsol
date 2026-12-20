# Cartas por email

Cada archivo `.md` de esta carpeta es un email. `scripts/cartas.mjs` los convierte en `src/data/cartas.json` al compilar, y el Worker los envía.

## Cabecera
- `id`: nombre corto y único (no cambiarlo una vez enviado: es lo que evita repetir envíos).
- `secuencia`: `captacion` (las cartas gratuitas, según la fecha de alta; respetan la baja) o `inscritas` (las de quien ha pagado, según la fecha de su edición; son parte del servicio).
- `orden`: posición dentro de la secuencia.
- `cuando`:
  - en `captacion`: días desde el alta (`0` = en el momento; el resto, a las 9:00 de ese día, hora de Madrid);
  - en `inscritas`: `pago` (en el momento), `cierre+N` (N días después del cierre de inscripción) o `taller-N` (N días antes del taller), a las 9:00.
- `asunto`, `preheader` (la línea que se ve junto al asunto en la bandeja).
- `firma`: la línea final pequeña (por ejemplo `DEL SOL · 01/04`).
- `venta: si`: la carta invita a comprar; no se envía a quien ya se ha inscrito.
- `estado`: `borrador` o `validada`. **En producción solo se envían las validadas**; las demás esperan (quien se apunte las recibe cuando se validen, una por día como máximo).

## Texto
- Una línea en blanco separa párrafos; un salto de línea simple se respeta.
- `**negrita**`, `*cursiva*`, `[texto](enlace)`.
- Botón: `[[Texto del botón | /ruta-o-url]]` en una línea propia. A los enlaces de la propia web se les añaden las etiquetas de campaña (utm) al enviar.
- Datos de la edición (solo en `inscritas`): `{{fecha}}`, `{{hora}}`, `{{zoom}}`. Si falta el dato (por ejemplo, el enlace de Zoom), la carta no sale y queda en espera.
