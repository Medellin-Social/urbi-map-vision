// Única regla de la app para armar enlaces de WhatsApp y de llamada. La app no envía mensajes:
// abre el chat con el texto escrito y la persona toca enviar.

/** WhatsApp del equipo de Medellín Social. */
export const WHATSAPP_EQUIPO = "573122502394";

type Tel = string | null | undefined;

/** Sin paréntesis ni espacios raros; vacío si trae letras u otros signos, que no se adivinan. */
function limpio(tel: Tel): string {
  const v = (tel ?? "").replace(/\s/g, " ").trim();
  const s = v.length > 30 ? "" : v.replace(/[()]/g, "").trim();
  return /^\+?[0-9 .-]{7,30}$/.test(s) ? s : "";
}

/**
 * Número completo con indicativo, solo dígitos, o null si está incompleto. Misma regla que
 * api/utils/telefono.py. Sin indicativo es colombiano: 10 dígitos, celular (3…) o fijo (6…).
 */
export function conIndicativo(tel: Tel): string | null {
  const s = limpio(tel);
  if (!s) return null;
  let d = s.replace(/\D/g, "");
  const internacional = /^(\+|00)/.test(s);
  if (s.startsWith("00")) d = d.slice(2);
  if (!internacional) {
    if (d.startsWith("018000")) return null; // línea gratuita: solo se marca dentro de Colombia
    if (d.length === 10) return /^[36]/.test(d) ? `57${d}` : null;
    if (d.length < 11) return null;
  }
  if (d.startsWith("57")) return /^57[36]\d{9}$/.test(d) ? d : null;
  return /^[1-9]\d{7,14}$/.test(d) ? d : null;
}

/**
 * Número como lo pide wa.me, o null si no puede tener WhatsApp. Un fijo (604…) solo vale si la
 * persona lo escribió en el campo de WhatsApp (`fijo`), porque WhatsApp Business sí admite fijos.
 */
export function numeroWhatsapp(tel: Tel, fijo = false): string | null {
  const d = conIndicativo(tel);
  return d && (fijo || !d.startsWith("576")) ? d : null;
}

function url(num: string | null, texto?: string): string | null {
  return num && `https://wa.me/${num}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
}

/** Enlace al WhatsApp de un teléfono cualquiera. */
export const whatsappDe = (tel: Tel, texto?: string) => url(numeroWhatsapp(tel), texto);

/** Enlace de un negocio: su WhatsApp y, si no lo tiene, su teléfono cuando es celular. */
export const whatsappNegocio = (n: { whatsapp?: Tel; telefono?: Tel }, texto?: string) =>
  url(numeroWhatsapp(n.whatsapp, true) ?? numeroWhatsapp(n.telefono), texto);

/** Enlace al WhatsApp del equipo. */
export const whatsappEquipo = (texto: string) => url(WHATSAPP_EQUIPO, texto) as string;

/** Enlace de llamada con indicativo, para que también marque desde un celular extranjero. */
export function llamarA(tel: Tel): string | null {
  const d = conIndicativo(tel);
  if (d) return `tel:+${d}`;
  // Solo dentro de Colombia: línea gratuita o fijo viejo de 7 dígitos. Uno cortado no se marca.
  const s = limpio(tel);
  const local = s.replace(/\D/g, "");
  return /^(018000\d{5,7}|\d{7})$/.test(local) && !/^(\+|00)/.test(s) ? `tel:${local}` : null;
}
