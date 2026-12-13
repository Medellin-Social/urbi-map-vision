// Editor de ficha (modal compartido: inbox + mis listings) y checklist de due diligence.
// Extraído tal cual de dashboard.tsx (dic 2026, refactor mecánico).
import { useEffect, useRef, useState } from "react";
import { Eye, Home, Building2, MapPin, Camera, X, Bed, Bath, Car, Maximize2, ClipboardList, Calendar, CheckCircle, XCircle, Check, Sun, Sparkles } from "@/lib/icons";
import { LocationPicker } from "@/components/LocationPicker";
import { FloorplanSvg } from "@/components/FloorplanSvg";
import { FloorplanEditorModal } from "@/components/FloorplanEditor";
import { seedFromListing, readFloorPlan, readPlanoFoto, planoPublico, confirmPlan, type FloorPlan } from "@/lib/floorplan";
import { API_BASE_URL } from "@/config/api";
import { Skeleton } from "@/components/ui/skeleton";
import { C } from "./_kit";
import { TONE, useModalA11y } from "./-ui";
import { validarFicha, FICHA_LIMITES, type MiListing } from "@/lib/realtorApi";
import { toast } from "sonner";
import { useDueDiligence, useEditarListing, useVerificarDDItem, useSubirEvidenciaDD, usePlausibilidad } from "@/hooks/useRealtorDashboard";
import { CierreErr } from "./-atoms";

// ── Editor de ficha (modal compartido: inbox + mis listings) ───────────────────

const EDITOR_TIPO_OPTS: { v: string; l: string }[] = [
  { v: "apartamento", l: "Apartamento" }, { v: "casa", l: "Casa" }, { v: "local", l: "Local" },
  { v: "oficina", l: "Oficina" }, { v: "lote", l: "Lote" }, { v: "finca", l: "Finca" },
];
// Vocabulario de amenidades (int + ext) reusado de /publicar. Se duplica aquí a
// propósito: importar desde publicar.tsx arrastraría su módulo mapbox de 1900 líneas.
const EDITOR_AMEN_INT = ["Balcón/terraza", "Depósito", "Cuarto de servicio", "Estudio", "Cocina integral", "Walk-in closet", "Chimenea", "Jacuzzi"];
const EDITOR_AMEN_EXT = ["Piscina", "Gimnasio", "Salón comunal", "Portería 24h", "Vigilancia", "CCTV", "Zonas verdes", "Parque infantil", "BBQ", "Cancha deportiva"];
const EDITOR_ESTADO_OPTS = [{ v: "nuevo", l: "Nuevo" }, { v: "usado", l: "Usado" }, { v: "remodelado", l: "Remodelado" }, { v: "sobre_planos", l: "Sobre planos" }];
const EDITOR_ORIENT_OPTS = [{ v: "norte", l: "Norte" }, { v: "sur", l: "Sur" }, { v: "oriente", l: "Oriente" }, { v: "occidente", l: "Occidente" }];
const EDITOR_VISTA_OPTS = [{ v: "exterior", l: "Exterior" }, { v: "interior", l: "Interior" }, { v: "panoramica", l: "Panorámica" }];

// Editor de ficha COMPLETO: todos los campos que el backend (ListingPatchRequest)
// acepta, pre-llenados con los valores actuales del listing. ponytail: el pin
// (lat/lon) se deja fuera — editar la ubicación exacta necesita el mapa de /publicar;
// aquí se edita la dirección aproximada (texto). Subir pin picker si se pide.
// A11y de modales: Esc para cerrar, focus-trap (Tab cicla dentro), foco al primer
// elemento al abrir y lo devuelve al disparador al cerrar. Un hook, los 3 modales.
// Corre una sola vez (montaje=abrir, desmontaje=cerrar); onClose vía ref para no
// re-disparar el efecto en cada render cuando el callback es un arrow inline.

