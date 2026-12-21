// Vista 3D del plano (beneficio de las agencias con patrocinio de comuna): maqueta que se gira,
// se le levanta la cubierta y deja entrar a cada espacio; si el espacio tiene foto o video, lo
// muestra en una tarjeta. La geometría sale de buildScene3D (mismo plano que el dibujo 2D).
// three.js se carga solo cuando la sección entra en pantalla.
import { useEffect, useMemo, useRef, useState } from "react";
import { buildScene3D, type Mat3D, type Scene3D, planSpots } from "@/lib/floorplan3d";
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
type Engine = { go: (v: ViewId, cardOpen: boolean) => void; relayout: () => void; dispose: () => void };

const COLORS: Record<Mat3D, string> = {
  slab: "#8c8a86", floor: "#dccfb9", tile: "#c4b8a4", deck: "#b98556", wall: "#eadfca", ext: "#cdb994",
  glass: "#bfd8de", frame: "#1a1c20", wood: "#ad8257", white: "#f4f1ec", sofa: "#d9d2c6", linen: "#f1ede6",
  dark: "#15171a", steel: "#b9bcc0", water: "#9fdcea", leaf: "#3f7d45", rug: "#cbb894",
};

async function mountEngine(
  canvas: HTMLCanvasElement, wrap: HTMLElement, scene3d: Scene3D,
  spotEls: Map<string, HTMLElement>, onUserMove: () => void,
): Promise<Engine> {
  const THREE = await import("three");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400);
  scene.add(new THREE.HemisphereLight("#eaf0fb", "#6f5f4c", 1.55));

  const cx = (scene3d.minX + scene3d.maxX) / 2, cz = (scene3d.minZ + scene3d.maxZ) / 2;
  const sx = scene3d.maxX - scene3d.minX, sz = scene3d.maxZ - scene3d.minZ;
  const R = Math.max(sx, sz, 4);
  const entrada = scene3d.marks.find((m) => m.kind === "entry") ?? null;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const sun = new THREE.DirectionalLight("#ffd7a8", 2.4);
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
  for (const b of scene3d.boxes) { const l = byMat.get(b.m); if (l) l.push(b); else byMat.set(b.m, [b]); }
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
    plan: () => {
      let theta = sx >= sz === portrait() ? Math.PI / 2 : 0.3;
      // la cámara queda del lado (sin θ, cos θ) del centro: si la entrada está del otro lado, se da la vuelta
      if (entrada && Math.sin(theta) * (entrada.x - cx) + Math.cos(theta) * (entrada.z - cz) < 0) theta += Math.PI;
      return { t: target(cx, 0.6, cz), theta, phi: portrait() ? 0.3 : 0.5, r: (R * 1.5 + 5) * fit() };
    },
  };
  const cam = { ...VIEWS.exterior() };
  let view: ViewId = "exterior", cardOpen = false, roofOn = true, vel = 0, lastInput = 0, need = 3, raf = 0, dead = false;
  type Tw = { t0: number; dur: number; step: (k: number) => void; done?: () => void };
  const tweens = new Set<Tw>();
  let camTween: Tw | null = null, roofTween: Tw | null = null;
  const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  const tween = (dur: number, step: Tw["step"], done?: Tw["done"]) => { const tw = { t0: performance.now(), dur: reduce ? 1 : dur, step, done }; tweens.add(tw); return tw; };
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

  const v3 = new THREE.Vector3();
  let orden = [...scene3d.spots], firmaPri = "";
  const ordenar = () => {
    const f = scene3d.spots.map((sp) => spotEls.get(sp.key)?.dataset.pri ?? "0").join("");
    if (f === firmaPri) return;
    firmaPri = f; orden = [...scene3d.spots].sort((x, y) => Number(spotEls.get(y.key)?.dataset.pri ?? 0) - Number(spotEls.get(x.key)?.dataset.pri ?? 0));
  };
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
    ordenar();
    const puestos: [number, number, number, number][] = [];   // cajas ya ocupadas (x0, y0, x1, y1)
    const choca = (x0: number, y0: number, x1: number, y1: number) => puestos.some((p) => x0 < p[2] && x1 > p[0] && y0 < p[3] && y1 > p[1]);
    // misma condición que las clases `sm:` de los rótulos (ancho de la VENTANA, no del visor)
    const fila = window.innerWidth >= 640, grande = wrap.dataset.full === "1";
    const marca = (m: Scene3D["marks"][number]) => {
      const el = spotEls.get(`@${m.key}`); if (!el) return;
      v3.set(m.x - cx, m.kind === "entry" ? 1.4 : 0.3, m.z - cz).project(camera);
      let px = ((v3.x + 1) / 2) * w, py = ((1 - v3.y) / 2) * h;
      const bw = 34 + m.name.length * 7.4, bh = 28;
      let hide = v3.z > 1 || (m.kind === "hall" && (view !== "plan" || roofOn));
      if (m.kind === "entry") {
        // la entrada es la referencia para ubicarse: se ve también dentro de un espacio, y si su
        // punto cae fuera del cuadro (apartamento largo, tarjeta abierta) se pega al borde
        // márgenes para la barra de arriba y los botones de abajo; en un visor bajo se reducen hasta centrar
        const mx = Math.min(bw / 2 + 8, w / 2), my = Math.min(64 + bh / 2, h / 2);
        px = Math.min(Math.max(px, mx), w - mx); py = Math.min(Math.max(py, my), h - my);
      } else if (!hide && choca(px - bw / 2, py - bh / 2, px + bw / 2, py + bh / 2)) hide = true;
      el.style.opacity = hide ? "0" : "1";
      if (m.kind === "entry") el.setAttribute("aria-hidden", hide ? "true" : "false");
      el.style.transform = `translate(-50%,-50%) translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`;
      if (!hide) puestos.push([px - bw / 2, py - bh / 2, px + bw / 2, py + bh / 2]);
    };
    for (const m of scene3d.marks) if (m.kind === "entry") marca(m);
    // después los espacios con foto o video: si dos rótulos chocan, el que cede es el que no lleva nada
    for (const sp of orden) {
      const el = spotEls.get(sp.key); if (!el) continue;
      v3.set(sp.x - cx, 1.1, sp.z - cz).project(camera);
      const hide = view === "exterior" || roofOn || v3.z > 1 || sp.key === view;
      el.style.opacity = hide ? "0" : "1"; el.style.pointerEvents = hide ? "none" : "auto"; (el as HTMLElement & { inert: boolean }).inert = hide;
      const px = ((v3.x + 1) / 2) * w, py = ((1 - v3.y) / 2) * h;
      el.style.transform = `translate(-50%,-50%) translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`;
      if (hide) continue;
      // ancho estimado por el largo del nombre: medir el DOM en cada cuadro obligaría a recalcular el diseño
      const tw = 26 + sp.name.length * (grande ? 7.6 : 6.6), bw = fila ? tw + 30 : tw, bh = fila ? 30 : 46;
      const lleno = choca(px - bw / 2, py - bh / 2, px + bw / 2, py + bh / 2);
      const texto = el.lastElementChild as HTMLElement | null;
      if (texto) texto.style.display = lleno ? "none" : "";
      if (lleno) puestos.push([px - 11, py - 11, px + 11, py + 11]); else puestos.push([px - bw / 2, py - bh / 2, px + bw / 2, py + bh / 2]);
    }
    for (const m of scene3d.marks) if (m.kind !== "entry") marca(m);   // los pasillos, donde quede sitio
  };
  raf = requestAnimationFrame(frame);

  return {
    go: (v, open) => go(v, open),
    relayout: () => { need = 3; },   // cambió qué espacios llevan foto: se recolocan los rótulos aunque la cámara esté quieta
    dispose: () => {
      dead = true; cancelAnimationFrame(raf); ro.disconnect();
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up); canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("wheel", wheel);
      disposables.forEach((d) => d.dispose()); sun.shadow.map?.dispose(); renderer.dispose();
    },
  };
}

