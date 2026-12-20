/**
 * Cartas por email: plantilla, envío (Resend) y firmas.
 * El proveedor de envío está solo aquí: cambiarlo (Amazon SES, Cloudflare Email Service…) es cambiar `enviar()`.
 * Estándar Web vIvA: cada cliente con su propia cuenta del proveedor (cupo y reputación separados).
 */

export interface EnvCorreo {
	/** Secreto. Clave de la API de Resend de la cuenta del cliente. Sin ella: modo prueba (no se envía nada). */
	RESEND_API_KEY?: string;
	/** Secreto. Secreto de firma del webhook de Resend (whsec_…), para bajas por rebote o queja. */
	RESEND_WEBHOOK_SECRET?: string;
	/** Secreto. Clave para firmar los enlaces de baja. Cualquier texto largo y aleatorio. */
	CORREO_SECRETO?: string;
	/** Variable. Remitente, p. ej. «Ana · DEL SOL <cartas@anadelsol.es>» (dominio verificado en Resend). */
	CORREO_REMITENTE?: string;
	/** Variable. Dirección a la que llegan las respuestas. */
	CORREO_RESPUESTAS?: string;
	/** Variable. Máximo de emails al día (el plan gratuito de Resend permite 100). Por defecto, 90. */
	CORREO_LIMITE_DIARIO?: string;
}

export interface Bloque {
	tipo: 'titulo' | 'parrafo' | 'lista' | 'boton';
	html?: string;
	texto?: string;
	url?: string;
	items?: { html: string; texto: string }[];
}
export interface Carta {
	id: string;
	secuencia: 'captacion' | 'inscritas';
	orden: number;
	cuando: string;
	asunto: string;
	preheader: string;
	firma: string;
	venta: boolean;
	estado: 'borrador' | 'validada';
	bloques: Bloque[];
}

const enc = new TextEncoder();
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const b64url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Firma del enlace de baja: así nadie puede dar de baja a otra persona cambiando el id. El email nunca va en la URL. */
export async function firmaBaja(contactoId: string, secreto: string): Promise<string> {
	const k = await crypto.subtle.importKey('raw', enc.encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	return b64url(await crypto.subtle.sign('HMAC', k, enc.encode(`baja:${contactoId}`))).slice(0, 32);
}
export async function firmaBajaValida(contactoId: string, firma: string, secreto: string): Promise<boolean> {
	const esperada = await firmaBaja(contactoId, secreto);
	return firma.length === esperada.length && crypto.subtle.timingSafeEqual(enc.encode(firma), enc.encode(esperada));
}

/** Webhook de Resend (Svix): firma HMAC-SHA256 en base64 de «id.timestamp.cuerpo», con tolerancia de 5 minutos. */
export async function firmaResendValida(cuerpo: string, h: Headers, secreto: string): Promise<boolean> {
	const id = h.get('svix-id'), ts = h.get('svix-timestamp'), firmas = h.get('svix-signature');
	if (!id || !ts || !firmas || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
	const clave = Uint8Array.from(atob(secreto.replace(/^whsec_/, '')), (c) => c.charCodeAt(0));
	const k = await crypto.subtle.importKey('raw', clave, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const esperada = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(`${id}.${ts}.${cuerpo}`)))));
	return firmas.split(' ').some((f) => {
		const v = f.split(',')[1] ?? '';
		return v.length === esperada.length && crypto.subtle.timingSafeEqual(enc.encode(v), enc.encode(esperada));
	});
}

export interface Pieza {
	asunto: string;
	html: string;
	texto: string;
	/** Datos que faltan para poder enviarla (p. ej. el enlace de Zoom): si hay alguno, no se envía. */
	faltan: string[];
}