export function EditorFichaModal({ listing, onClose }: { listing: MiListing; onClose: () => void }) {
  const editar = useEditarListing();
  const dialogRef = useModalA11y(onClose);
  const num = (n: number | null | undefined) => (n != null ? String(n) : "");
  const cs = (k: string) => { const v = listing.caracteristicas?.[k]; return v == null ? "" : String(v); };
  const yn = (b: boolean | null) => (b === true ? "si" : b === false ? "no" : "");
  // Columnas
  const [titulo, setTitulo] = useState(listing.titulo ?? "");
  const [tipo, setTipo] = useState<string>(listing.tipo_inmueble ?? "");
  const [precio, setPrecio] = useState(num(listing.precio));
  const [admin, setAdmin] = useState(num(listing.administracion));
  const [area, setArea] = useState(num(listing.area_m2));
  const [areaLote, setAreaLote] = useState(num(listing.area_lote_m2));
  const [hab, setHab] = useState(num(listing.habitaciones));
  const [banos, setBanos] = useState(num(listing.banos));
  const [parqs, setParqs] = useState(num(listing.parqueaderos));
  const [estrato, setEstrato] = useState(num(listing.estrato));
  const [antiguedad, setAntiguedad] = useState(num(listing.antiguedad_anios));
  const [edificio, setEdificio] = useState(listing.nombre_edificio ?? "");
  const [direccion, setDireccion] = useState(listing.direccion_aprox ?? "");
  const [lat, setLat] = useState<number | null>(listing.lat ?? null);
  const [lon, setLon] = useState<number | null>(listing.lon ?? null);
  const [descripcion, setDescripcion] = useState(listing.descripcion ?? "");
  const [amenidades, setAmenidades] = useState<string[]>(listing.amenidades ?? []);
  const [amoblado, setAmoblado] = useState(yn(listing.amoblado));
  const [mascotas, setMascotas] = useState(yn(listing.mascotas));
  const [airbnb, setAirbnb] = useState(yn(listing.permite_airbnb));
  const [tourUrl, setTourUrl] = useState(listing.tour_url ?? "");
  const [videoUrl, setVideoUrl] = useState(listing.video_url ?? "");
  // Ficha rica (caracteristicas JSONB)
  const [anoConstr, setAnoConstr] = useState(cs("ano_construccion"));
  const [areaPriv, setAreaPriv] = useState(cs("area_privada_m2"));
  const [estado, setEstado] = useState(cs("estado"));
  const [piso, setPiso] = useState(cs("piso"));
  const [niveles, setNiveles] = useState(cs("niveles"));
  const [orient, setOrient] = useState(cs("orientacion"));
  const [vista, setVista] = useState(cs("vista"));
  const [closets, setClosets] = useState(cs("closets"));
  const [fotos, setFotos] = useState<File[]>([]);
  // Planta editable (caracteristicas.floorplan)
  const [plano, setPlano] = useState<FloorPlan | null>(() => readFloorPlan(listing.caracteristicas));
  const [editarPlano, setEditarPlano] = useState(false);
  // Foto del plano (caracteristicas.plano_url): si existe, manda sobre el dibujo.
  const [planoUrl, setPlanoUrl] = useState<string | null>(() => readPlanoFoto(listing.caracteristicas));
  const [planoFile, setPlanoFile] = useState<File | null>(null);
  const [planoPreview, setPlanoPreview] = useState<string | null>(null);
  const planoInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!planoFile) { setPlanoPreview(null); return; }
    const u = URL.createObjectURL(planoFile);
    setPlanoPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [planoFile]);
  const hayFotoPlano = !!(planoFile || planoUrl);
  // Casilla "Mostrar": el público solo ve el plano si el realtor lo aprueba.
  const [mostrarPlano, setMostrarPlano] = useState(() => planoPublico(listing.caracteristicas) != null);
  const elegirFotoPlano = (f: File | undefined) => {
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) { setErr("El plano debe ser una imagen JPG, PNG o WEBP."); return; }
    if (f.size > 10 * 1024 * 1024) { setErr("La foto del plano pesa más de 10 MB."); return; }
    setErr(null);
    setPlanoFile(f);
    setMostrarPlano(true);   // subió su propio plano → se publica (puede desmarcarlo)
  };
  const quitarFotoPlano = () => {
    setPlanoFile(null);
    setPlanoUrl(null);
    // Vuelve a verse el dibujo: si no hay o es el estimado, el realtor aún no lo ha aprobado.
    if (!plano || plano.auto) setMostrarPlano(false);
  };
  const [err, setErr] = useState<string | null>(null);
  const [fieldErrs, setFieldErrs] = useState<Record<string, string>>({});

  const toggleAmen = (a: string) =>
    setAmenidades((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));

  const guardar = async () => {
    const campos: import("@/lib/realtorApi").ListingPatch = {};
    const asNum = (s: string) => (s.trim() === "" ? null : Number(s));
    const diffStr = (val: string, orig: string | null, key: keyof import("@/lib/realtorApi").ListingPatch) => {
      const v = val.trim();
      if (v !== (orig ?? "")) (campos as Record<string, unknown>)[key] = v;
    };
    const diffNum = (s: string, orig: number | null, key: keyof import("@/lib/realtorApi").ListingPatch) => {
      const v = asNum(s);
      if (v !== orig && v != null) (campos as Record<string, unknown>)[key] = v;
    };
    // tri-estado: '' = sin selección (no tocar). ponytail: no se puede volver a "null".
    const diffBool = (val: string, orig: boolean | null, key: keyof import("@/lib/realtorApi").ListingPatch) => {
      if (val === "") return;
      const b = val === "si";
      if (b !== orig) (campos as Record<string, unknown>)[key] = b;
    };

    if (titulo.trim() && titulo.trim() !== (listing.titulo ?? "")) campos.titulo = titulo.trim();
    if (tipo && tipo !== listing.tipo_inmueble) campos.tipo_inmueble = tipo;
    if (precio && Number(precio) > 0 && Number(precio) !== listing.precio) campos.precio = Number(precio);
    diffNum(admin, listing.administracion, "administracion");
    diffNum(area, listing.area_m2, "area_m2");
    diffNum(areaLote, listing.area_lote_m2, "area_lote_m2");
    diffNum(hab, listing.habitaciones, "habitaciones");
    diffNum(banos, listing.banos, "banos");
    diffNum(parqs, listing.parqueaderos, "parqueaderos");
    diffNum(estrato, listing.estrato, "estrato");
    diffNum(antiguedad, listing.antiguedad_anios, "antiguedad_anios");
    diffStr(edificio, listing.nombre_edificio, "nombre_edificio");
    diffStr(direccion, listing.direccion_aprox, "direccion_aprox");
    // Ubicación exacta (pin): el backend convierte lat/lon → geom.
    if (lat != null && lon != null && (lat !== listing.lat || lon !== listing.lon)) {
      campos.lat = lat; campos.lon = lon;
    }
    diffStr(descripcion, listing.descripcion, "descripcion");
    diffStr(tourUrl, listing.tour_url, "tour_url");
    diffStr(videoUrl, listing.video_url, "video_url");
    diffBool(amoblado, listing.amoblado, "amoblado");
    diffBool(mascotas, listing.mascotas, "mascotas");
    diffBool(airbnb, listing.permite_airbnb, "permite_airbnb");
    if (JSON.stringify([...amenidades].sort()) !== JSON.stringify([...(listing.amenidades ?? [])].sort()))
      campos.amenidades = amenidades;

    // Ficha rica → caracteristicas (solo llaves cambiadas; el backend las mergea).
    const caracs: Record<string, unknown> = {};
    const origC = listing.caracteristicas ?? {};
    const richNum = (s: string, key: string) => {
      const v = asNum(s);
      const o = origC[key] == null ? null : Number(origC[key]);
      if (v !== o && v != null) caracs[key] = v;
    };
    const richStr = (s: string, key: string) => {
      const v = s.trim();
      const o = origC[key] == null ? "" : String(origC[key]);
      if (v !== o && v !== "") caracs[key] = v;
    };
    richNum(anoConstr, "ano_construccion");
    richNum(areaPriv, "area_privada_m2");
    richNum(piso, "piso");
    richNum(niveles, "niveles");
    richNum(closets, "closets");
    richStr(estado, "estado");
    richStr(orient, "orientacion");
    richStr(vista, "vista");
    // Plano: guarda solo lo que cambió. Marcar "Mostrar" sobre el dibujo estimado = aprobarlo.
    const planoFinal = plano && mostrarPlano && !hayFotoPlano ? confirmPlan(plano) : plano;
    const cambioDibujo = JSON.stringify(planoFinal) !== JSON.stringify(readFloorPlan(origC));
    const quitoFoto = !hayFotoPlano && readPlanoFoto(origC) != null;
    if (cambioDibujo) caracs.floorplan = planoFinal;
    if (quitoFoto) caracs.plano_url = null;
    if (cambioDibujo || quitoFoto || planoFile || mostrarPlano !== (planoPublico(origC) != null))
      caracs.mostrar_plano = mostrarPlano && (hayFotoPlano || !!plano);
    if (Object.keys(caracs).length) campos.caracteristicas = caracs;

    if (Object.keys(campos).length === 0 && fotos.length === 0) {
      setErr("No hay cambios para guardar");
      return;
    }
    // Valida contra las reglas del backend (ListingPatchRequest) → avisa en línea
    // en vez de un 422 genérico. maxLength en los inputs cubre los largos de texto.
    const fe = validarFicha(campos);
    if (Object.keys(fe).length > 0) {
      setFieldErrs(fe);
      setErr("Corrige los campos marcados.");
      return;
    }
    setFieldErrs({});
    setErr(null);
    try {
      await editar.mutateAsync({ listingId: listing.id, campos, fotos, planoFoto: planoFile });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo guardar");
    }
  };

  const estadoTone = TONE[listing.estado === "publicado" ? "brand" : listing.estado === "rechazado" ? "bad" : "neutral"];

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="Editar ficha del listing">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div
        ref={dialogRef}
        className="paper-theme relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{ borderColor: C.line, background: C.card }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-[17px] font-bold tracking-tight" style={{ color: C.ink }}>Editar ficha</h3>
              <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize" style={{ background: estadoTone.bg, color: estadoTone.fg }}>{listing.estado.replace("_", " ")}</span>
            </div>
            <p className="mt-0.5 truncate text-xs" style={{ color: C.muted }}>
              <span className="capitalize">{listing.operacion}</span> · {listing.barrio || "sin barrio"} · toda la información del inmueble
            </p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="shrink-0 rounded-lg p-1.5 transition hover:bg-black/5" style={{ color: C.muted }}>
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-4 overflow-y-auto px-5 py-5 sm:px-6" style={{ background: C.soft }}>
          <EdSection icon={ClipboardList} title="Datos del aviso">
            <Field label="Título del aviso" counter={`${titulo.length}/90`} className="col-span-2 sm:col-span-3">
              <input value={titulo} maxLength={90} onChange={(e) => setTitulo(e.target.value)} className={edInputCls} placeholder="Apartamento en El Poblado con balcón" />
            </Field>
            <Field label="Tipo de inmueble">
              <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={edInputCls}>
                {EDITOR_TIPO_OPTS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
              </select>
            </Field>
            <Field label={listing.operacion === "arriendo" ? "Canon mensual" : "Precio de venta"}>
              <MoneyInput value={precio} onChange={setPrecio} suffix={listing.operacion === "arriendo" ? "/mes" : undefined} />
              {fieldErrs.precio && <CierreErr msg={fieldErrs.precio} />}
            </Field>
            <Field label="Administración" hint="(opcional)">
              <MoneyInput value={admin} onChange={setAdmin} suffix="/mes" />
              {fieldErrs.administracion && <CierreErr msg={fieldErrs.administracion} />}
            </Field>
          </EdSection>

          <EdSection icon={Maximize2} title="Características">
            <Field label="Área construida"><NumInput value={area} onChange={setArea} icon={Maximize2} suffix="m²" maxLength={7} />{fieldErrs.area_m2 && <CierreErr msg={fieldErrs.area_m2} />}</Field>
            <Field label="Área de lote" hint="(opc.)"><NumInput value={areaLote} onChange={setAreaLote} suffix="m²" maxLength={7} />{fieldErrs.area_lote_m2 && <CierreErr msg={fieldErrs.area_lote_m2} />}</Field>
            <Field label="Antigüedad"><NumInput value={antiguedad} onChange={setAntiguedad} icon={Calendar} suffix="años" maxLength={3} />{fieldErrs.antiguedad_anios && <CierreErr msg={fieldErrs.antiguedad_anios} />}</Field>
            <ChipField label="Habitaciones" icon={Bed} value={hab} onChange={setHab} options={COUNT_0_5} />
            <ChipField label="Baños" icon={Bath} value={banos} onChange={setBanos} options={COUNT_1_5} />
            <ChipField label="Parqueaderos" icon={Car} value={parqs} onChange={setParqs} options={COUNT_0_4} />
            <ChipField label="Estrato" icon={Building2} value={estrato} onChange={setEstrato} options={ESTRATO_OPTS} />
          </EdSection>

          <EdSection icon={Sparkles} title="Ficha detallada" hint="Más detalle = más confianza del comprador">
            <Field label="Año de construcción"><NumInput value={anoConstr} onChange={setAnoConstr} icon={Calendar} maxLength={4} placeholder="2015" /></Field>
            <Field label="Área privada"><NumInput value={areaPriv} onChange={setAreaPriv} suffix="m²" /></Field>
            <Field label="Piso"><NumInput value={piso} onChange={setPiso} icon={Building2} /></Field>
            <Field label="Niveles" hint="(dúplex/casa)"><NumInput value={niveles} onChange={setNiveles} /></Field>
            <Field label="Clósets"><NumInput value={closets} onChange={setClosets} /></Field>
            <ChipField label="Estado del inmueble" icon={Sparkles} value={estado} onChange={setEstado} options={EDITOR_ESTADO_OPTS} />
            <ChipField label="Orientación" icon={Sun} value={orient} onChange={setOrient} options={EDITOR_ORIENT_OPTS} />
            <ChipField label="Vista" icon={Eye} value={vista} onChange={setVista} options={EDITOR_VISTA_OPTS} />
          </EdSection>

          <EdSection icon={Maximize2} title="Plano" hint="Créalo aquí o sube una foto si ya lo tienes" grid={false}>
            <input
              ref={planoInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
              aria-label="Foto del plano" data-testid="plano-foto-input"
              onChange={(e) => { elegirFotoPlano(e.target.files?.[0]); e.target.value = ""; }}
            />
            {hayFotoPlano || plano ? (
              <div className="space-y-3">
                <div className={`mx-auto rounded-xl border p-2 ${!hayFotoPlano && plano && plano.levels.length > 1 ? "max-w-2xl" : "max-w-md"}`} style={{ borderColor: C.line, background: "#FFFFFF" }}>
                  {hayFotoPlano
                    ? <img src={planoPreview ?? planoUrl ?? undefined} alt="Plano de la propiedad" className="mx-auto block max-h-[420px] max-w-full object-contain" />
                    : plano && <FloorplanSvg plan={plano} />}
                </div>
                {!hayFotoPlano && plano?.auto && (
                  <p className="mx-auto max-w-md rounded-lg px-3 py-2 text-center text-xs" style={{ background: "#FFF6E0", color: "#7A5A00" }}>
                    Lo armamos automáticamente con los datos del aviso. Si te gusta, marca la casilla; si no, ajústalo o sube el tuyo.
                  </p>
                )}
                <label className="mx-auto flex min-h-[44px] max-w-md cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5" style={{ borderColor: mostrarPlano ? C.brand : C.line, background: C.card }}>
                  <input type="checkbox" checked={mostrarPlano} onChange={(e) => setMostrarPlano(e.target.checked)} className="h-5 w-5 shrink-0 accent-[#0F8A4F]" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold" style={{ color: C.ink }}>Mostrar este plano</span>
                    <span className="block text-xs" style={{ color: C.muted }}>{mostrarPlano ? "Se verá en el mapa y en el aviso." : "Ahora solo lo ves tú."}</span>
                  </span>
                </label>
                <div className="flex flex-wrap justify-center gap-2">
                  {hayFotoPlano ? (
                    <>
                      <button type="button" onClick={() => planoInputRef.current?.click()} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-semibold" style={{ borderColor: C.line, color: C.brand }}>Cambiar foto</button>
                      <button type="button" onClick={quitarFotoPlano} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-medium" style={{ borderColor: C.line, color: C.sub }}>Quitar foto</button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => setEditarPlano(true)} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-semibold" style={{ borderColor: C.line, color: C.brand }}>Editar plano</button>
                      <button type="button" onClick={() => planoInputRef.current?.click()} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-semibold" style={{ borderColor: C.line, color: C.brand }}>Subir foto del plano</button>
                      <button type="button" onClick={() => { setPlano(null); setMostrarPlano(false); }} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-medium" style={{ borderColor: C.line, color: C.sub }}>Quitar</button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-3 text-center">
                <p className="text-xs" style={{ color: C.muted }}>Aún no tiene plano. Lo armamos con los datos de la ficha y lo ajustas, o subes una foto del tuyo.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPlano(seedFromListing(
                        Number(area) || listing.area_m2, Number(hab) || listing.habitaciones, Number(banos) || listing.banos,
                        { tipo: tipo || listing.tipo_inmueble, niveles: Number(niveles) || null },
                      ));
                      setEditarPlano(true);
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-lg px-4 text-sm font-semibold text-white"
                    style={{ background: C.brand }}
                  >Crear plano</button>
                  <button type="button" onClick={() => planoInputRef.current?.click()} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-semibold" style={{ borderColor: C.line, color: C.brand }}>Subir foto del plano</button>
                </div>
              </div>
            )}
          </EdSection>

          <EdSection icon={Sun} title="Condiciones">
            <CondTile label="Amoblado" value={amoblado} onChange={setAmoblado} />
            <CondTile label="Acepta mascotas" value={mascotas} onChange={setMascotas} />
            <CondTile label="Airbnb / renta corta" value={airbnb} onChange={setAirbnb} />
          </EdSection>

          <EdSection icon={MapPin} title="Ubicación">
            <Field label="Nombre del edificio / unidad" className="col-span-2 sm:col-span-1">
              <input value={edificio} maxLength={FICHA_LIMITES.edificioMax} onChange={(e) => setEdificio(e.target.value)} className={edInputCls} placeholder="Torre Alción" />
            </Field>
            <Field label="Dirección aproximada" className="col-span-2">
              <input value={direccion} maxLength={FICHA_LIMITES.direccionMax} onChange={(e) => setDireccion(e.target.value)} className={edInputCls} placeholder="Cra. 34 # 7 Sur" />
            </Field>
            <div className="col-span-2">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>
                Ubicación exacta en el mapa · arrastra el pin
              </p>
              <LocationPicker lat={lat} lon={lon} onChange={(la, lo) => { setLat(la); setLon(lo); }} height={280} />
            </div>
          </EdSection>

          <EdSection icon={Home} title="Amenidades" grid={false}>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>Interiores</p>
            <div className="mb-4 flex flex-wrap gap-2">
              {EDITOR_AMEN_INT.map((a) => <AmenChip key={a} label={a} on={amenidades.includes(a)} onClick={() => toggleAmen(a)} />)}
            </div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>Comunes / exteriores</p>
            <div className="flex flex-wrap gap-2">
              {EDITOR_AMEN_EXT.map((a) => <AmenChip key={a} label={a} on={amenidades.includes(a)} onClick={() => toggleAmen(a)} />)}
            </div>
          </EdSection>

          <EdSection icon={Camera} title="Multimedia" hint="Tour 3D y video embebibles (Matterport, Kuula, YouTube, Vimeo)">
            <Field label="URL tour 3D / 360°" className="col-span-2 sm:col-span-3">
              <EmbedInput value={tourUrl} onChange={setTourUrl} maxLength={FICHA_LIMITES.urlMax} placeholder="https://my.matterport.com/show/?m=…" />
            </Field>
            <Field label="URL video" className="col-span-2 sm:col-span-3">
              <EmbedInput value={videoUrl} onChange={setVideoUrl} maxLength={FICHA_LIMITES.urlMax} placeholder="https://youtube.com/watch?v=…" />
            </Field>
          </EdSection>

          <EdSection icon={ClipboardList} title="Descripción" grid={false}>
            <Field label="Texto del aviso" counter={`${descripcion.length} car.`}>
              <textarea value={descripcion} maxLength={FICHA_LIMITES.descripcionMax} onChange={(e) => setDescripcion(e.target.value)} className={`${edInputCls} min-h-28 resize-y`} placeholder="Describe el inmueble, el sector y lo que lo hace especial." />
            </Field>
          </EdSection>

          <EdSection icon={Camera} title={`Fotos${fotos.length > 0 ? ` · ${fotos.length} nuevas` : ""}`} hint="Se añaden a las existentes; la primera queda como portada" grid={false}>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setFotos(Array.from(e.target.files ?? []))}
              className="w-full text-sm text-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface file:px-3.5 file:py-2 file:text-xs file:font-semibold file:text-foreground hover:file:bg-muted/40"
            />
          </EdSection>

          {/* Verificación de documentos (DD) — solo si el listing vino de un lead.
              Reabre el checklist tras publicar para ganar/mantener el sello «Verificada». */}
          {listing.intake_id && (
            <section className="rounded-xl border p-4 sm:p-5" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
              <DDChecklistSection intakeId={listing.intake_id} />
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          {err ? <p className="text-sm font-medium" style={{ color: C.bad }}>{err}</p> : <span className="hidden text-xs sm:inline" style={{ color: C.muted }}>Los cambios se publican al guardar.</span>}
          <div className="flex shrink-0 gap-2">
            <button onClick={onClose} className="inline-flex min-h-[44px] items-center justify-center rounded-lg border px-4 text-sm font-medium transition hover:bg-black/5" style={{ borderColor: C.line, color: C.sub }}>
              Cancelar
            </button>
            <button
              onClick={guardar}
              disabled={editar.isPending}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              style={{ background: C.brand }}
            >
              {editar.isPending ? "Guardando…" : "Guardar cambios"}
            </button>
          </div>
        </div>
      </div>
    </div>
    {editarPlano && plano && (
      <FloorplanEditorModal
        initial={plano}
        area={Number(area) || listing.area_m2}
        // Editado por el realtor → deja de ser estimado y queda marcado "Mostrar" (antes
        // quedaba oculto si no marcaba la casilla aparte y el plano no salía en el aviso).
        onSave={(p) => { setPlano(confirmPlan(p)); setMostrarPlano(true); }}
        onClose={() => setEditarPlano(false)}
      />
    )}
    </>
  );
}

// Input refinado del editor: white, borde fino, rounded-lg (estilo dashboard limpio).
export const edInputCls = "w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20";

// Tarjeta de sección: superficie blanca con borde fino + badge de icono tintado
// (estilo del dashboard de referencia). grid=false para contenido libre.
function EdSection({ icon: Icon, title, hint, grid = true, children }: { icon: typeof Home; title: string; hint?: string; grid?: boolean; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border p-4 sm:p-5" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
      <div className="mb-4 flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: "rgba(15,138,79,0.1)" }}>
          <Icon className="h-4 w-4" style={{ color: C.brand }} />
        </span>
        <div className="min-w-0">
          <h4 className="text-sm font-bold leading-tight" style={{ color: C.ink }}>{title}</h4>
          {hint && <p className="mt-0.5 text-[11px] leading-tight" style={{ color: C.muted }}>{hint}</p>}
        </div>
      </div>
      <div className={grid ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : ""}>{children}</div>
    </section>
  );
}

function SegYesNo({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex w-full rounded-lg border p-0.5" style={{ borderColor: C.line, background: C.soft }}>
      {[{ v: "si", l: "Sí" }, { v: "no", l: "No" }].map((o) => {
        const on = value === o.v;
        return (
          <button
            key={o.v}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? "" : o.v)}
            className="min-h-[40px] flex-1 rounded-md text-sm font-semibold transition"
            style={on ? { background: C.brand, color: "#fff" } : { color: C.sub }}
          >
            {o.l}
          </button>
        );
      })}
    </div>
  );
}

function CondTile({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const set = value !== "";
  return (
    <div className="flex flex-col gap-2 rounded-xl border p-3 transition" style={{ borderColor: set ? C.brand : C.line, background: set ? "rgba(15,138,79,0.06)" : C.soft }}>
      <span className="text-xs font-medium" style={{ color: C.sub }}>{label}</span>
      <SegYesNo value={value} onChange={onChange} />
    </div>
  );
}

function AmenChip({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className="inline-flex min-h-[40px] items-center rounded-full border px-3.5 text-xs font-medium transition"
      style={on
        ? { background: C.brand, borderColor: C.brand, color: "#fff" }
        : { background: C.soft, borderColor: C.line, color: C.sub }}
    >
      {label}
    </button>
  );
}

export function Field({ label, hint, counter, className = "", children }: { label: string; hint?: string; counter?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={`grid gap-1.5 ${className}`}>
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium" style={{ color: C.sub }}>
          {label}{hint && <span className="ml-1 font-normal" style={{ color: C.muted }}>{hint}</span>}
        </span>
        {counter && <span className="text-[10px] tabular-nums" style={{ color: C.muted }}>{counter}</span>}
      </span>
      {children}
    </label>
  );
}

// Input con "$" vivo: formatea miles es-CO mientras escriben. Guarda dígitos crudos.
export function MoneyInput({ value, onChange, placeholder, suffix }: { value: string; onChange: (v: string) => void; placeholder?: string; suffix?: string }) {
  const display = value ? Number(value).toLocaleString("es-CO") : "";
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold" style={{ color: C.brand }}>$</span>
      <input inputMode="numeric" value={display} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        className={`${edInputCls} pl-7 ${suffix ? "pr-12" : ""} font-semibold tabular-nums`} />
      {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium" style={{ color: C.muted }}>{suffix}</span>}
    </div>
  );
}

// Input numérico con icono izq. opcional + unidad der. (m², años…).
function NumInput({ value, onChange, icon: Icon, suffix, placeholder, maxLength }: { value: string; onChange: (v: string) => void; icon?: typeof Home; suffix?: string; placeholder?: string; maxLength?: number }) {
  return (
    <div className="relative">
      {Icon && <Icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: C.muted }} />}
      <input inputMode="numeric" value={value} placeholder={placeholder} maxLength={maxLength}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        className={`${edInputCls} ${Icon ? "pl-9" : ""} ${suffix ? "pr-10" : ""} tabular-nums`} />
      {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium" style={{ color: C.muted }}>{suffix}</span>}
    </div>
  );
}

// Selector por chips (tap, no teclear): conteos, estrato y enums cortos. Volver a
// tocar el activo lo deselecciona (queda vacío → el diff no lo toca).
function CountChips({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { v: string; l: string }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value === o.v;
        return (
          <button key={o.v} type="button" aria-pressed={on} onClick={() => onChange(on ? "" : o.v)}
            className="min-h-[40px] min-w-[44px] rounded-lg border px-3 text-sm font-semibold transition"
            style={on
              ? { background: C.brand, borderColor: C.brand, color: "#fff", boxShadow: "0 1px 2px rgba(15,138,79,0.3)" }
              : { background: C.soft, borderColor: C.line, color: C.sub }}>
            {o.l}
          </button>
        );
      })}
    </div>
  );
}

