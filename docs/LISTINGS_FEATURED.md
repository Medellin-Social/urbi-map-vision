# Listings Featured (Inmueble Destacado)

Producto: **destacar un inmueble** en el mapa y la lista, con alcance **barrio**
o **comuna**. Decidido con Ken Monro (3-dic-2026, WhatsApp). Reemplaza la vieja
idea de "Propiedad Destacada del dueño por $1.000 USD" (descartada).

> Mantener este doc como la fuente de verdad del producto. Si cambia una regla,
> se actualiza acá — no solo en el código.

---

## 1. Qué es (reglas de negocio, cerradas)

- **Producto comprable y standalone.** No viene gratis por "poseer"/patrocinar la
  zona. Se compra como cualquier producto; el agente preferente recibe **1 gratis**.
- **Alcance (tag).** Cada featured se etiqueta con su nivel: *"featured de barrio
  {X}"* o *"featured de comuna {Y}"*. El alcance = la ubicación del propio
  inmueble (su barrio, o la comuna de ese barrio). No se elige una zona ajena.
- **Trato uniforme.** Gratis o pago, el mecanismo y el render son idénticos.
- **Crédito gratis del preferente.** El agente **preferente** (slot activo de
  Realtor Preferido) recibe **1 featured gratis de VENTA + 1 de ARRIENDO por zona
  donde sea preferente** (dic-2026), tanto a nivel **barrio como comuna**. Son
  **2 vigentes (1 por operación) mientras sea preferente**: si pierde el slot, sus
  featured gratis se bajan (cron). No es de un solo uso.
- **El gratis se puede mover (re-apuntar).** Si vende/pausa el inmueble
  destacado, re-apunta su crédito a otro inmueble suyo **de la misma operación** y
  zona. No es error reusar el crédito; mueve el destacado. Venta y arriendo no se
  pisan entre sí.
- **Pago = término.** El featured comprado vive hasta `fecha_fin`
  (independiente del estatus de preferente). El gratis no vence por fecha; vence
  cuando deja de ser preferente.
- **Solo inmuebles con agente.** `listing.agent_id` debe existir. Inmuebles de
  dueño directo (sin agente) no se destacan — el producto del dueño está muerto.

## 2. Tope por zona (cap) — free vs paid, SEPARADOS

El cap total por zona debe ser **mayor que la cantidad de agentes** (para que
todos los gratis quepan) pero **no tanto** que el featured pierda valor.

| Nivel | `cap_total` | capacidad agentes × 2 operaciones (reservado a gratis) | **cupo PAGO** = `cap_total − capacidad×2` |
|---|---|---|---|
| comuna | 24 | 8 × 2 = 16 | 8 |
| barrio | 12 | 4 × 2 = 8 | 4 |

(Con el gratis de venta + arriendo se subió `cap_total` — migración 0154 — para que
el cupo de PAGO quede igual: 8 comuna / 4 barrio.)

**Regla de enforcement (CRÍTICA — es una ruta de dinero/garantía):**

- **No se capa el total con un solo contador.** Si se usa un contador compartido
  (`count(*) activos >= cap_total → rechazar`), los pagos llenan el pool y
  **bloquean el crédito gratis garantizado del preferente**. Eso rompe la promesa
  de Ken.
- **Se capa SOLO el pago**, en `cap_total − capacidad×2`. El gratis **siempre pasa**
  (está acotado por el estatus de preferente: ≤ capacidad por zona, no necesita
  contador). El total cae ≤ `cap_total` automáticamente.
- Reservar contra **la capacidad** (8/4), no contra los slots activos del momento
  — si no, un preferente que llega tarde se queda sin su gratis.
- `cap_total` vive en tabla config `listing_featured_cap` (igual que
  `realtor_preferido_precio.es_ejemplo`): se tunea en DB, sin deploy.

**Verificación obligatoria:** tras 8 pagos en una comuna, el 9º agente preferente
que canjea su gratis **debe pasar**.

## 3. Alcance en lista y mapa

- **Mapa:** el pin dorado ya sale solo. `listing.destacado=true` →
  `cache.py` tier `agente_premium` → `fuente_display='agente_verificado'` → pin
  `#FCD116` + ★ (cadena existente, no se toca). El nivel NO cambia la posición
  del pin (el inmueble está en su punto fijo).
