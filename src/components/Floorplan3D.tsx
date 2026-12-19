// Vista 3D del plano (beneficio de las agencias con patrocinio de comuna): maqueta que se gira,
// se le levanta la cubierta y deja entrar a cada espacio; si el espacio tiene foto o video, lo
// muestra en una tarjeta. La geometría sale de buildScene3D (mismo plano que el dibujo 2D).
// three.js se carga solo cuando la sección entra en pantalla.
import { useEffect, useMemo, useRef, useState } from "react";
import { buildScene3D, type Mat3D, type Scene3D } from "@/lib/floorplan3d";
import type { FloorPlan } from "@/lib/floorplan";
import { useT } from "@/lib/i18n";

export type Tour3DMedia = Record<string, { foto?: string; video?: string; poster?: string }>;

/** Lee caracteristicas.tour3d tal como lo entrega el API público (on: true = habilitado). */
export function readTour3D(c: unknown): { media: Tour3DMedia } | null {
  const t = (c as { tour3d?: { on?: unknown; rooms?: unknown } } | null | undefined)?.tour3d;
  if (!t || t.on !== true) return null;
  return { media: t.rooms && typeof t.rooms === "object" ? (t.rooms as Tour3DMedia) : {} };
}

type ViewId = "exterior" | "plan" | (string & {});
type Engine = { go: (v: ViewId, cardOpen: boolean) => void; dispose: () => void };

const COLORS: Record<Mat3D, string> = {
  slab: "#9b9a96", floor: "#d9d5cd", tile: "#b9b4ab", deck: "#b98556", wall: "#efeae2", ext: "#8d877e",
  glass: "#bfd8de", frame: "#1a1c20", wood: "#ad8257", white: "#f4f1ec", sofa: "#d9d2c6", linen: "#f1ede6",
  dark: "#15171a", steel: "#b9bcc0", water: "#9fdcea", leaf: "#3f7d45", rug: "#cfc6b6",
};