// Fila label(+icono) sobre chips, ancho completo.
function ChipField({ label, icon: Icon, value, onChange, options, className = "col-span-2 sm:col-span-3" }: { label: string; icon?: typeof Home; value: string; onChange: (v: string) => void; options: { v: string; l: string }[]; className?: string }) {
  return (
    <div className={className}>
      <span className="mb-1.5 flex items-center gap-1.5 text-xs font-medium" style={{ color: C.sub }}>
        {Icon && <Icon className="h-3.5 w-3.5" style={{ color: C.muted }} />}{label}
      </span>
      <CountChips value={value} onChange={onChange} options={options} />
    </div>
  );
}

// Opciones de conteo reutilizables.
const COUNT_0_5 = ["0", "1", "2", "3", "4", "5"].map((v) => ({ v, l: v === "5" ? "5+" : v }));
const COUNT_1_5 = ["1", "2", "3", "4", "5"].map((v) => ({ v, l: v === "5" ? "5+" : v }));
const COUNT_0_4 = ["0", "1", "2", "3", "4"].map((v) => ({ v, l: v === "4" ? "4+" : v }));
const ESTRATO_OPTS = ["1", "2", "3", "4", "5", "6"].map((v) => ({ v, l: v }));

// Whitelist de hosts embebibles (espejo del backend _ALLOWED_EMBED_HOSTS). Solo
// para feedback vivo en el input; el backend re-valida y sanea al guardar.
const EMBED_HOSTS = ["matterport.com", "kuula.co", "cloudpano.com", "istaging.com", "ricoh360.com", "insta360.com", "youtube.com", "youtu.be", "vimeo.com"];
function embedState(url: string): "empty" | "ok" | "bad" {
  if (!url.trim()) return "empty";
  try {
    const h = new URL(url.trim()).hostname.toLowerCase();
    return EMBED_HOSTS.some((d) => h === d || h.endsWith("." + d)) ? "ok" : "bad";
  } catch { return "bad"; }
}