export type Tour3DInfo = { titulo: string; zona?: string | null; hab?: number | null; banos?: number | null; area?: number | null; precio?: string | null };

const FONDO = "radial-gradient(120% 90% at 50% 38%, #1b2745 0%, #101829 48%, #0B0D12 100%)";
const DISPLAY = { fontFamily: "var(--font-display)" } as const;

export function Floorplan3D({ plan, media = {}, info, onAgendar }: {
  plan: FloorPlan; media?: Tour3DMedia; info?: Tour3DInfo; onAgendar?: () => void;
}) {
  const t = useT();
  const [level, setLevel] = useState(0);
  const [view, setView] = useState<ViewId>("exterior");
  const [state, setState] = useState<"idle" | "ready" | "failed">("idle");
  const [hint, setHint] = useState(true);
  const [full, setFull] = useState(false);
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
  const quieto = useMemo(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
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
  const firmaMedia = scene3d.spots.map((s) => (hasMedia(s.key) ? "1" : "0")).join("");
  useEffect(() => { engineRef.current?.relayout(); }, [firmaMedia, state]);

  // Pantalla completa: la nativa donde existe (computador, Android); en iPhone, que no la ofrece
  // para elementos, el contenedor pasa a ocupar toda la ventana.
  const volverA = useRef<HTMLElement | null>(null);
  // Solo se sale de la pantalla completa nativa si es la de ESTE visor (no la de otro elemento).
  const soltarNativa = (el: Element | null) => {
    if (el && document.fullscreenElement === el) void document.exitFullscreen().catch(() => {});
  };
  const salirFull = () => { soltarNativa(wrapRef.current); setFull(false); };
  const entrarFull = () => {
    volverA.current = document.activeElement as HTMLElement | null;
    setFull(true);
    const el = wrapRef.current;
    if (el?.requestFullscreen) void el.requestFullscreen().catch(() => {});
  };
  useEffect(() => {
    if (!full) return;
    const wrap = wrapRef.current;
    let nativa = false;
    const onFs = () => {
      if (document.fullscreenElement === wrap) nativa = true;
      else if (nativa) setFull(false);          // salió con Esc o con el gesto del sistema
    };
    // El foco no sale del visor mientras ocupa toda la pantalla (lo de atrás no se ve).
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !wrap) return;
      const f = [...wrap.querySelectorAll<HTMLElement>("button, a[href]")].filter((x) => !x.inert && x.offsetParent !== null && x.style.pointerEvents !== "none");
      if (!f.length) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (i === -1 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) {
        e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus();
      }
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("keydown", onTab, true);
    wrap?.querySelector<HTMLElement>("[data-testid=vista-3d-full]")?.focus();
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("keydown", onTab, true);
      soltarNativa(wrap);
      volverA.current?.focus?.();
    };
  }, [full]);
  // Sin WebGL el visor desaparece: que no deje la página bloqueada en pantalla completa.
  useEffect(() => { if (state === "failed") setFull(false); }, [state]);

  useEffect(() => {
    if (!card && !full) return;
    // En captura y sin dejarlo seguir: Escape cierra primero la tarjeta del espacio y luego la
    // pantalla completa, no la ficha entera (la ficha escucha Escape en document).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); e.preventDefault();
      if (card) setView("plan"); else salirFull();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [card, full]);

  if (state === "failed") {
    // sin WebGL queda el plano 2D (va justo encima) y, debajo, lo que el realtor subió de cada espacio
    const conMedio = planSpots(plan).filter((s) => hasMedia(s.key));
    const pisos = plan.levels.length > 1;
    if (!conMedio.length) return null;
    return (
      <ul data-testid="vista-3d-lista" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {conMedio.map((s) => (
          <li key={s.key} className="overflow-hidden rounded-lg border border-border bg-white">
            {media[s.key]?.video
              ? <video aria-label={pisos ? `${s.name} · ${s.level}` : s.name} src={media[s.key]!.video} poster={media[s.key]!.poster ?? media[s.key]!.foto} muted playsInline controls className="aspect-[4/3] w-full object-cover" />
              : <img src={media[s.key]!.foto} alt={pisos ? `${s.name} · ${s.level}` : s.name} loading="lazy" className="aspect-[4/3] w-full object-cover" />}
            <p className="px-2 py-1.5 text-xs font-medium text-[#3A3D3A]">{s.name}{pisos ? ` · ${s.level}` : ""}</p>
          </li>
        ))}
      </ul>
    );
  }

  const pick = (v: ViewId) => { touched.current = true; setHint(false); setView(v); };
  const withMedia = scene3d.spots.filter((s) => hasMedia(s.key));
  const step = (d: number) => {
    if (!withMedia.length || !current) return;
    const i = withMedia.findIndex((s) => s.key === current.key);
    pick(withMedia[(i + d + withMedia.length) % withMedia.length].key);
  };
  const agendar = onAgendar ? () => { salirFull(); onAgendar(); } : null;
  const chip = (id: ViewId, label: string) => (
    <button key={id} type="button" aria-pressed={view === id} onClick={() => pick(id)}
            className={`flex-none rounded-full border transition-colors ${full ? "h-11 px-4 text-sm" : "h-9 px-3.5 text-[13px]"} ${view === id ? "border-white bg-white font-semibold text-[#0B0D12]" : "border-white/15 bg-[#111827]/70 font-medium text-[#E5E7EB] backdrop-blur"}`}>
      {label}
    </button>
  );
  const pill = "rounded-full border border-white/15 bg-[#111827]/55 px-3 py-1.5 text-[#E5E7EB] backdrop-blur";
  const round = "grid flex-none place-items-center rounded-full border border-white/15 bg-[#111827]/60 text-white backdrop-blur";

  return (
    <section className="space-y-2.5" aria-label={t("Vista 3D de la propiedad", "3D view of the property")}>
      <div className="flex items-end justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-[#1F1F1F]">{t("Vista 3D", "3D view")}</h3>
          <p className="text-xs text-[#6B6B6B]">{t("Gira la maqueta y toca un espacio para entrar.", "Rotate the model and tap a space to step in.")}</p>
        </div>
        {plan.levels.length > 1 && !full && (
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
      <div ref={wrapRef} data-testid="vista-3d" data-full={full ? "1" : "0"} style={{ background: FONDO }}
           className={full
             ? "fixed inset-0 z-[2147483000] h-[100dvh] w-screen overflow-hidden text-white"
             : "relative aspect-[4/5] w-full overflow-hidden rounded-xl text-white sm:aspect-[16/10]"}>
        <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full cursor-grab touch-none active:cursor-grabbing"
                aria-label={t("Maqueta 3D de la propiedad", "3D model of the property")} />
        {state !== "ready" && (
          <div className="absolute inset-0 grid place-items-center text-sm text-[#A3A8B3]">{t("Cargando la vista 3D…", "Loading the 3D view…")}</div>
        )}

        {/* Encabezado: marca, visita y pantalla completa */}
        <header className={`pointer-events-none absolute inset-x-0 top-0 z-[5] flex items-center justify-between gap-2 ${full ? "px-[18px] pb-3 pt-[max(14px,env(safe-area-inset-top))]" : "p-3"}`}>
          <img src="/brand/medellin-social-logo-white.png" alt="Medellín Social" className={full ? "h-5 sm:h-[26px]" : "h-4 sm:h-5"} />
          <div className="pointer-events-auto flex items-center gap-2">
            {plan.levels.length > 1 && full && plan.levels.map((lv, i) => (
              <button key={i} type="button" aria-pressed={i === level} onClick={() => setLevel(i)} title={lv.n}
                      className={`h-10 rounded-full border px-3 text-[13px] font-semibold max-sm:h-9 max-sm:px-2.5 max-sm:text-xs ${i === level ? "border-white bg-white text-[#0B0D12]" : "border-white/15 bg-[#111827]/60 text-white backdrop-blur"}`}>
                <span className="sm:hidden">{i + 1}</span><span className="max-sm:hidden">{lv.n}</span>
              </button>
            ))}
            {agendar && (
              <button type="button" onClick={agendar}
                      className={`rounded-full bg-[#0B7A45] font-semibold text-white transition hover:brightness-110 ${full ? "h-10 px-[18px] text-sm max-sm:px-3 max-sm:text-[13px]" : "h-8 px-3 text-xs"}`}>
                {t("Agendar visita", "Schedule a visit")}
              </button>
            )}
            <button type="button" onClick={full ? salirFull : entrarFull} data-testid="vista-3d-full"
                    aria-label={full ? t("Salir de pantalla completa", "Exit full screen") : t("Ver en pantalla completa", "View full screen")}
                    title={full ? t("Salir de pantalla completa", "Exit full screen") : t("Ver en pantalla completa", "View full screen")}
                    className={`${round} ${full ? "h-10 w-10 text-xl" : "h-8 w-8 text-sm"}`}>
              <span aria-hidden>{full ? "×" : "⤢"}</span>
            </button>
          </div>
        </header>

        {state === "ready" && hint && (
          <p className={`pointer-events-none absolute inset-x-0 text-center text-[#A3A8B3] ${full ? "top-[72px] text-[13px]" : "top-12 text-xs"}`}>
            {t("Arrastra para girar · toca un espacio para entrar", "Drag to rotate · tap a space to step in")}
          </p>
        )}

        {/* Puntos de cada espacio */}
        <div className="pointer-events-none absolute inset-0 z-[3]">
          {scene3d.spots.map((s) => (
            <button key={s.key} type="button" onClick={() => pick(s.key)} aria-label={s.name} data-pri={hasMedia(s.key) ? 1 : 0}
                    ref={(el) => { if (el) spotEls.current.set(s.key, el); else spotEls.current.delete(s.key); }}
                    style={{ opacity: 0, pointerEvents: "none" }}
                    className="absolute left-0 top-0 flex flex-col items-center gap-1 p-1.5 text-white transition-opacity duration-300 sm:flex-row sm:gap-2">
              <i className={`relative block rounded-full ${hasMedia(s.key) ? "h-[18px] w-[18px] bg-white shadow-[0_0_0_5px_rgba(255,255,255,.22),0_4px_14px_rgba(0,0,0,.5)]" : "h-2.5 w-2.5 bg-white/70"}`}>
                <i className={`absolute -inset-[5px] rounded-full border-[1.5px] border-white/70 motion-safe:animate-ping ${hasMedia(s.key) ? "" : "hidden"}`} />
              </i>
              <span className={`whitespace-nowrap rounded-full border border-white/15 backdrop-blur ${full ? "px-[11px] py-1.5 text-[13px] max-sm:px-2 max-sm:py-[3px] max-sm:text-[11px]" : "px-2.5 py-1 text-[11px] sm:text-xs"} ${hasMedia(s.key) ? "bg-[#0B0D12]/80 font-semibold" : "bg-[#0B0D12]/50 font-medium text-[#D1D5DB]"}`}>{s.name}</span>
            </button>
          ))}
          {scene3d.marks.map((m) => (
            <span key={m.key} aria-hidden="true" data-testid={m.kind === "entry" ? "vista-3d-entrada" : undefined}
                  ref={(el) => { if (el) spotEls.current.set(`@${m.key}`, el); else spotEls.current.delete(`@${m.key}`); }}
                  style={{ opacity: 0 }}
                  className={`absolute left-0 top-0 whitespace-nowrap transition-opacity duration-300 ${m.kind === "entry"
                    ? `flex items-center gap-1 rounded-full bg-[#0B7A45] font-semibold text-white shadow-[0_4px_14px_rgba(0,0,0,.45)] ${full ? "px-3 py-1.5 text-[13px] max-sm:px-2 max-sm:py-1 max-sm:text-[11px]" : "px-2.5 py-1 text-[11px] sm:text-xs"}`
                    : `rounded bg-[#0B0D12]/45 px-1.5 py-0.5 font-semibold uppercase tracking-[.12em] text-white/85 ${full ? "text-[11px]" : "text-[10px]"}`}`}>
              {m.kind === "entry" ? <><svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 21V4h12v17M3 21h18M14.5 12.5h.01" /></svg>{t("Entrada", "Entrance")}</> : /^(pasillo|circulaci[oó]n|hall)$/i.test(m.name.trim()) ? t("Pasillo", "Hallway") : m.name}
            </span>
          ))}
        </div>

        {/* Ficha del inmueble, abajo a la izquierda */}
        {info && state === "ready" && (
          <div className={`pointer-events-none absolute z-[4] transition-opacity duration-300 ${full ? "bottom-[calc(92px+env(safe-area-inset-bottom))] left-[18px] max-w-[min(430px,82vw)] max-sm:bottom-[calc(84px+env(safe-area-inset-bottom))]" : "bottom-14 left-3 max-w-[46%] max-sm:hidden"} ${card ? "opacity-0 sm:opacity-100" : ""} ${card && !full ? "sm:max-w-[52%]" : ""}`}>
            {info.zona && <p className={`mb-1.5 font-semibold uppercase tracking-[.14em] text-[#FCD116] ${full ? "text-xs" : "text-[10px]"}`}>{info.zona}</p>}
            <p style={DISPLAY} className={`font-semibold leading-[1.04] tracking-[-.01em] [text-wrap:balance] ${full ? "mb-3 text-[clamp(30px,5.2vw,46px)]" : "mb-2 text-xl sm:text-2xl"}`}>{info.titulo}</p>
            <ul className={`flex flex-wrap gap-2 ${full ? "text-sm" : "text-[11px] sm:text-xs"}`}>
              {info.hab != null && info.hab > 0 && <li className={pill}><b className="font-semibold text-white">{info.hab}</b> {t("hab.", "beds")}</li>}
              {info.banos != null && info.banos > 0 && <li className={pill}><b className="font-semibold text-white">{info.banos}</b> {t("baños", "baths")}</li>}
              {info.area != null && info.area > 0 && <li className={pill}><b className="font-semibold text-white">{Math.round(info.area)}</b> m²</li>}
              {info.precio && <li className="rounded-full border border-white bg-white px-3 py-1.5 font-semibold text-[#0B0D12]">{info.precio}</li>}
            </ul>
          </div>
        )}
        {full && <p className="pointer-events-none absolute bottom-[calc(74px+env(safe-area-inset-bottom))] right-[18px] z-[3] text-[11px] text-[#8A8F9A] max-sm:hidden">{t("Modelo y plano ilustrativos", "Illustrative model and floor plan")}</p>}

        {state === "ready" && (
          <nav aria-label={t("Vistas", "Views")} className={`absolute inset-x-0 z-[6] flex gap-2 overflow-x-auto [scrollbar-width:none] sm:justify-center ${full ? "bottom-[max(16px,env(safe-area-inset-bottom))] px-[18px] py-1.5" : "bottom-3 px-3"} ${card ? "max-sm:hidden" : ""}`}>
            {chip("exterior", t("Exterior", "Exterior"))}
            {chip("plan", t("Planta", "Floor plan"))}
            {withMedia.map((s) => chip(s.key, s.name))}
          </nav>
        )}

        {card && current && (
          <aside className={`absolute z-[8] flex flex-col overflow-hidden rounded-[22px] border border-white/15 bg-[#0F131C]/95 text-white shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur-xl ${full
            ? "inset-x-2.5 bottom-[max(10px,env(safe-area-inset-bottom))] sm:inset-x-auto sm:bottom-[84px] sm:right-[18px] sm:top-[84px] sm:w-[min(380px,32vw)]"
            : "inset-x-2 bottom-2 sm:inset-x-auto sm:bottom-14 sm:right-3 sm:top-14 sm:w-[34%] sm:min-w-[230px]"}`}>
            <button type="button" onClick={() => pick("plan")} aria-label={t("Cerrar", "Close")}
                    className="absolute right-2.5 top-2.5 z-10 grid h-11 w-11 place-items-center rounded-full bg-[#0B0D12]/70 text-2xl leading-none">×</button>
            <div className={`relative min-h-0 flex-none bg-black sm:h-auto sm:flex-1 ${full ? "max-sm:h-[31vh]" : "max-sm:h-44"}`}>
              {card.video
                ? <video key={card.video} src={card.video} poster={card.poster ?? card.foto} muted playsInline loop={!quieto} autoPlay={!quieto} controls={quieto} className="h-full w-full object-cover" />
                : <img src={card.foto} alt={current.name} className="h-full w-full object-cover" />}
            </div>
            <div className={full ? "flex flex-col gap-2 px-5 pb-5 pt-[18px]" : "flex flex-col gap-1.5 px-3.5 py-3"}>
              {info?.zona && <p className={`font-semibold uppercase tracking-[.14em] text-[#FCD116] ${full ? "text-xs" : "text-[10px]"}`}>{info.zona}</p>}
              <h4 style={DISPLAY} className={`truncate font-semibold leading-[1.1] ${full ? "text-[26px] max-sm:text-[23px]" : "text-lg"}`}>{current.name}</h4>
              <div className="mt-1 flex items-center gap-2">
                {withMedia.length > 1 && (
                  <>
                    <button type="button" onClick={() => step(-1)} aria-label={t("Espacio anterior", "Previous space")} className={`grid place-items-center rounded-full border border-white/15 hover:bg-white/10 ${full ? "h-11 w-11 text-lg" : "h-9 w-9"}`}>←</button>
                    <button type="button" onClick={() => step(1)} aria-label={t("Espacio siguiente", "Next space")} className={`grid place-items-center rounded-full border border-white/15 hover:bg-white/10 ${full ? "h-11 w-11 text-lg" : "h-9 w-9"}`}>→</button>
                  </>
                )}
                {agendar && (
                  <button type="button" onClick={agendar} className={`ml-auto rounded-full bg-[#0B7A45] font-semibold text-white hover:brightness-110 ${full ? "h-10 px-[18px] text-sm" : "h-9 px-3 text-xs"}`}>
                    {t("Agendar visita", "Schedule a visit")}
                  </button>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>
      <p className="text-xs text-[#6B6B6B]">{t("Maqueta ilustrativa a partir del plano · medidas y mobiliario aproximados.", "Illustrative model built from the floor plan · approximate sizes and furniture.")}</p>
    </section>
  );
}