async function mountEngine(
  canvas: HTMLCanvasElement, wrap: HTMLElement, scene3d: Scene3D,
  spotEls: Map<string, HTMLElement>, onUserMove: () => void,
): Promise<Engine> {
  const THREE = await import("three");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0B0D12");
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400);
  scene.add(new THREE.HemisphereLight("#eef2fb", "#6b6257", 1.7));

  const cx = (scene3d.minX + scene3d.maxX) / 2, cz = (scene3d.minZ + scene3d.maxZ) / 2;
  const sx = scene3d.maxX - scene3d.minX, sz = scene3d.maxZ - scene3d.minZ;
  const R = Math.max(sx, sz, 4);

  const sun = new THREE.DirectionalLight("#ffe2bd", 2.1);
  sun.position.set(-R * 0.45, R * 2.2, R * 0.55);   // alto: los muros no dejan los cuartos en sombra
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.5, far: R * 5 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 5;
  scene.add(sun);

  const disposables: { dispose: () => void }[] = [];
  const unit = new THREE.BoxGeometry(1, 1, 1); disposables.push(unit);
  const material = (m: Mat3D, transparent = false) => {
    const mat = m === "glass"
      ? new THREE.MeshPhysicalMaterial({ color: COLORS.glass, roughness: 0.05, transparent: true, opacity: 0.18, depthWrite: false })
      : new THREE.MeshStandardMaterial({
          color: COLORS[m], roughness: m === "steel" ? 0.35 : m === "floor" || m === "tile" ? 0.55 : 0.88,
          metalness: m === "steel" ? 0.8 : 0, transparent,
          ...(m === "water" ? { emissive: new THREE.Color("#3aa7c4"), emissiveIntensity: 0.45, roughness: 0.08 } : {}),
          ...(m === "leaf" ? { flatShading: true } : {}),
        });
    disposables.push(mat);
    return mat;
  };
  // una malla instanciada por material: decenas de cajas, un puñado de draw calls
  const dummy = new THREE.Object3D();
  const instanced = (boxes: Scene3D["boxes"], m: Mat3D, parent: import("three").Object3D, transparent = false) => {
    const mesh = new THREE.InstancedMesh(unit, material(m, transparent), boxes.length);
    boxes.forEach((b, i) => {
      dummy.position.set(b.x + b.w / 2 - cx, b.y + b.h / 2, b.z + b.d / 2 - cz);
      dummy.scale.set(b.w, b.h, b.d); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.castShadow = m !== "glass"; mesh.receiveShadow = m !== "glass";
    parent.add(mesh);
    disposables.push(mesh);   // InstancedMesh guarda su propio búfer de instancias en la GPU
    return mesh;
  };
  const byMat = new Map<Mat3D, Scene3D["boxes"]>();
  for (const b of scene3d.boxes) byMat.set(b.m, [...(byMat.get(b.m) ?? []), b]);
  byMat.forEach((boxes, m) => instanced(boxes, m, scene));
  const roof = new THREE.Group(); scene.add(roof);
  const roofMesh = scene3d.roof.length ? instanced(scene3d.roof, "slab", roof, true) : null;
  const roofMat = roofMesh ? (roofMesh.material as import("three").MeshStandardMaterial) : null;

  // ---- cámara en órbita ----
  const aspect = () => wrap.clientWidth / Math.max(1, wrap.clientHeight);
  const fit = () => Math.max(1, 1.3 / aspect());
  const portrait = () => aspect() < 0.95;
  const target = (x: number, y: number, z: number) => new THREE.Vector3(x - cx, y, z - cz);
  const VIEWS = {
    exterior: () => ({ t: target(cx, portrait() ? -R * 0.12 : scene3d.alt * 0.4, cz), theta: 0.6, phi: 1.26, r: (R * 1.55 + 6) * fit() }),
    plan: () => ({ t: target(cx, 0.6, cz), theta: sx >= sz === portrait() ? Math.PI / 2 : 0.3, phi: portrait() ? 0.3 : 0.5, r: (R * 1.5 + 5) * fit() }),
  };
  const cam = { ...VIEWS.exterior() };
  let view: ViewId = "exterior", cardOpen = false, roofOn = true, vel = 0, lastInput = 0, need = 3, raf = 0, dead = false;
  type Tw = { t0: number; dur: number; step: (k: number) => void; done?: () => void };
  const tweens = new Set<Tw>();
  let camTween: Tw | null = null, roofTween: Tw | null = null;
  const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  const tween = (dur: number, step: Tw["step"], done?: Tw["done"]) => { const tw = { t0: performance.now(), dur, step, done }; tweens.add(tw); return tw; };
  const flyTo = (to: { t: import("three").Vector3; theta: number; phi: number; r: number }, dur: number) => {
    if (camTween) tweens.delete(camTween);
    const from = { t: cam.t.clone(), theta: cam.theta, phi: cam.phi, r: cam.r };
    let dth = to.theta - from.theta; dth = Math.atan2(Math.sin(dth), Math.cos(dth));
    camTween = tween(dur, (k) => {
      cam.t.lerpVectors(from.t, to.t, k); cam.theta = from.theta + dth * k;
      cam.phi = from.phi + (to.phi - from.phi) * k; cam.r = from.r + (to.r - from.r) * k;
    });
  };
  const setRoof = (on: boolean) => {
    if (on === roofOn || !roofMat) { roofOn = on; return; }
    roofOn = on;
    const y0 = roof.position.y, y1 = on ? 0 : scene3d.alt * 2.4, o0 = roofMat.opacity, o1 = on ? 1 : 0;
    roof.visible = true;
    if (roofTween) tweens.delete(roofTween);
    roofTween = tween(1300, (k) => { roof.position.y = y0 + (y1 - y0) * k; roofMat.opacity = o0 + (o1 - o0) * k; renderer.shadowMap.needsUpdate = true; },
      () => { roof.visible = on; roofTween = null; renderer.shadowMap.needsUpdate = true; });
  };
  const go = (v: ViewId, open: boolean, dur = 1500) => {
    view = v; cardOpen = open; vel = 0; need = 3; lastInput = performance.now();
    const spot = scene3d.spots.find((s) => s.key === v);
    if (spot) { setRoof(false); flyTo({ t: target(spot.x, 1, spot.z), theta: cam.theta, phi: 0.5, r: Math.max(9, R * 1.05) * Math.min(fit(), 1.6) }, dur); }
    else { const id = v === "exterior" ? "exterior" : "plan"; setRoof(id === "exterior"); flyTo(VIEWS[id](), dur + 200); }
  };

  // ---- entrada: arrastrar para girar, rueda o pellizco para acercar ----
  const pts = new Map<number, PointerEvent>(); let pinch = 0;
  const clampR = (r: number) => Math.min(Math.max(r, 4), R * 6 + 20);
  const down = (e: PointerEvent) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); vel = 0; if (camTween) { tweens.delete(camTween); camTween = null; } };
  const move = (e: PointerEvent) => {
    const p = pts.get(e.pointerId); if (!p) return;
    if (pts.size === 1) {
      const dx = e.clientX - p.clientX, dy = e.clientY - p.clientY;
      cam.theta -= dx * 0.006; vel = -dx * 0.006; cam.phi = Math.min(1.36, Math.max(0.12, cam.phi - dy * 0.004));
    }
    pts.set(e.pointerId, e);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      vel = 0; if (pinch) cam.r = clampR(cam.r * (pinch / d)); pinch = d;
    }
    lastInput = performance.now(); onUserMove();
  };
  const up = (e: PointerEvent) => { pts.delete(e.pointerId); pinch = 0; };
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 40) return;   // el scroll suave de la página no acerca la maqueta
    e.preventDefault(); cam.r = clampR(cam.r * (1 + Math.sign(e.deltaY) * 0.08)); lastInput = performance.now(); need = 3;
  };
  canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", wheel, { passive: false });

  let shape = "";
  const resize = () => {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); need = 3;
    const s = String(portrait());
    if (shape && s !== shape) go(view, cardOpen, 400);
    shape = s;
  };
  const ro = new ResizeObserver(resize); ro.observe(wrap); resize();

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const v3 = new THREE.Vector3();
  const frame = (now: number) => {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    const ran = tweens.size > 0;
    for (const tw of [...tweens]) {
      const k = Math.min(1, (now - tw.t0) / tw.dur); tw.step(ease(k));
      if (k === 1) { tweens.delete(tw); if (tw === camTween) camTween = null; tw.done?.(); }
    }
    const turning = !reduce && view === "exterior" && now - lastInput > 4000 && !document.hidden;
    if (!(ran || tweens.size || pts.size || Math.abs(vel) > 1e-4 || turning || need > 0)) return;   // quieto: no se repinta
    if (need > 0) need--;
    if (!pts.size && !camTween) { cam.theta += vel; vel *= 0.92; if (turning) cam.theta += 0.0012; }
    const s = Math.sin(cam.phi);
    camera.position.set(cam.t.x + cam.r * s * Math.sin(cam.theta), cam.t.y + cam.r * Math.cos(cam.phi), cam.t.z + cam.r * s * Math.cos(cam.theta));
    const w = wrap.clientWidth, h = wrap.clientHeight;
    // con la tarjeta abierta, el espacio se centra en la parte libre de la vista
    const wide = w >= 640;
    camera.setViewOffset(w, h, cardOpen && wide ? w * 0.17 : 0, cardOpen && !wide ? h * 0.24 : 0, w, h);
    camera.lookAt(cam.t);
    renderer.render(scene, camera);
    for (const sp of scene3d.spots) {
      const el = spotEls.get(sp.key); if (!el) continue;
      v3.set(sp.x - cx, 1.1, sp.z - cz).project(camera);
      const hide = view === "exterior" || roofOn || v3.z > 1 || sp.key === view;
      el.style.opacity = hide ? "0" : "1"; el.style.pointerEvents = hide ? "none" : "auto"; (el as HTMLElement & { inert: boolean }).inert = hide;
      el.style.transform = `translate(-50%,-50%) translate(${(((v3.x + 1) / 2) * w).toFixed(1)}px,${(((1 - v3.y) / 2) * h).toFixed(1)}px)`;
    }
  };
  raf = requestAnimationFrame(frame);

  return {
    go: (v, open) => go(v, open),
    dispose: () => {
      dead = true; cancelAnimationFrame(raf); ro.disconnect();
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up); canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("wheel", wheel);
      disposables.forEach((d) => d.dispose()); sun.shadow.map?.dispose(); renderer.dispose();
    },
  };
}