- **Lista — featured SALPICADOS + ROTADOS, no en bloque (patrón Zillow móvil, 3-dic-2026):**
  NO se agrupan arriba en una sección "Destacados". Se **entretejen** entre los orgánicos:
  - **Cambio 22-dic-2026 (pendiente de confirmar con Ken):** en el orden por defecto la lista
    **abre con un destacado** y luego va otro cada `FEATURED_EVERY=3`, porque la ventana de
    compra promete "primero en la lista de su zona". Antes los 3 primeros eran orgánicos;
    eso se conserva solo cuando el usuario ordena por precio o área.
  - **Rotación:** el pool featured rota por ventana de 10 min (estable durante la vista,
    `useRef`) → todos pasan por los slots de arriba entre visitas, no solo los primeros
    del pool. Mismo espíritu que `elegir_rotados` del backend.
  - Orden base del pool = **comuna antes que barrio** (`destacado_nivel` por LEFT JOIN a
    `listing`, sin tocar `staging`/gemela dbt). 100% cliente; cadencia+ventana tuneables
    en `MLSPanel.tsx`. "Ocultar destacados" → lista pura, sin salpicar.
- **Filtro = compuerta dura.** El featured pasa los MISMOS filtros que todo. Un
  featured que no cumple el filtro activo **no aparece** (igual que cualquier
  otro). Placement pagado nunca gana a la relevancia. El split "Destacados" es
  client-side sobre la lista YA filtrada por el server (`MLSPanel.esDestacado`),
  así que la compuerta se respeta.
- **Sort explícito del usuario** (precio asc/desc): se respeta; el featured sigue
  en su franja pero no fuerza el tope. Ya existe el toggle "ocultar destacados".
- **Página de barrio (`/barrio/<slug>`) → «Propiedades destacadas» (25-dic-2026).** Muestra
  SOLO inmuebles destacados, nunca rellena con otros. Aplican los de **este barrio**
  (`nivel='barrio'` y `zona_codigo = barrio_id`), los de **su comuna** (`nivel='comuna'` y
  `zona_codigo` = comuna de la página) y los de **toda la ciudad** (`nivel='seccion'`). Vigentes
  (`fecha_fin` NULL o futura), publicados y presentes en el mapa. Orden: ciudad → comuna → barrio,
  rotando dentro de cada nivel; tope 24. Sale de `GET /comunidad/barrio-page`
  (`listings_destacados` + `listings_origen`). Un `destacado=true` sin `destacado_nivel`
  (filas viejas) no aplica a ninguna zona y por eso no aparece ahí.
  **Respaldo cuando no hay ningún destacado (26-dic-2026), en este orden:** (2) inmuebles de los
  agentes preferentes de la **comuna**; (3) los de los agentes preferentes del **barrio**;
  (4) inmuebles **al azar** de la zona (de toda la ciudad si la zona no tiene ninguno). Los de
  agentes preferentes solo cuentan si el inmueble está en la zona de la página. El título y la
  etiqueta de cada tarjeta dicen el origen: solo lo realmente destacado se llama «destacado».

## 4. Modelo de datos

Columnas nuevas en `listing` (mismo patrón que `tiendas`/`eventos`, migración 0079):

| columna | tipo | nota |
|---|---|---|
| `destacado` | bool | ya existe (0053), default FALSE |
| `destacado_nivel` | varchar `barrio\|comuna` | NULL si no destacado |
| `destacado_zona_codigo` | varchar | barrio_id o cd_comuna del propio inmueble |
| `destacado_tipo` | varchar `gratis\|pago` | |
| `destacado_fecha_fin` | date | NULL = gratis (vigente mientras preferente) |
| `destacado_pago_ref` | text | idempotencia del webhook |

Tablas nuevas:

- `listing_featured_cap(nivel, cap_total, es_ejemplo)` — seed comuna=16, barrio=8.
- `listing_featured_pago(pago_ref PK, listing_id, agent_id, nivel, zona_codigo, created_at)`
  — ledger de idempotencia (espejo de `realtor_preferido_pago`).

`agent_id` de "de quién es el featured" = `listing.agent_id` (ya existe).

Derivación de `zona_codigo` desde el inmueble: barrio = `barrio_id` (snap espacial
igual que `cache.py _ls`); comuna = `cd_comuna` del barrio (o pseudo-código Valle
101–109). **Reusar `_MUNICIPIO_A_PSEUDO_COMUNA`**, no reinventar el snap.

