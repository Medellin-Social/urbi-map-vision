// E2E del programa de Embajadores por UI (DEV): un embajador, un realtor referido por su
// código y un realtor NO referido. Verifica en el panel del embajador que cada pago cuenta
// una vez, que el referido no da doble crédito y que las ventas del barrio no se pierden.
//
// Lo que se hace por la UI real: registro, login, aplicar a /embajador, link ?ref=, registro
// de agente, elegir zona y pulsar "comprar" en /planes/featured-realtor, panel del embajador.
// Lo que NO tiene UI que un script pueda completar (se simula, solo en cuentas de prueba):
//   · verificar el correo y aprobar al agente → SQL en DEV (`--sql <script>`)
//   · el pago en GHL/Stripe → el mismo webhook "payment approved" que manda GHL (pago_ref único)
//
// Uso (desde la raíz del repo):
//   GHL_SECRET=... node scripts/qa/e2e_embajador.mjs --sql <dev_sql.sh> --barrio 21 [--shots <dir>]
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs";

function arg(n, d) { const i = process.argv.indexOf(`--${n}`); return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : d; }
const BASE = arg("base", "https://web-medellin-social-dev.up.railway.app").replace(/\/$/, "");
const API = arg("api", "https://social-api-medellin-social-dev.up.railway.app/api/v1").replace(/\/$/, "");
const SQL = arg("sql");
const BARRIO = arg("barrio", "21");
const SHOTS = arg("shots");
// --programa afiliado: mismo recorrido con /afiliado (sin barrio: se saltan los pasos 2a y 6).
const PROG = arg("programa", "embajador");
const ES_EMB = PROG === "embajador";
const PANEL_LABELS = ES_EMB
  ? { referidos: "Referidos directos", pagando: "Ya pagando", pagos: "Pagos de tus referidos", barrio: "Ventas en tu barrio" }
  : { referidos: "Referidos", pagando: "Ya pagando", pagos: "Pagos de tus referidos" };
/** Lo esperado en el panel; el afiliado no tiene "ventas en tu barrio". */
const esperado = (referidos, pagando, pagos, barrio) =>
  ES_EMB ? { referidos, pagando, pagos, barrio } : { referidos, pagando, pagos };
const SECRET = process.env.GHL_SECRET;
const STAMP = arg("stamp", `${Date.now().toString(36)}`);
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36";
const PASS = "EmbQa-2026!";
const mail = (who) => `qa.emb.${STAMP}.${who}@example.com`;
const CODIGO = `qa-${STAMP}`;
if (!SQL || !SECRET) { console.error("falta --sql o GHL_SECRET"); process.exit(2); }

const results = [];
function check(step, ok, note) { results.push({ step, ok, note }); console.log(`${ok ? "✅" : "❌"} ${step} — ${note}`); }
const sql = (q) => execFileSync("bash", [SQL, q], { encoding: "utf8" }).trim();