export function Floorplan3D({ plan, media = {} }: { plan: FloorPlan; media?: Tour3DMedia }) {
  const t = useT();
  const [level, setLevel] = useState(0);
  const [view, setView] = useState<ViewId>("exterior");
  const [state, setState] = useState<"idle" | "ready" | "failed">("idle");
  const [hint, setHint] = useState(true);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const spotEls = useRef(new Map<string, HTMLElement>());
  const touched = useRef(false);

  // La ficha arma un objeto `plan` nuevo en cada render: se compara por contenido, para que un
  // re-render cualquiera de la ficha no desmonte la maqueta (ni corte el video que se está viendo).
  const planKey = JSON.stringify(plan);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const scene3d = useMemo(() => buildScene3D(plan, level), [planKey, level]);
  const hasMedia = (k: string) => !!(media[k]?.video || media[k]?.foto);
  const current = scene3d.spots.find((s) => s.key === view);
  const card = current && hasMedia(current.key) ? media[current.key] : null;

  // Se monta al entrar en pantalla (three.js pesa; quien no baja hasta el plano no lo descarga).
  useEffect(() => {
    const wrap = wrapRef.current, canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    let engine: Engine | null = null, cancelled = false, intro = 0;
    const start = () => {
      mountEngine(canvas, wrap, scene3d, spotEls.current, () => { touched.current = true; setHint(false); })
        .then((e) => {
          if (cancelled) { e.dispose(); return; }
          engine = e; engineRef.current = e; setState("ready");
          // entrada: se levanta la cubierta y queda la planta, salvo que la persona ya esté girando
          intro = window.setTimeout(() => { if (!touched.current) setView("plan"); }, 1800);
        })
        .catch(() => { if (!cancelled) setState("failed"); });
    };
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: "200px" });
    io.observe(wrap);
    return () => { cancelled = true; io.disconnect(); window.clearTimeout(intro); engine?.dispose(); engineRef.current = null; setState("idle"); setView("exterior"); };
  }, [scene3d]);

  useEffect(() => { engineRef.current?.go(view, !!card); }, [view, card, state]);
  useEffect(() => {
    if (!card) return;
    // En captura y sin dejarlo seguir: Escape cierra la tarjeta del espacio, no la ficha entera
    // (la ficha escucha Escape en document y se cerraría primero).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); e.preventDefault(); setView("plan");
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [card]);

  if (state === "failed") return null;   // sin WebGL queda el plano 2D, que va justo encima

  const pick = (v: ViewId) => { touched.current = true; setHint(false); setView(v); };
  const withMedia = scene3d.spots.filter((s) => hasMedia(s.key));
  const step = (d: number) => {
    if (!withMedia.length || !current) return;
    const i = withMedia.findIndex((s) => s.key === current.key);
    pick(withMedia[(i + d + withMedia.length) % withMedia.length].key);
  };
  const chip = (id: ViewId, label: string) => (
    <button key={id} type="button" aria-pressed={view === id} onClick={() => pick(id)}
            className={`h-9 flex-none rounded-full border px-3.5 text-[13px] transition-colors ${view === id ? "border-white bg-white font-semibold text-[#0B0D12]" : "border-white/15 bg-[#111827]/70 font-medium text-[#E5E7EB] backdrop-blur"}`}>
      {label}
    </button>
  );

  return (
    <section className="space-y-2.5" aria-label={t("Vista 3D de la propiedad", "3D view of the property")}>
      <div className="flex items-end justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-[#1F1F1F]">{t("Vista 3D", "3D view")}</h3>
          <p className="text-xs text-[#6B6B6B]">{t("Gira la maqueta y toca un espacio para entrar.", "Rotate the model and tap a space to step in.")}</p>
        </div>
        {plan.levels.length > 1 && (
          <div role="tablist" className="flex gap-1">
            {plan.levels.map((lv, i) => (
              <button key={i} role="tab" type="button" aria-selected={i === level} onClick={() => setLevel(i)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${i === level ? "border-[#1F1F1F] bg-[#1F1F1F] text-white" : "border-[#DADADA] text-[#1F1F1F] hover:bg-[#F5F5F5]"}`}>
                {lv.n}
              </button>
            ))}
          </div>
        )}
      </div>
      <div ref={wrapRef} className="relative aspect-[4/5] w-full overflow-hidden rounded-xl bg-[#0B0D12] sm:aspect-[16/10]">
        <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full cursor-grab touch-none active:cursor-grabbing"
                aria-label={t("Maqueta 3D de la propiedad", "3D model of the property")} />
        {state !== "ready" && (
          <div className="absolute inset-0 grid place-items-center text-sm text-[#A3A8B3]">{t("Cargando la vista 3D…", "Loading the 3D view…")}</div>
        )}
        {state === "ready" && hint && (
          <p className="pointer-events-none absolute inset-x-0 top-3 text-center text-xs text-[#A3A8B3]">{t("Arrastra para girar", "Drag to rotate")}</p>
        )}
        <div className="pointer-events-none absolute inset-0">
          {scene3d.spots.map((s) => (
            <button key={s.key} type="button" onClick={() => pick(s.key)} aria-label={s.name}
                    ref={(el) => { if (el) spotEls.current.set(s.key, el); else spotEls.current.delete(s.key); }}
                    style={{ opacity: 0, pointerEvents: "none" }}
                    className="absolute left-0 top-0 flex flex-col items-center gap-1 p-1.5 text-white transition-opacity duration-300 sm:flex-row sm:gap-2">
              <i className={`block rounded-full ${hasMedia(s.key) ? "h-4 w-4 bg-white shadow-[0_0_0_5px_rgba(255,255,255,.22),0_4px_14px_rgba(0,0,0,.5)]" : "h-2.5 w-2.5 bg-white/70"}`} />
              <span className={`whitespace-nowrap rounded-full border border-white/15 px-2.5 py-1 text-[11px] backdrop-blur sm:text-xs ${hasMedia(s.key) ? "bg-[#0B0D12]/80 font-semibold" : "bg-[#0B0D12]/50 font-medium text-[#D1D5DB]"}`}>{s.name}</span>
            </button>
          ))}
        </div>
        {state === "ready" && (
          <nav aria-label={t("Vistas", "Views")} className={`absolute inset-x-0 bottom-3 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none] sm:justify-center ${card ? "max-sm:hidden" : ""}`}>
            {chip("exterior", t("Exterior", "Exterior"))}
            {chip("plan", t("Planta", "Floor plan"))}
            {withMedia.map((s) => chip(s.key, s.name))}
          </nav>
        )}
        {card && current && (
          <aside className="absolute inset-x-2 bottom-2 z-10 flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0F131C]/95 text-white shadow-2xl backdrop-blur sm:inset-x-auto sm:bottom-14 sm:right-3 sm:top-3 sm:w-[34%] sm:min-w-[230px]">
            <button type="button" onClick={() => pick("plan")} aria-label={t("Cerrar", "Close")}
                    className="absolute right-2 top-2 z-10 grid h-9 w-9 place-items-center rounded-full bg-[#0B0D12]/70 text-xl leading-none">×</button>
            <div className="relative h-[42%] min-h-0 flex-none bg-black max-sm:h-44 sm:h-auto sm:flex-1">
              {card.video
                ? <video key={card.video} src={card.video} poster={card.poster ?? card.foto} muted loop playsInline autoPlay className="h-full w-full object-cover" />
                : <img src={card.foto} alt={current.name} className="h-full w-full object-cover" />}
            </div>
            <div className="flex items-center gap-2 px-3.5 py-3">
              <h4 className="mr-auto truncate text-base font-semibold">{current.name}</h4>
              {withMedia.length > 1 && (
                <>
                  <button type="button" onClick={() => step(-1)} aria-label={t("Espacio anterior", "Previous space")} className="grid h-9 w-9 place-items-center rounded-full border border-white/15">←</button>
                  <button type="button" onClick={() => step(1)} aria-label={t("Espacio siguiente", "Next space")} className="grid h-9 w-9 place-items-center rounded-full border border-white/15">→</button>
                </>
              )}
            </div>
          </aside>
        )}
      </div>
      <p className="text-xs text-[#6B6B6B]">{t("Maqueta ilustrativa a partir del plano · medidas y mobiliario aproximados.", "Illustrative model built from the floor plan · approximate sizes and furniture.")}</p>
    </section>
  );
}
