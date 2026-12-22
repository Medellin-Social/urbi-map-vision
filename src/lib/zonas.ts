import type { BarrioOption } from "@/lib/adapters";

export function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|\s|-)\p{L}/gu, (c) => c.toUpperCase());
}

export type ComunaGroup = { cd: number | null; nombre: string; municipio?: string; barrios: BarrioOption[] };
export function groupComunas(allBarrios?: BarrioOption[]): ComunaGroup[] {
  const m = new Map<number, ComunaGroup>();
  for (const b of allBarrios ?? []) {
    if (b.cd_comuna == null || !b.comuna) continue;
    let g = m.get(b.cd_comuna);
    if (!g) { g = { cd: b.cd_comuna, nombre: b.comuna, barrios: [] }; m.set(b.cd_comuna, g); }
    g.barrios.push(b);
  }
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}
export function groupMunicipios(allBarrios?: BarrioOption[]): ComunaGroup[] {
  const m = new Map<string, ComunaGroup>();
  for (const b of allBarrios ?? []) {
    if (b.cd_comuna != null) continue; // Medellín barrios have cd_comuna
    const mun = b.municipio?.toUpperCase();
    if (!mun || mun === "MEDELLÍN" || mun === "MEDELLIN" || mun === "—") continue;
    if (!m.has(mun)) m.set(mun, { cd: null, nombre: mun, municipio: mun, barrios: [] });
    m.get(mun)!.barrios.push(b);
  }
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}