// Input de URL embebible con feedback vivo (✓ válido / ✕ host no soportado).
function EmbedInput({ value, onChange, placeholder, maxLength }: { value: string; onChange: (v: string) => void; placeholder?: string; maxLength?: number }) {
  const st = embedState(value);
  const ring = st === "ok" ? C.brand : st === "bad" ? C.bad : C.line;
  return (
    <div>
      <div className="relative">
        <input value={value} placeholder={placeholder} maxLength={maxLength} onChange={(e) => onChange(e.target.value)}
          className={`${edInputCls} pr-9`} style={{ borderColor: ring }} />
        {st !== "empty" && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2">
            {st === "ok"
              ? <Check className="h-4 w-4" style={{ color: C.brand }} />
              : <XCircle className="h-4 w-4" style={{ color: C.bad }} />}
          </span>
        )}
      </div>
      {st === "bad" && <p className="mt-1 text-[11px]" style={{ color: C.bad }}>Host no soportado — se ignorará al guardar.</p>}
    </div>
  );
}

// Etiquetas de las casillas VIEJAS (preguntas del cuestionario). Las nuevas son
// documentos y traen su propio texto desde la API (api/schemas/documentos_dd.py).
const DD_LABEL: Record<string, string> = {
  tiene_escritura: "Escritura",
  al_dia_predial: "Predial al día",
  al_dia_administracion: "Administración al día",
  tiene_hipoteca: "Hipoteca",
  en_propiedad_horizontal: "Propiedad horizontal",
  servicios_al_dia: "Servicios al día",
  estado_civil: "Estado civil",
  es_persona_juridica: "Persona jurídica",
};

