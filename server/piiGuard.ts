export interface PiiScanResult {
  blocked: boolean;
  needsReview: boolean;
  flags: string[];
  reason: string;
}

const PHONE_REGEX = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}/;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const PASSWORD_REGEX = /\b(contrase(?:ñ|n)a|password|clave\s+de\s+acceso|token|api[_\s-]?key)\s*[:=]\s*\S+/i;
const PRIVATE_CONTACT_SOLICITATION_REGEX =
  /\b(whatsapp|telegram|snapchat|signal|m[áa]ndame\s*(un\s*)?(dm|mensaje\s+privado|privado)|h[áa]blame\s*(al|por)\s*(privado|dm|discord|insta|instagram|whatsapp)|escr[íi]beme\s*(al|por)\s*(privado|dm)|p[áa]same\s*tu\s*(n[úu]mero|tel[ée]fono|correo|email|direcci[óo]n|edad|colegio|escuela|ubicaci[óo]n)|d[óo]nde\s+vives|cu[áa]ntos\s+a[ñn]os\s+tienes\s+y\s+de\s+d[óo]nde)\b/i;
const DISCORD_HANDLE_REGEX = /\bdiscord(?:\.gg\/|\s*[:=]\s*|\s+es\s+)[a-zA-Z0-9_.#]{3,}/i;
const ADDRESS_REGEX =
  /\b(calle|av\.?|avenida|colonia|piso|depto|departamento|c\.?\s*p\.?|c[óo]digo\s+postal|zip\s+code)\s+[^\n,.]{4,}/i;
const MINOR_RISK_REGEX =
  /\b(quedemos\s+a\s+solas|sin\s+que\s+se\s+enteren\s+tus\s+padres|foto\s+privada|m[áa]ndame\s+una\s+foto\s+tuya|secreto\s+entre\s+t[úu]\s+y\s+yo)\b/i;

export function scanTextForPiiAndSafety(rawText: string): PiiScanResult {
  const text = rawText.trim();
  const flags: string[] = [];
  let blocked = false;
  let needsReview = false;

  if (MINOR_RISK_REGEX.test(text)) {
    flags.push('riesgo_seguridad_menores');
    blocked = true;
  }
  if (EMAIL_REGEX.test(text)) {
    flags.push('correo_electronico_expuesto');
    blocked = true;
  }
  if (PASSWORD_REGEX.test(text)) {
    flags.push('posible_credencial_expuesta');
    blocked = true;
  }
  if (PHONE_REGEX.test(text)) {
    // Reduce false positives on short Beyblade part codes like "9-60" or "3-60"
    const digitsOnly = (text.match(PHONE_REGEX)?.[0] || '').replace(/\D/g, '');
    if (digitsOnly.length >= 8) {
      flags.push('telefono_expuesto');
      blocked = true;
    }
  }
  if (ADDRESS_REGEX.test(text)) {
    flags.push('direccion_personal');
    needsReview = true;
  }
  if (PRIVATE_CONTACT_SOLICITATION_REGEX.test(text) || DISCORD_HANDLE_REGEX.test(text)) {
    flags.push('solicitud_contacto_privado');
    blocked = true;
  }

  let reason = '';
  if (flags.includes('riesgo_seguridad_menores')) {
    reason =
      'El contenido fue bloqueado automáticamente por nuestras medidas de protección de menores.';
  } else if (flags.includes('solicitud_contacto_privado')) {
    reason =
      'BEYLAB X no permite solicitar contacto privado ni trasladar conversaciones fuera de la comunidad pública.';
  } else if (
    flags.includes('telefono_expuesto') ||
    flags.includes('correo_electronico_expuesto') ||
    flags.includes('posible_credencial_expuesta')
  ) {
    reason =
      'Se detectaron posibles datos personales o credenciales. Por tu seguridad, elimínalos antes de publicar.';
  } else if (flags.includes('direccion_personal')) {
    reason =
      'El mensaje podría contener una dirección personal y fue enviado a revisión preventiva.';
  }

  return { blocked, needsReview, flags, reason };
}