## 5. Flujos (carril versionado DEV→PROD)

- **Canjear gratis:** `POST /featured/redeem {listing_id, nivel}` → valida que el
  agente dueño del listing sea preferente activo en (nivel, zona del listing);
  si ya tenía un gratis en esa (agente, nivel, zona) lo **mueve**; set columnas
  `destacado=true, tipo='gratis', fecha_fin=NULL`.
- **Comprar:** `POST /featured/checkout` → link GHL/Stripe (`GHL_FEATURED_CHECKOUT_URL`)
  o modo simulado. Webhook APROBADO → `procesar_pago_featured` (idempotente por
  `pago_ref`, chequea cupo PAGO) → set `tipo='pago', fecha_fin=hoy+30·meses`.
  Nunca desde el redirect de "éxito" del front (falsificable).
- **Quitar:** `DELETE /featured/{listing_id}` (dueño o admin) → `destacado=false`,
  scope a NULL.
- **Admin:** asignar/quitar manual (`require_admin`), ver cobertura por zona.
- **Cron (Dockerfile.cron, diario) — carril recurrente, committeado:**
  - `vencer_destacados`: pago con `fecha_fin < hoy` → `destacado=false` (espejo
    de `realtor_preferido_service.vencer_slots`).
  - `sincronizar_gratis`: gratis cuyo agente ya NO tiene slot preferido activo en
    esa (nivel, zona) → `destacado=false`. Idempotente.

## 6. Endpoints (config/api.ts: trío `featured*`)

Espejo del trío `zonas*` / `agentProgram*`:
`featuredMiEstado` · `featuredCheckout` · `featuredConfirmarSimulado`
+ `featuredRedeem` · `featuredQuitar`.

## 7. Frontend (dashboard realtor — "el realtor manda")

En `ListingsTab` (`src/routes/realtor/dashboard.tsx`), en la fila de acciones de
cada card (`data-tour="listing-acciones"`):
- Botón **"Destacar"** cuando el inmueble está `publicado`, tiene agente, y la
  zona tiene cupo. Un tap.