function PlausibilidadBanner({ intakeId }: { intakeId: string }) {
  const { data: p } = usePlausibilidad(intakeId);
  if (!p) return null;
  const meta = p.estado === "consistente"
    ? { bg: "rgba(12,163,12,0.08)", fg: C.good, icon: "✓", txt: `Consistente con catastro${p.comuna ? ` (${p.comuna})` : ""} — precio/m² en el rango de la zona${p.ratio_precio_catastro ? ` (${p.ratio_precio_catastro}× avalúo)` : ""}.` }
    : p.estado === "revisar"
    ? { bg: "rgba(250,178,25,0.1)", fg: C.warn, icon: "⚠", txt: `Revisar: ${p.problemas?.join("; ") || "fuera del rango catastral"}.` }
    : { bg: C.soft, fg: C.muted, icon: "·", txt: `Cross-check catastral sin datos${p.motivo ? `: ${p.motivo}` : ""}.` };
  return (
    <div className="mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs" style={{ background: meta.bg, color: meta.fg }}>
      <span aria-hidden className="mt-px font-bold">{meta.icon}</span>
      <span><strong>Cross-check catastro:</strong> {meta.txt} <span style={{ opacity: 0.7 }}>Señal de plausibilidad, no verificación de identidad.</span></span>
    </div>
  );
}