/** Monta el email de una carta. `datos` sustituye {{fecha}}, {{hora}}, {{zoom}}; `baja` añade el pie con la baja. */
export function montar(carta: Carta, opts: { base: string; datos: Record<string, string | null>; baja?: string }): Pieza {
	const faltan = new Set<string>();
	const sust = (s: string) =>
		s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
			const v = opts.datos[k];
			if (!v) faltan.add(k);
			return v ?? '';
		});
	const utm = (url: string) => {
		const u = new URL(url, opts.base);
		if (u.origin === new URL(opts.base).origin) {
			u.searchParams.set('utm_source', 'cartas');
			u.searchParams.set('utm_medium', 'email');
			u.searchParams.set('utm_campaign', carta.id);
		}
		return u.toString();
	};
	const azul = '#1E3147', oro = '#86632b', gris = '#3f4a57';
	const html: string[] = [];
	const texto: string[] = [];
	for (const b of carta.bloques) {
		if (b.tipo === 'titulo') {
			html.push(`<h1 style="margin:0 0 28px;font:400 28px/1.25 'Playfair Display',Georgia,serif;color:${azul}">${sust(b.html!)}</h1>`);
			texto.push(sust(b.texto!).toUpperCase(), '');
		} else if (b.tipo === 'parrafo') {
			html.push(`<p style="margin:0 0 20px">${sust(b.html!)}</p>`);
			texto.push(sust(b.texto!), '');
		} else if (b.tipo === 'lista') {
			html.push(`<ul style="margin:0 0 20px;padding-left:20px">${b.items!.map((i) => `<li style="margin:0 0 6px">${sust(i.html)}</li>`).join('')}</ul>`);
			texto.push(...b.items!.map((i) => `- ${sust(i.texto)}`), '');
		} else if (b.tipo === 'boton') {
			const url = sust(b.url!);
			const destino = url ? utm(url) : '';
			html.push(
				`<p style="margin:32px 0"><a href="${esc(destino)}" style="display:inline-block;padding:15px 28px;background:${azul};color:#ffffff;text-decoration:none;font:500 13px/1 Helvetica,Arial,sans-serif;letter-spacing:2px;text-transform:uppercase">${esc(sust(b.texto!))}</a></p>`,
			);
			texto.push(`${sust(b.texto!)}: ${destino}`, '');
		}
	}
	// Enlaces dentro del texto: también con utm si son de la web
	const cuerpo = html.join('\n').replace(/<a href="([^"]+)">/g, (_, h: string) => `<a href="${esc(utm(h.replace(/&amp;/g, '&')))}" style="color:${azul}">`)
		.replace(/<strong>/g, `<strong style="font-weight:600;color:${azul}">`);
	const pie = opts.baja
		? `Recibes esta carta porque te apuntaste en anadelsol.es. <a href="${esc(opts.baja)}" style="color:#566475">Darme de baja</a>.`
		: 'Recibes este email porque te has inscrito en un taller de DEL SOL.';
	const piePlano = opts.baja ? `Recibes esta carta porque te apuntaste en anadelsol.es. Darme de baja: ${opts.baja}` : 'Recibes este email porque te has inscrito en un taller de DEL SOL.';
	const asunto = sust(carta.asunto);
	const preheader = sust(carta.preheader);
	const doc = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(asunto)}</title></head>
<body style="margin:0;padding:0;background:#f1ede9">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1ede9"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 0 24px;text-align:center;font:400 12px/1 Helvetica,Arial,sans-serif;letter-spacing:6px;color:${oro}">DEL SOL</td></tr>
<tr><td style="background:#fbf9f6;padding:44px 32px;font:300 17px/1.75 Helvetica,Arial,sans-serif;color:${gris}">
${cuerpo}
${carta.firma ? `<p style="margin:36px 0 0;font:italic 400 15px/1.4 'Playfair Display',Georgia,serif;color:${azul}">${esc(carta.firma)}</p>` : ''}
</td></tr>
<tr><td style="padding:24px 8px;text-align:center;font:400 12px/1.6 Helvetica,Arial,sans-serif;color:#566475">${pie}<br>Ana G. González · DEL SOL · <a href="${esc(opts.base)}" style="color:#566475">anadelsol.es</a></td></tr>
</table></td></tr></table></body></html>`;
	const plano = [...texto, carta.firma, '', '—', piePlano, 'Ana G. González · DEL SOL · anadelsol.es'].join('\n');
	return { asunto, html: doc, texto: plano, faltan: [...faltan] };
}

export type ResultadoEnvio = { ok: true; id: string; prueba?: boolean } | { ok: false; limite?: boolean; error: string };

/** Envía un email. Sin RESEND_API_KEY no envía nada (modo prueba) y lo dice en el registro. */
export async function enviar(
	env: EnvCorreo,
	m: { para: string; pieza: Pieza; bajaUrl?: string; bajaPost?: string; clave: string },
): Promise<ResultadoEnvio> {
	if (!env.RESEND_API_KEY) {
		console.log('correo (modo prueba, no se envía):', m.pieza.asunto);
		return { ok: true, id: `prueba-${m.clave}`, prueba: true };
	}
	const headers: Record<string, string> = {};
	if (m.bajaUrl) {
		headers['List-Unsubscribe'] = `<${m.bajaPost ?? m.bajaUrl}>`;
		headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
	}
	let r: Response;
	try {
		r = await fetch('https://api.resend.com/emails', {
			method: 'POST',
			headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': m.clave.slice(0, 256) },
			body: JSON.stringify({
				from: env.CORREO_REMITENTE ?? 'Ana · DEL SOL <cartas@anadelsol.es>',
				to: [m.para],
				reply_to: env.CORREO_RESPUESTAS ?? 'hola@anadelsol.es',
				subject: m.pieza.asunto,
				html: m.pieza.html,
				text: m.pieza.texto,
				headers,
			}),
		});
	} catch (e) {
		return { ok: false, error: `red: ${String(e)}` };
	}
	const j = (await r.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
	if (r.ok && j.id) return { ok: true, id: j.id };
	return { ok: false, limite: r.status === 429, error: `${r.status} ${j.name ?? ''} ${j.message ?? ''}`.trim() };
}