const browser = await chromium.launch();
async function newPage() {
  const ctx = await browser.newContext({ locale: "es-CO", userAgent: UA, viewport: { width: 420, height: 900 } }); // móvil
  await ctx.addInitScript(() => { try { localStorage.setItem("medellin-social.lang", "es"); } catch {} });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  return page;
}
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/emb_${n}.png`, fullPage: true }).catch(() => {}); };
const resp = (page, p, method = "POST") =>
  page.waitForResponse((r) => r.url().includes(p) && r.request().method() === method, { timeout: 20000 }).catch(() => null);

async function dismiss(page) {
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("Escape").catch(() => {});
    const c = page.getByRole("button", { name: /Cerrar|Close|Explorar la comunidad|Ahora no|Saltar/i }).first();
    if (await c.count()) await c.click({ force: true }).catch(() => {});
    await page.waitForTimeout(250);
  }
}

async function registrar(page, who, nombre) {
  await page.goto(`${BASE}/register`, { waitUntil: "networkidle" });
  await page.getByPlaceholder("Nombre completo").fill(nombre);
  await page.getByPlaceholder("tu@correo.com").fill(mail(who));
  const tel = page.getByPlaceholder(/300 123/); if (await tel.count()) await tel.first().fill("3004445566");
  await page.getByPlaceholder(/Mínimo 8/).fill(PASS);
  const rep = page.getByPlaceholder(/Repite tu contraseña/); if (await rep.count()) await rep.fill(PASS);
  for (const cb of await page.locator('input[type="checkbox"]').all()) await cb.check().catch(() => {});
  const [r] = await Promise.all([resp(page, "/auth/register"), page.getByRole("button", { name: /Crear cuenta/ }).click()]);
  return r?.status();
}

async function login(page, who) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.locator('input[type="email"]').last().fill(mail(who));
  const pw = page.locator('input[type="password"]').first(); await pw.fill(PASS);
  const [r] = await Promise.all([resp(page, "/auth/login"), pw.press("Enter")]);
  await page.waitForTimeout(1500);
  return r?.status();
}

/** Panel del embajador: lee los números de las tarjetas (UI) y el JSON que las alimenta. */
async function panel(page, tag) {
  const [r] = await Promise.all([
    resp(page, ES_EMB ? "/embajadores/panel" : "/afiliados/panel", "GET"),
    page.goto(`${BASE}/${PROG}/panel`, { waitUntil: "networkidle" }),
  ]);
  const json = r && r.ok() ? await r.json() : null;
  await page.waitForTimeout(800);
  const card = async (label) => {
    const el = page.getByText(label, { exact: true }).first();
    if (!(await el.count())) return null;
    const n = await el.locator("xpath=preceding-sibling::div[1]").innerText().catch(() => null);
    return n == null ? null : Number(n);
  };
  const ui = {};
  for (const [k, label] of Object.entries(PANEL_LABELS)) ui[k] = await card(label);
  await shot(page, `panel_${tag}`);
  return { ui, json };
}

async function agente(page, who, nombre) {
  // Stand-in del clic en el link del correo de verificación (cuenta de prueba).
  sql(`UPDATE usuarios SET email_verificado = TRUE WHERE email = '${mail(who)}'`);
  await page.goto(`${BASE}/agentes/registro`, { waitUntil: "networkidle" });
  await page.waitForTimeout(900); await dismiss(page);
  const n = page.locator('input[autocomplete="name"]').first(); if (await n.count()) await n.fill(nombre);
  const t = page.locator('input[type="tel"]').first(); if (await t.count()) await t.fill("3004445566");
  const next = page.locator('[data-testid="registro-siguiente"]');
  let st = null;
  for (let i = 0; i < 3; i++) {
    if (i === 2) { const [r] = await Promise.all([resp(page, "/agente/registro"), next.click({ force: true }).catch(() => {})]); st = r?.status(); }
    else await next.click({ force: true }).catch(() => {});
    await page.waitForTimeout(900);
  }
  await shot(page, `agente_${who}`);
  // Stand-in de la aprobación del admin en /consola (cuenta de prueba).
  sql(`UPDATE agent SET estado = 'activo' WHERE usuario_id = (SELECT id FROM usuarios WHERE email = '${mail(who)}')`);
  return st;
}

/** /planes/featured-realtor: elige el barrio y pulsa comprar. No paga: corta antes de ir a GHL.
 *  En un navegador limpio donde el realtor inicia sesión (en el contexto que ya pasó por todo el
 *  recorrido, la lista de zonas del harness se queda cargando; a mano/por sondas carga bien). */
async function iniciarCompra(_prev, who) {
  const page = await newPage();
  await login(page, who);
  await page.route(/leadconnectorhq|msgsndr|gohighlevel|stripe\.com|link\.medellin/i, (r) => r.abort());
  // Como una persona: buscar el barrio por nombre, tocarlo y pulsar "Pagar y activar".
  const zonas = await (await fetch(`${API}/realtor-preferido/zonas`, { headers: { "User-Agent": UA, Origin: BASE } })).json();
  const nombre = zonas.barrios.find((z) => z.zona_codigo === String(BARRIO))?.nombre;
  const errs = [];
  page.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errs.push(`console: ${m.text().slice(0, 140)}`); });
  page.on("requestfailed", (r) => { if (r.url().includes("realtor-preferido")) errs.push(`reqfailed: ${r.url()} ${r.failure()?.errorText}`); });
  const [rz] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/realtor-preferido/zonas"), { timeout: 30000 }).catch(() => null),
    page.goto(`${BASE}/planes/featured-realtor`, { waitUntil: "networkidle" }),
  ]);
  console.log(`   zonas → ${rz?.status() ?? "sin respuesta"} ${errs.join(" | ")}`);
  // la lista está lista cuando la pestaña "Barrio" muestra su conteo (p. ej. "Barrio672")
  await page.locator(".zp-seg button", { hasText: /Barrio\s*\d+/ }).first().waitFor({ timeout: 30000 }).catch(() => {});
  const buscar = page.getByLabel(/Buscar zona/).first();
  await buscar.scrollIntoViewIfNeeded().catch(() => {});
  await buscar.fill(nombre);
  await page.waitForTimeout(500);
  const fila = page.locator("button.zp-row", { hasText: nombre }).first();
  await fila.waitFor({ state: "visible", timeout: 30000 }).catch(() => {}); // la lista carga después (skeleton)
  if (!(await fila.count())) {
    await shot(page, `compra_${who}_sinfila`);
    console.log("   errores de la página:", JSON.stringify(errs));
    const btns = await page.locator("button").evaluateAll((els) => els.map((e) => `${e.className}|${e.innerText.trim().slice(0, 30)}`));
    console.log("   botones:", JSON.stringify(btns.slice(0, 25)), "input:", await buscar.inputValue().catch(() => "?"));
    const ls = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, (localStorage.getItem(k) || "").slice(0, 120)])));
    console.log("   localStorage:", JSON.stringify(ls));
    console.log("   cookies:", JSON.stringify((await page.context().cookies()).map((c) => `${c.name}=${c.value.slice(0, 20)}`)));
    throw new Error(`no aparece la fila "${nombre}" tras buscar; filas: ${await page.locator("button.zp-row").count()}`);
  }
  await fila.click();
  const btn = page.getByRole("button", { name: /Pagar y activar/ }).first();
  await btn.scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, `compra_${who}`);
  const [r] = await Promise.all([resp(page, "/realtor-preferido/checkout"), btn.click({ force: true }).catch(() => {})]);
  const body = r ? await r.json().catch(() => null) : null;
  return { status: r?.status(), modo: body?.modo, precio: body?.precio_mensual };
}

/** El webhook que GHL manda cuando el pago del slot se aprueba. */
async function pagoGHL(who, pagoRef) {
  const r = await fetch(`${API}/webhook/ghl`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Webhook-Secret": SECRET, "User-Agent": UA, Origin: BASE },
    body: JSON.stringify({ object_type: "realtor_slot", agent_email: mail(who), zona_nivel: "barrio",
                           zona_codigo: String(BARRIO), meses: 1, pago_ref: pagoRef }),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

const eq = (got, want) => JSON.stringify(got) === JSON.stringify(want);

try {
  console.log(`programa=${PROG} stamp=${STAMP} barrio=${BARRIO} código=${CODIGO}\n`);

  // ── 1. A: cuenta → aplica a /embajador o /afiliado ───────────────────────────
  const A = await newPage();
  check("1a. A crea cuenta", (await registrar(A, "a", "Ana Referidora QA")) === 201, "POST /auth/register");
  check("1b. A inicia sesión", (await login(A, "a")) === 200, "POST /auth/login");
  await A.goto(`${BASE}/${PROG}#aplicar`, { waitUntil: "networkidle" }); await dismiss(A);
  await A.getByPlaceholder("Tu nombre").fill("Ana");
  await A.getByPlaceholder("Tu apellido").fill("Referidora QA");
  await A.locator('form input[type="email"]').last().fill(mail("a"));
  await A.getByPlaceholder("+57 310…").fill("3001112233");
  if (ES_EMB) {
    await A.locator("form select").first().selectOption(String(BARRIO));
    await A.getByPlaceholder("ej: laura-poblado").fill(CODIGO);
    await A.locator("form textarea").last().fill("QA automatizado del flujo de embajadores.");
  } else {
    await A.locator("form select").first().selectOption({ index: 1 });  // canal
    await A.getByPlaceholder("ej: vera-zuluaga").fill(CODIGO);
  }
  for (const cb of await A.locator('form input[type="checkbox"]').all()) await cb.check().catch(() => {});
  await shot(A, "1_form");
  const aplPath = ES_EMB ? "/embajadores/aplicar" : "/afiliados/aplicar";
  const [rApl] = await Promise.all([resp(A, aplPath), A.locator('form button[type="submit"]').click()]);
  const apl = rApl ? await rApl.json().catch(() => null) : null;
  await A.waitForTimeout(800); await shot(A, "1_ok");
  check("1c. A aplica y queda activo", rApl?.status() === 200 && apl?.codigo === CODIGO,
        `→ ${rApl?.status()} código=${apl?.codigo} · "${apl?.mensaje ?? ""}"`);
  let p = await panel(A, "0_inicio");
  check("1d. panel de A vacío", eq(p.ui, esperado(0, 0, 0, 0)), JSON.stringify(p.ui));

  // ── 2. Otro aspirante: barrio ocupado (solo embajador) + código repetido ─────
  if (ES_EMB) {
    const X = await newPage();
    await X.goto(`${BASE}/embajador#aplicar`, { waitUntil: "networkidle" });
    await X.waitForTimeout(1500);
    const disabled = await X.locator(`form select option[value="${BARRIO}"]`).getAttribute("disabled");
    check("2a. el barrio de A sale ocupado", disabled !== null,
          `option disabled=${disabled !== null} · "${await X.locator(`form select option[value="${BARRIO}"]`).innerText()}"`);
  }
  const rDup = await fetch(`${API}${aplPath}`, {
    method: "POST", headers: { "Content-Type": "application/json", "User-Agent": UA, Origin: BASE },
    // Embajador: otro barrio libre (≠ el de A) para que lo que choque sea el código, no el barrio.
    body: JSON.stringify({ habeas_data: true, acepta_terminos: true, nombre: "Dup QA", email: mail("x"), codigo: CODIGO, motivacion: "qa",
                           canal: "instagram", ...(ES_EMB ? { barrio_id: Number(BARRIO) === 45 ? 82 : 45 } : {}) }),
  });
  check("2b. código repetido se rechaza", rDup.status === 409, `→ ${rDup.status} ${(await rDup.json().catch(() => ({}))).detail ?? ""}`);

  // ── 3. Realtor B llega por el link de A ──────────────────────────────────────
  const B = await newPage();
  await B.goto(`${BASE}/?ref=${CODIGO}`, { waitUntil: "networkidle" });
  const cookie = (await B.context().cookies()).find((c) => c.name === "ms_ref");
  check("3a. ?ref= guarda la cookie", cookie?.value === CODIGO, `ms_ref=${cookie?.value}`);
  check("3b. B crea cuenta", (await registrar(B, "b", "Beto Referido QA")) === 201, "POST /auth/register");
  const [rAt] = await Promise.all([resp(B, "/afiliados/atribuir"), login(B, "b")]);
  const at = rAt ? await rAt.json().catch(() => null) : null;
  check("3c. B queda atribuido a A al iniciar sesión", at?.attributed === true, JSON.stringify(at));
  p = await panel(A, "1_referido");
  check("3d. panel A: 1 referido, 0 pagando", eq(p.ui, esperado(1, 0, 0, 0)), JSON.stringify(p.ui));

  // ── 4. B se vuelve realtor y compra un lugar en el barrio de A ───────────────
  const stB = await agente(B, "b", "Beto Referido QA");
  check("4a. B se registra como agente (UI)", stB === 201 || stB === 200, `POST /agente/registro → ${stB}`);
  const cB = await iniciarCompra(B, "b");
  check("4b. B pulsa comprar → link de pago GHL", cB.status === 200 && cB.modo === "ghl_stripe",
        `checkout → ${cB.status} modo=${cB.modo} precio=${cB.precio}`);
  let w = await pagoGHL("b", `qa-${STAMP}-b1`);
  check("4c. pago 1 de B aprobado (webhook GHL)", w.status === 200, `${w.status} ${JSON.stringify(w.body)}`);
  p = await panel(A, "2_b_pago1");
  check(ES_EMB ? "4d. panel A: B pagando, SIN venta de barrio (bug 1)" : "4d. panel A: B pagando",
        eq(p.ui, esperado(1, 1, 1, 0)), JSON.stringify(p.ui));

  // ── 5. Reintento del mismo pago + renovación ─────────────────────────────────
  w = await pagoGHL("b", `qa-${STAMP}-b1`);
  // El webhook responde {"ok":true} también al reenvío; que no duplique lo prueba el conteo de 5c.
  check("5a. GHL reenvía el mismo pago", w.status === 200, JSON.stringify(w.body));
  w = await pagoGHL("b", `qa-${STAMP}-b2`);
  check("5b. renovación de B aprobada", w.status === 200, `${w.status} ${JSON.stringify(w.body)}`);
  p = await panel(A, "3_b_renov");
  check("5c. panel A: 2 pagos de B (bug 2, recurrente)", eq(p.ui, esperado(1, 1, 2, 0)), JSON.stringify(p.ui));

  if (!ES_EMB) {
    console.log("\nDB afiliado_referido de A:");
    console.log(sql(`SELECT r.estado, r.es_atribucion, r.producto_tipo, r.pago_ref, u.email AS referido
      FROM afiliado_referido r JOIN afiliados a ON a.id = r.afiliado_id
      LEFT JOIN usuarios u ON u.id = r.referido_usuario_id WHERE a.codigo_referido = '${CODIGO}' ORDER BY r.id`));
    throw { fin: true };  // el afiliado no tiene ventas de barrio: los pasos 6–7 son solo de embajador
  }

  // ── 6. Realtor C, sin código, compra en el barrio de A dos veces ─────────────
  const C = await newPage();
  check("6a. C crea cuenta (sin código)", (await registrar(C, "c", "Caro Sin Codigo QA")) === 201, "POST /auth/register");
  check("6b. C inicia sesión", (await login(C, "c")) === 200, "POST /auth/login");
  const stC = await agente(C, "c", "Caro Sin Codigo QA");
  check("6c. C se registra como agente (UI)", stC === 201 || stC === 200, `POST /agente/registro → ${stC}`);
  const cC = await iniciarCompra(C, "c");
  check("6d. C pulsa comprar → link de pago GHL", cC.status === 200 && cC.modo === "ghl_stripe", `modo=${cC.modo}`);
  w = await pagoGHL("c", `qa-${STAMP}-c1`); check("6e. pago 1 de C", w.status === 200, JSON.stringify(w.body));
  w = await pagoGHL("c", `qa-${STAMP}-c2`); check("6f. pago 2 de C", w.status === 200, JSON.stringify(w.body));
  w = await pagoGHL("c", `qa-${STAMP}-c2`); check("6g. GHL reenvía el pago 2 de C", w.status === 200, JSON.stringify(w.body));
  p = await panel(A, "4_final");
  check("6h. panel A: 2 ventas en el barrio (bug 2, override)", eq(p.ui, esperado(1, 1, 2, 2)), JSON.stringify(p.ui));

  // ── 7. Lo que quedó en la DB (fuente de verdad del pago al embajador) ────────
  console.log("\nDB embajador_comision de A:");
  console.log(sql(`SELECT c.origen, c.estado, c.es_atribucion, c.producto_tipo, c.pago_ref, u.email AS referido
    FROM embajador_comision c JOIN embajadores e ON e.id = c.embajador_id
    LEFT JOIN usuarios u ON u.id = c.referido_usuario_id WHERE e.codigo = '${CODIGO}' ORDER BY c.id`));
} catch (e) {
  if (!e?.fin) check("ERROR", false, e.stack || String(e));
} finally {
  await browser.close();
  const ok = results.filter((r) => r.ok).length;
  console.log(`\n═══ ${ok}/${results.length} OK · stamp=${STAMP} ═══`);
  fs.mkdirSync("scripts/qa/report", { recursive: true });
  fs.writeFileSync(`scripts/qa/report/embajador-${STAMP}.json`, JSON.stringify({ base: BASE, barrio: BARRIO, codigo: CODIGO, results }, null, 2));
  process.exit(ok === results.length ? 0 : 1);
}