- Indicador de **crédito gratis disponible** por zona ("Tenés 1 destacado gratis
  en {zona}"), y "quitar/mover" si ya está destacado.
- Comprar más = mismo patrón self-serve que `ZonasCompraTab`.
- Badge de alcance: ★ Destacado · {zona}. Mobile-first, lenguaje llano.

## 8. Caveat conocido (NO regresión de este feature)

`staging.stg_listings_unificado` lo reconstruye `cache.py refresh_listings_cache`
(incluye propio). La **gemela dbt** (`dbt/models/staging/stg_listings_unificado.sql`)
NO tiene rama propio, y el `run_dbt_full_refresh.py` de los lunes 07:30 la
reconstruye **sin propio** → los inmuebles propios (y sus featured) desaparecen
hasta el siguiente refresh de cache.py. Es un bug preexistente de doble
derivación (ver memoria `listing_tier_dual_derivation` / `dbt_dual_copy`), fuera
del alcance de este feature. Anotado para no confundir "se apagó el dorado en
prod" con una regresión propia.

## 9. Plan de prueba

- **pytest** (`api/tests/test_listing_featured.py`, espejo de `test_realtor_preferido.py`):
  cupo pago vs gratis (los 8 pagos NO bloquean el 9º gratis), 1 gratis vigente +
  move, revocación al perder preferido, idempotencia por `pago_ref`, derivación
  de zona, dedup por listing, inmueble sin agente rechazado.
- **Gate del repo (CLAUDE.md):** no está "listo" hasta verificar **efecto real en
  DEV** — correr 0149 en DEV, destacar un inmueble, confirmar que **dora en el
  mapa** y que respeta la **compuerta de filtro**. `/verify` maneja esto.

## Update 2026-12-18: GHL products, flat USD prices, Real Estate section level

Two GHL products now sell this: **Featured Sale Listing** and **Featured Rental Listing**.
Each has three monthly prices, which map to the site's levels:

| GHL price name | Site level (`nivel`) | USD / month |
|---|---|---|
| Barrio Featured Listing | `barrio` | 29 |
| Comuna Featured Listing | `comuna` | 59 |
| Real Estate Section Featured Listing | `seccion` | 99 |

- Prices are flat (the old COP tiers by zone letter are gone). Migration `0180`.
- `seccion` = featured on the Real Estate page and first in the citywide listing feed. Paid only
  (no free credit for preferred agents). Cap: 12 listings (`listing_featured_cap`).
- Checkout page per product, set as Railway variables (build not needed, API reads them):
  `GHL_FEATURED_SALE_CHECKOUT_URL`, `GHL_FEATURED_RENTAL_CHECKOUT_URL`.
  Optional per level: `GHL_FEATURED_SALE_CHECKOUT_URL_SECTION` / `_COMUNA` / `_BARRIO` (same for `RENTAL`).
- The site opens the checkout with these URL parameters: `email`, `agent_email`, `agent_id`,
  `listing_id`, `nivel`, `zona_codigo`, `meses`, `operacion`. The checkout page must keep them
  (hidden fields) so the workflow can send them back.
- GHL workflow "payment approved" → `POST /api/v1/webhook/ghl` with header `X-Webhook-Secret` and body:
  `{"object_type":"listing_featured","agent_email":…,"listing_id":…,"nivel":…,"meses":1,
    "pago_ref":"<order id>","precio_nombre":"<name of the price bought>","monto":<amount charged>}`
- The webhook features the listing at the level that was **paid**: `precio_nombre` overrides `nivel`,
  and `monto` must cover the level's price. With neither field it answers 400 and features nothing.

### GHL checkout pages (built 2026-12-19, live)

| Product | Funnel (id) | Checkout URL | Thank-you URL |
|---|---|---|---|
| Featured Sale Listing | Featured Sale Listing Checkout (`IVTKqVv4mhlVNltCbkgk`) | `https://pay.medellinsocial.com/featured-sale-listing` | `/featured-sale-listing-thank-you` |
| Featured Rental Listing | Featured Rental Listing Checkout (`2eCN8PBupMxdJQ6XBPVP`) | `https://pay.medellinsocial.com/featured-rental-listing` | `/featured-rental-listing-thank-you` |

- Each checkout step holds the three monthly prices (29 / 59 / 99 USD); the buyer picks one in step 2.
- Set in Railway: `GHL_FEATURED_SALE_CHECKOUT_URL`, `GHL_FEATURED_RENTAL_CHECKOUT_URL` to the two checkout URLs.
- NOT built yet: the "payment approved" workflow that calls the site webhook. Open point: the order form
  does not carry `listing_id` back, so the site has to remember which listing the agent was paying for
  (record the purchase intent before redirecting) or the form needs hidden fields.
- Still open on the pages: browser-tab title of both thank-you pages (inherited "Comuna Expert Agent…"),
  and the "Nombre del negocio" field label.

## Purchase intent (2026-12-19): how the site knows which listing was paid

GHL's order form cannot send `listing_id` back, so the site records it before redirecting.

1. `POST /api/v1/listing-featured/checkout` stores a row in `listing_featured_intencion`
   (agent, listing, level, operation) and returns the GHL checkout URL. Migration `0181`.
2. The GHL "payment approved" workflow calls `POST /api/v1/webhook/ghl` with:

   | Field | Value in GHL |
   |---|---|
   | `object_type` | `listing_featured` (fixed text) |
   | `agent_email` | contact email |
   | `pago_ref` | order / transaction id |
   | `suscripcion_id` | subscription id (same every month) |
   | `precio_nombre` | name of the price bought (`Barrio Featured Listing`, ...) |
   | `monto` | amount charged in USD |
   | `producto_nombre` | `Featured Sale Listing` or `Featured Rental Listing` |

3. The webhook resolves the listing (`resolver_listing_pago`) and never guesses:
   - same `pago_ref` as before (resend) → same listing;
   - known `suscripcion_id` (monthly renewal) → same listing;
   - new purchase → the unused intents of the last 72 h must point to ONE listing.
     The level paid does not break ties, because the buyer can change it on the form.
   - anything else → `409`, nothing is featured, a person decides (refund or assign from
     `POST /api/v1/listing-featured/admin/asignar`).

Known gaps (from review, not fixed): a paid level with no capacity left is only detected
after the charge (409); two orders for the same listing arriving at the same instant can
lose one month; without `suscripcion_id` a renewal that arrives after the featured period
expired returns 409.

GHL checkout pages (live, redesigned 2026-12-19): three level cards drive GHL's own product
radio; products are matched by price (29/59/99), and if the three prices are not found the
cards hide and GHL's selector is used. `?nivel=barrio|comuna|seccion` preselects a level.