export function DDChecklistSection({ intakeId }: { intakeId: string }) {
  const { data, isLoading, isError } = useDueDiligence(intakeId);
  const verificar = useVerificarDDItem(intakeId);
  const subir = useSubirEvidenciaDD(intakeId);
  // Casillas viejas no traen `obligatorio`: todas contaban → se tratan como obligatorias.
  const oblig = data?.items.filter((i) => i.obligatorio !== false) ?? [];
  const opc = data?.items.filter((i) => i.obligatorio === false) ?? [];
  const faltan = oblig.filter((i) => i.estado !== "verificado").length;

  return (
    <section className="md:col-span-2">
      <h3 className="text-sm font-semibold" style={{ color: C.ink }}>Documentos del inmueble</h3>
      <p className="mt-0.5 text-xs" style={{ color: C.muted }}>
        Pídele estos documentos al propietario, revísalos y adjunta una foto o PDF.
        {data && oblig.length > 0 && (faltan === 0
          ? " Ya tiene el sello «Verificada»."
          : ` Te ${faltan === 1 ? "falta 1" : `faltan ${faltan}`} para el sello «Verificada».`)}
      </p>

      <PlausibilidadBanner intakeId={intakeId} />

      {isLoading && <Skeleton className="mt-3 h-32 rounded-lg" />}
      {isError && <p className="mt-3 text-sm" style={{ color: C.bad }}>No se pudieron cargar los documentos.</p>}

      {oblig.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-xl" style={{ background: C.soft, border: `1px solid ${C.line}` }}>
          {oblig.map((item, i) => (
            <DDItemRow key={item.id} item={item} first={i === 0} verificar={verificar} subir={subir} />
          ))}
        </div>
      )}
      {opc.length > 0 && (
        <>
          <p className="mt-4 text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>Si aplica (no cuentan para el sello)</p>
          <div className="mt-1.5 overflow-hidden rounded-xl" style={{ background: C.soft, border: `1px solid ${C.line}` }}>
            {opc.map((item, i) => (
              <DDItemRow key={item.id} item={item} first={i === 0} verificar={verificar} subir={subir} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// "Dijo: escritura sí · hipoteca no" — lo que declaró el propietario, para contrastar.
const DECL_CORTO: Record<string, string> = { tiene_escritura: "escritura", tiene_hipoteca: "hipoteca" };
function declaradoTexto(v: import("@/lib/realtorApi").DDItem["declarado"]): string | null {
  const sn = (b: unknown) => (b === true ? "sí" : b === false ? "no" : null);
  if (v == null) return null;
  if (typeof v === "object") {
    const partes = Object.entries(v).map(([k, b]) => sn(b) && `${DECL_CORTO[k] ?? k.replaceAll("_", " ")} ${sn(b)}`).filter(Boolean);
    return partes.length ? partes.join(" · ") : null;
  }
  return sn(v) ?? String(v);
}

function DDItemRow({ item, first, verificar, subir }: {
  item: import("@/lib/realtorApi").DDItem; first: boolean;
  verificar: ReturnType<typeof useVerificarDDItem>; subir: ReturnType<typeof useSubirEvidenciaDD>;
}) {
  const pend = item.estado === "pendiente";

  // Descarga autenticada del archivo guardado en la DB (bytea) → blob → nueva pestaña.
  const verArchivo = async () => {
    try {
      const { authHeaders } = await import("@/lib/apiClient");
      const r = await fetch(`${API_BASE_URL}/due-diligence/${item.id}/evidencia`, { headers: await authHeaders() });
      if (!r.ok) throw new Error();
      window.open(URL.createObjectURL(await r.blob()), "_blank");
    } catch { toast.error("No se pudo abrir el archivo"); }
  };

  return (
    <div className="flex flex-col gap-2 px-4 py-2.5" style={first ? undefined : { borderTop: `1px solid ${C.line}` }}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <span className="text-sm font-medium" style={{ color: C.ink }}>{item.texto ?? DD_LABEL[item.clave] ?? item.clave.replaceAll("_", " ")}</span>
          {declaradoTexto(item.declarado) && (
            <span className="ml-2 text-xs" style={{ color: C.muted }}>el propietario dijo: {declaradoTexto(item.declarado)}</span>
          )}
          {item.ayuda && <p className="mt-0.5 text-xs leading-snug" style={{ color: C.muted }}>{item.ayuda}</p>}
          {item.nota && <span className="ml-2 text-xs italic" style={{ color: C.muted }}>“{item.nota}”</span>}
        </div>
        {pend ? (
          <div className="flex shrink-0 gap-2">
            <button
              onClick={() => verificar.mutate({ itemId: item.id, estado: "verificado" })}
              disabled={verificar.isPending}
              className="rounded-xl px-3 py-1 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50"
              style={{ background: C.brand }}
            >
              Verificado
            </button>
            <button
              onClick={() => verificar.mutate({ itemId: item.id, estado: "rechazado" })}
              disabled={verificar.isPending}
              className="rounded-xl px-3 py-1 text-xs font-semibold transition hover:opacity-80 disabled:opacity-50"
              style={{ border: `1px solid ${C.line}`, color: C.ink }}
            >
              Rechazar
            </button>
          </div>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs" style={{ color: item.estado === "verificado" ? C.good : C.bad }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.estado === "verificado" ? C.good : C.bad }} aria-hidden />
            {item.estado === "verificado" ? "Verificado" : "Rechazado"}
          </span>
        )}
      </div>

      {/* Evidencia: existente (link + archivo) + controles para adjuntar */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {/* Link legado (ya no se crean nuevos): se muestra si un item viejo lo tiene. */}
        {item.evidencia && (
          <a href={item.evidencia} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium underline"
            style={{ color: C.brand }}>🔗 {item.evidencia.length > 32 ? item.evidencia.slice(0, 32) + "…" : item.evidencia}</a>
        )}
        {item.tiene_archivo && (
          <button onClick={verArchivo} className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium underline" style={{ color: C.brand }}>
            📄 {item.evidencia_nombre ?? "archivo"}
          </button>
        )}
        <label className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 font-medium" style={{ border: `1px solid ${C.line}`, color: C.sub }}>
          {subir.isPending ? "Subiendo…" : "📎 Adjuntar archivo"}
          <input
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) subir.mutate({ itemId: item.id, archivo: f }); }}
          />
        </label>
      </div>
    </div>
  );
}

export function DeclaradoItem({ label, value }: { label: string; value: boolean | null }) {
  return (
    <li className="flex items-center justify-between gap-2 py-2 text-[13px]" style={{ borderColor: C.line }}>
      <span style={{ color: C.ink }}>{label}</span>
      {value === true  && <span className="inline-flex items-center gap-1 font-semibold" style={{ color: TONE.brand.fg }}><CheckCircle className="h-4 w-4" /> Sí</span>}
      {value === false && <span className="inline-flex items-center gap-1 font-semibold" style={{ color: TONE.bad.fg }}><XCircle className="h-4 w-4" /> No</span>}
      {value == null   && <span style={{ color: C.muted }}>Sin dato</span>}
    </li>
  );
}
