// Último contacto (nombre/teléfono) usado al agendar una visita, en localStorage.
// Clave POR CUENTA (email) — aísla el dato entre cuentas en el mismo navegador,
// igual que searchHistory.ts. Sin backend: es una comodidad de autofill, no PII
// compartida. No logueado → bucket ":anon".
import { auth } from "@/lib/auth";

const KEY_BASE = "medellin-social.last-contact";

function storageKey(): string {
  const email = auth.get()?.email;
  return email ? `${KEY_BASE}:${email.toLowerCase()}` : `${KEY_BASE}:anon`;
}

export type LastContact = { nombre?: string; telefono?: string };

export function getLastContact(): LastContact {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(storageKey()) ?? "{}") as LastContact;
  } catch {
    return {};
  }
}

export function saveLastContact(c: LastContact): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(storageKey(), JSON.stringify({ ...getLastContact(), ...c }));
  } catch {
    /* quota / modo privado — el autofill es best-effort */
  }
}
