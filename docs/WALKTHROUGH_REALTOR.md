# Guía detallada del realtor — qué ve, de dónde sale cada dato y cómo se calcula

Recorrido completo y técnico de todo lo que un agente usa en Medellín Social:
el **mapa**, los **listings**, los **datos de inversión** y el **dashboard**. Para
cada cosa: *qué es · de dónde viene (tabla/archivo) · cómo se calcula · para qué*.

Escrito para dos lectores:
- **El realtor** — lee el *qué es* y el *para qué* en lenguaje llano.
- **El equipo** — lee además el *de dónde viene* y el *cómo se calcula* (tablas,
  fórmulas, pesos, ventanas).

> Documentos hermanos:
> - [`TUTORIAL_DASHBOARD_REALTOR.md`](TUTORIAL_DASHBOARD_REALTOR.md) — recorrido del panel desde la UI.
> - [`Medellin-Social-Programa-Inmobiliario-ES.md`](Medellin-Social-Programa-Inmobiliario-ES.md) — beneficios del programa (estados, certificación, tarifas).

## Cómo leer las etiquetas de origen

Cada dato de un inmueble es de uno de tres tipos:

- 🟥 **Scrapeado** — viene crudo del portal (Fincaraíz, Metrocuadrado, VRBO…) o de
  una fuente externa (DANE, catastro, AirROI). No lo tocamos.
- 🟨 **Declarado por el dueño/agente** — lo escribió quien publicó (solo listings
  propios).
- 🟦 **Calculado** — lo computamos nosotros (al refrescar el caché o al responder
  la petición), a partir de los dos anteriores.

> **Nota de arquitectura — dónde corre cada cálculo.** Las transformaciones
> pesadas de datos de zona viven en **modelos dbt** (`dbt/models/analytics/*`),
> que un cron corre a diario (`run_dbt_full_refresh.py`). El **caché que sirve el
> mapa** lo construye [`api/cache.py`](../api/cache.py) cada hora. Los cálculos por
> inmueble (valor estimado, entorno, predial) se hacen **en vivo** al pedir el
> detalle. Convención dbt→tabla: `source('geo','barrios')` = `raw.barrios`, etc.

---

# 1. El mapa — comunas y barrios

## 1.1 Qué es un barrio y qué es una comuna

### Qué es
- **Barrio** = una fila de `raw.barrios` (`id`, `nombre`, `municipio`, `geometry`).
  ~271 barrios de Medellín + barrios de los municipios satélite del Valle de
  Aburrá. Es la unidad base de todo.
- **Comuna** = NO tiene fila propia: es el **agregado de sus barrios**. Medellín
  tiene **16 comunas**.

### De dónde viene
- El mapeo **barrio → comuna** vive en la tabla `analytics.barrios_cd`
  (`barrio_id`, `cd_comuna`), poblada por migración alembic (`0060` + `0062`)
  con una lista verificada de los 271 pares. Se incrustó a mano porque
  `raw.barrios.comuna` venía con asignaciones corridas (off-by-one) y
  `raw.comunas` no la crea ninguna migración.
- Las **16 comunas** están también hardcodeadas en el front
  ([`src/components/comunidad/BarrioContext.tsx`](../src/components/comunidad/BarrioContext.tsx),
  `BARRIOS[]` con un barrio representante por comuna) y en
  [`src/routes/local-business/$barrio_slug.tsx`](../src/routes/local-business/$barrio_slug.tsx)
  (`CD_COMUNA_SLUG`). Esto es por lo que faltaba *La América* en su momento: si no
  está en la lista, no existe para el front.
- Los **municipios satélite** (Bello, Envigado, Itagüí, Sabaneta, La Estrella,
  Caldas, Copacabana, Girardota, Barbosa) se tratan como pseudo-comunas con
  códigos 101–109.

### Cómo se calcula (comuna = agregado)
En [`api/routers/comunas.py`](../api/routers/comunas.py), una comuna se arma
agrupando `raw.barrios` por `cd_comuna`:
- **Score de la comuna** = `AVG` de los scores de sus barrios (promedio, filtrando
  score > 0).
- **Precio/m²** = `PERCENTILE_CONT(0.5)` (mediana) entre los barrios.
- **Yield** = `AVG`; **liquidez** = `AVG`; arriendo = mediana.
- La respuesta se cachea 24 h por `(perfil|zona)`.

### Para qué
Clicar una comuna = ver sus barrios con sus métricas; es el primer nivel de zoom
antes de bajar al barrio.

## 1.2 Cómo se colorea el mapa (la verdad, sin adornos)

> ⚠️ El mapa **no** es un mapa de calor por score. Los polígonos tienen **colores
> fijos** (tema MLS, bandera de Colombia). El color por score sí existe, pero vive
> en el **panel/badges del barrio**, no en el polígono.

### Polígonos (color fijo — [`src/components/MapView.tsx`](../src/components/MapView.tsx))
- **Comunas:** relleno oro `#DAB33C`, borde azul `#003893` (rojo `#CE1126` si
  está seleccionada). Las no elegidas se atenúan a gris.
- **Barrios:** relleno azul `#003893` casi transparente — son capas de
  *hit-test*/navegación, no de dato.

### Pines de inmueble (color por dato — sí informan)
- **Destacado** (agente verificado / propio Pro) → dorado `#FCD116`.
- **Propietario free** → gris.
- **Scrapeados** por tipo: apartamento verde `#0F8A4F`, casa roja `#CE1126`, lote
  ocre, local azul, oficina morado.

### El color por score (en el panel, no en el mapa)
[`src/config/mapColors.ts`](../src/config/mapColors.ts) define `getScoreColor()`:
null → azul "sin datos"; ≥ alto → verde; ≥ medio → verde medio; ≥ bajo →
amarillo; else rojo. Los umbrales dependen del **nivel de riesgo** elegido
(conservador `[90,75,55]`, moderado `[85,70,50]`, agresivo `[75,60,40]`). Esto
pinta el badge del barrio en `FloatingPanel`, no el polígono.

> **Gotcha para el equipo:** hay **tres** sistemas de bandas score→color que NO
> coinciden (dbt `score_largo` usa 85/70/50/35; la API `_score_to_hex` usa
> 54/42/37 para largo; el front `RISK_THRESHOLDS` usa 85/70/50). Cada uno gobierna
> una superficie distinta; no los unifiques sin querer.

## 1.3 Los scores dimensionales del barrio

Se consolidan en `analytics.barrios_score_consolidado` (un JOIN por `barrio_id`).

### Seguridad — `dbt/models/analytics/barrios_seguridad.sql`
- **De dónde:** `raw.criminalidad` a nivel **comuna** (últimos 3 años, hurto a
  residencia + homicidio). Cada barrio hereda el score de su comuna, asignada por
  **centroide dentro del polígono de la comuna** (`ST_Within`), porque
  `raw.barrios.comuna` está vacío.
- **Cómo:** tasa por 1.000 hab (población DANE 2023 hardcodeada por comuna) →
  normalización **min-max invertida** sobre las 16 comunas:
  `score = round(100 − (tasa − min)/(max − min) × 100)`. Menos delitos = mayor
  score. Municipios satélite usan un score base hardcodeado (Policía 2022) +5 si
  hay estación de policía a < 1 km.
- **Escala:** 0–100. ≥80 MUY SEGURO · ≥60 SEGURO · ≥40 MODERADO · ≥20 PRECAUCIÓN
  · else ALTO RIESGO.

### Zonas verdes — `barrios_verde.sql`
- **De dónde:** `raw.pois` tipo `parque` ∩ polígono del barrio (`ST_Within`).
- **Cómo:** proxy de 5.000 m² por parque. `indice_verde_pct = n_parques × 5000 /
  área_barrio × 100`. `score_verde` = 15/10/6/2 según categoría (≥20 MUY VERDE /
  ≥10 VERDE / ≥5 MODERADO / else POCO VERDE).

### Liquidez — `barrios_liquidez.sql` (0–100, suma de 4)
- **Rotación 40 pts** (días en mercado p50: ≤15=40 … >180=2).
- **Frescos 20 pts** (% de avisos con < 30 días).
- **Volumen 25 pts** (n° de avisos de venta).
- **Interés de zona 15 pts** (n° de listings Airbnb).
- Categoría → **tiempo estimado de venta**: ≥70 ALTA "1–3 meses" · ≥45 MEDIA
  "3–6" · ≥25 BAJA "6–12" · else "+12 meses".

## 1.4 Por qué unas zonas valen más que otras

Esta es la "capa de precio". Cuatro piezas:

### 1) Precio/m² real del mercado
`barrios_mercado.precio_venta_m2_p50` = mediana de `precio/area_m2` de las ventas
en `staging.stg_listings` (Fincaraíz + Metrocuadrado, deduplicados y recortados a
p05–p95 para quitar outliers). El $/m² "limpio" de apartamento (sin sesgo
casa/apto) es `mercado_apto_m2.venta_apto_m2`.

### 2) El estrato
El estrato del barrio = el **dominante por área** al intersectar el polígono con
`raw.estratos_manzana` (`ST_Intersection … ORDER BY área DESC`). Se usa para el
benchmark de "precio justo" y para el factor de valorización.

### 3) El catastro (avalúo)
`catastro_comuna_resumen` + `avaluo_catastral_ref` (dbt) sacan de
`raw.catastro_medellin` el avalúo/m² por **comuna × tipología × banda de área**
(usando `area_desenglobe`, el área de la unidad, no del edificio). El ajuste fino
al barrio es `avaluo_catastral_factor_barrio`:
`factor = clip((precio/m² barrio ÷ precio/m² comuna)^0.8, 0.75, 1.35)`.

### 4) Valorización proyectada
`proyecciones_valorizacion` (dbt) usa el **IPVN del DANE** (índice de precios de
vivienda, solo Q4 para comparar año contra año). Importante: es **por estrato, no
por barrio** — todos los barrios del mismo estrato reciben la misma tasa, ajustada
por un factor (estratos 1–2 ×0.90, 3 ×1.00, 4 ×1.05, 5–6 ×1.15).

### Bandas A/B/C/D (precio de patrocinio) — `zonas_nivel_precio.sql`
Esto es lo que fija **cuánto cuesta patrocinar** una zona (no colorea el mapa).
Un score por zona = `0.60 × precio + 0.22 × volumen + 0.08 × eventos + 0.10 ×
población` (cada variable normalizada min-max). **A propósito NO incluye
seguridad** (el que paga es el realtor, no el comprador). Luego por percentil:
top 15 % = **A**, siguiente 30 % = **B**, 30 % = **C**, resto = **D**. Barrio y
comuna se rankean en escalas separadas.

---

# 2. Los listings — cada dato del inmueble

## 2.1 Las dos fuentes de un listing

### (a) Scrapeados — portales externos
Pipeline: `raw.listings_*` → `staging.stg_listings_unificado` → caché que sirve el
mapa. Fuentes unidas (cada una un `UNION ALL` en [`api/cache.py`](../api/cache.py)):
Metrocuadrado, Fincaraíz, Habi, Casa Dolce Casa, Premium (VRBO/Medellín Living),
Renta media (nómadas). Cada fila:
- Si no trae `barrio_id`, se resuelve por **punto en polígono** (`ST_Contains`).
- Pasa un **filtro de plausibilidad**: área 8–20.000 m², venta $/m² 300k–60M,
  arriendo 2k–400k. Lo fuera de rango no se sirve (no se borra el crudo).
- **Dedup cross-portal:** `ST_ClusterDBSCAN` (40 m) agrupando por operación/tipo/
  habitaciones/área/precio; gana uno por clúster (por prioridad de fuente y
  fecha). El mismo inmueble en 3 portales = 1 pin.
- Si ≥5 avisos caen en la misma coordenada exacta → se dispersan ~45 m
  (determinista) y se marcan "ubicación aproximada"; ≥50 → se les quita la
  coordenada (caen al centroide del portal, sin pin, pero siguen en la lista).

### (b) Propios — publicados por agentes/dueños
- Tabla `public.listing` (insert completo en
  [`api/routers/listings_propios.py`](../api/routers/listings_propios.py)).
- Al publicar, `insert_listing_into_cache()` mete **una fila** al instante en el
  caché → aparece en el mapa de inmediato (sin esperar el refresh horario).
- Bandera `fuente='propio'`; `fuente_display` deriva el tier visual
  (`agente_verificado` / `propio_pro` / `propio`).
- `verificado` y `destacado` salen en **FALSE** al publicar: el sello "Verificada"
  se gana con la due diligence; el pin dorado solo con pago/admin.

### El refresh del caché (importante)
`refresh_listings_cache` corre al arrancar y **cada hora**. Usa un **advisory lock**
de clúster (`pg_try_advisory_lock`) → un solo refresh a la vez entre workers. NO
hace TRUNCATE+INSERT (eso congelaba `/listings` minutos): construye una tabla
`_new`, la llena, y hace **swap con RENAME** en una transacción. Timeout elevado a
600 s para las consultas pesadas.

## 2.2 Dato por dato del detalle de un inmueble

Endpoint `GET /listings/{id}` ([`listings.py`](../api/routers/listings.py)). El
drawer ([`ListingDrawer.tsx`](../src/components/ListingDrawer.tsx)) lo consume.

### Specs básicas
precio 🟥🟨 · área/habitaciones/baños 🟥🟨 · precio/m² 🟦 (precio ÷ área) ·
**días en mercado** 🟦 (`hoy − fecha_primera_vez`) · estrato 🟥 · uso de suelo POT
🟦 (punto en polígono sobre `raw.pot_usos_medellin`) · parqueaderos/piso/estado/
antigüedad 🟥🟨 · fotos · descripción (+ traducción offline 🟦) · características
ricas 🟨 (solo propios).

### Valor estimado de mercado (el "Zestimate") 🟦
**Qué es:** cuánto vale según inmuebles **parecidos** — no un simple precio/m² ×
área.
**Cómo se calcula (regla exacta):**
- **Zona candidata** = el barrio del inmueble **∪ todos los barrios de su comuna**.
- **Comparable** = mismo tipo, mismo rango de habitaciones y baños (si el inmueble
  los declara), y **área ±20 %** (0.8–1.2×). Venta exige $/m² entre 500k y 50M.
- Se toma la **mediana (p50)** del $/m² de los comparables y se multiplica por el
  área *de este* inmueble → `valor_comps`. Se muestra también el rango p25–p75 y
  dónde cae este inmueble dentro de él (el marcador en la banda).
- **Fallback:** nivel barrio si hay ≥5 comparables; si no, nivel comuna si ≥5; si
  no, no se muestra valor (solo rango del barrio).
- Siempre con el aviso: *de precios publicados, no de cierre; no es tasación.*

### Renta típica 🟦
Misma lógica, pero para arriendo (con match de amoblado — el arriendo amoblado es
otro mercado). Fallback a "$/m² de arriendo de la zona" (área ±35 %, sin exigir
habitaciones).

### yield estimado / ¿buena oferta? 🟦
`yield_estimado = renta anual ÷ precio × 100`. `pct_bajo_mediana` = qué tan por
debajo de la mediana del barrio está; `buena_oferta = true` si está > 10 % por
debajo. (Estos dos están *gated* al realtor.)

### Avalúo catastral + Predial 🟦 (solo Medellín)
**Fórmula única:** [`api/services/avaluo_catastral.py`](../api/services/avaluo_catastral.py).
- **Avalúo** = `avaluo_m2_p50 (de la comuna×tipología×banda de área) × factor_barrio
  × área`, re-ajustado al año vigente (reajustes acumulados 2024 +4.51 %, 2025
  +3 %, 2026 +3 %).
- **Predial** = `avalúo × milaje/1000`, con el milaje oficial de Medellín por
  estrato (tabla de 5–15 por mil, **Acuerdo 093 de 2023**). Fuera de Medellín no
  hay avalúo/predial (el catastro anonimizado solo trae comuna).

### Entorno (caminabilidad, transporte, cercanías) 🟦
**Endpoint aparte:** `GET /listings/{id}/entorno`. Se calcula **en vivo por radio
desde las coordenadas del inmueble** sobre `raw.pois` (así funciona incluso para
inmuebles sin `barrio_id`).
- **Caminabilidad (walk_score):** suma de servicios cercanos, cada uno topado:
  `min(100, min(20, cafés×4) + min(20, restaurantes×2) + min(10, bares×2) +
  min(15, gimnasios×3) + min(15, colegios×2) + (parque<1km?10:0) +
  (mall<1.5km?10:0))`.
- **Transporte (transit_score):** `max(0, min(100, 100 − dist_metro_km×40))`.
  Null si no hay metro.
- **Tráfico:** `jamFactor` de HERE (0 libre … 10 parado) invertido a 0–100.
- **Colegios / flujo comercial / visibilidad:** densidades por radio. El orden de
  los tiles se adapta: con garaje el tráfico va primero; sin garaje, el transporte.
- Distancias: metro, parque, mall, zonas verdes, obra pública cercana, ruido,
  policía, internet.

> **Nota equipo:** el equivalente a nivel *barrio* (`barrios_pois_distancia`) lo
> llena un **script manual** (`compute_barrios_pois.py`), no el cron — riesgo de
> divergencia DEV/PROD (por eso el drawer "Entorno" salió vacío en prod alguna
> vez). El endpoint por inmueble esquiva eso calculando en vivo.

### Historial de precios 🟥
**Público** (no gated). Fuente: `raw.listings_precio_historial` (columnas
`precio_anterior`, `precio_nuevo`, `fecha_cambio`). Lo escriben **los scrapers
cuando detectan un cambio de precio**. El drawer dibuja la curva (punto rojo =
precio de hoy) y el `delta_pct` de cada cambio. (El comparador además agrega
`n_rebajas` y la fecha del último cambio.)

### Scores de zona en el drawer
seguridad 🟦 (público) · valorización `var_anual_pct` 🟦 (público) · liquidez,
scores corto/mediano/largo, índice nómada 🟦 (gated al realtor) · yield bruto 🟦
(gated a registrado).

## 2.3 Qué ve cada quién (gating, 3 niveles)

`_gate_market_fields` en [`listings.py`](../api/routers/listings.py):

| Nivel | Qué ve de más |
|---|---|
| **Anónimo (sin cuenta)** | Specs, fotos, historial de precios, seguridad, valorización, y los 4 tiles de entorno. |
| **Registrado (gratis)** | + **valor estimado** + comparables + avalúo/predial + medianas del barrio + yield bruto. |
| **Agente (realtor, pago)** | + liquidez, scores de inversión (corto/mediano/largo), índice nómada, ¿buena oferta?, y la temperatura de mercado. |

---

# 3. Datos de inversión

La capa que convierte "una casa" en "una inversión". Todo sale de modelos dbt;
la base común de rentabilidades es `analytics.mercado_apto_m2`.

## 3.1 Los tres scores por horizonte (0–100)

Cada uno suma componentes con pesos fijos; el componente de yield se calibra por
**quintil autocalibrado** (p20/p40/p60/p80 del Valle), no por umbral fijo.

| Horizonte | Qué mide | Componentes y pesos |
|---|---|---|
| **Corto** (`score_corto_plazo.sql`) | Airbnb / renta corta | Yield Airbnb **40** · rating ubicación **15** · volumen de listings **15** · ocupación real **20** · dist. al mall **10** |
| **Mediano** (`score_mediano_plazo.sql`) | Nómadas / renta media | Yield nómada **25** · atractivo nómada (índice) **30** · precio justo **18** · seguridad percibida **12** · verde **10** · equipamiento **5** |
| **Largo** (`score_largo_plazo.sql`) | Arriendo tradicional | Estado de precio **30** · yield bruto **25** · seguridad **25** · conectividad metro **10** · valorización histórica **10** |

- `barrios_score_consolidado` los junta; `perfil_recomendado` = el score más alto.
- **Cuidado:** corto y mediano cortan en 80/60/40/20; largo corta en 85/70/50/35.

## 3.2 Yields (rentabilidad) por modalidad

### La base — `mercado_apto_m2.sql`
Mediana de $/m² **solo de apartamentos** (evita el sesgo casa/apto), a nivel barrio
si hay ≥3 ventas y ≥3 arriendos, si no comuna.
`yield_pct = 12 × (arriendo $/m² ÷ venta $/m²) × 100`.

### Renta larga
`yield_bruto = yield_pct`. Años de recupero = `100 / yield_pct`.
`yield_real = yield_pct × 0.90 / 0.97` (ajusta −10 % comisión de arriendo y −3 % de
venta).

### Airbnb / renta corta — ingreso **real**, no inflado
`airbnb_yield_listing.sql`: por unidad, `yield = ingreso real de los últimos 12
meses (AirROI) ÷ (venta $/m² × área estimada) × 100`. Solo "entire_home" con
ocupación ≥ 10 %. El yield del barrio = mediana de sus unidades (≥5, si no comuna).
**Clave:** como el ingreso es el observado de 12 meses, la **ocupación y vacancia ya
están incluidas** (ocupación real ≈ 25–35 %); no se infla con ADR × 365.

### Renta media (nómadas)
Mediana de los yields de unidades con estadías de 1–4 semanas; respaldo ≈ 0.56 ×
yield largo si no hay muestra.

### Renta segmentada — por **duración de estadía**
`stg_airbnb_segmentado.sql` clasifica cada listing Airbnb por `avg_length_of_stay`:
< 7 días = corta, < 30 = media, ≥ 30 = larga. De ahí salen ocupación, ADR e
ingresos por segmento.

## 3.3 Valorización, liquidez, oportunidad

- **Valorización** (§1.4): IPVN DANE por **estrato** × factor de estrato.
  `proyeccion_5anos = var_5años × factor × 5`. Tendencia: ACELERANDO /
  ESTABLE / DESACELERANDO.
- **Liquidez / tiempo de venta** (§1.3).
- **Precio justo (PBN)** — `barrios_mercado.estado_precio`: benchmark = renta
  mensual mediana del **estrato del barrio**. SOBRE si la venta $/m² está > 10 %
  encima del precio justo, BAJO si > 10 % debajo, NORMAL en medio.
- **Oportunidad detectada** (`barrios_oportunidades.sql`): marca el barrio si
  (precio BAJO y score_largo ≥ 55) **o** alto rendimiento (yield ≥ p90 y no SOBRE)
  **o** (score_largo ≥ 75 y liquidez ≥ 45). Etiqueta: *Precio bajo mercado / Alto
  rendimiento / Inversión segura*.

## 3.4 El candado legal de Airbnb (POT)

Vive **solo en la API** (no en dbt). Para cada barrio:
`apto = (municipio == 'medellin') AND existe predio de 'alta o media mixtura'`
(intersección con `raw.pot_usos_medellin`). Razón: el POT Medellín 2026 clasifica
la renta corta como hospedaje, permitido solo en **alta/media mixtura**; la baja
mixtura (residencial) queda excluida. En el simulador, pedir Airbnb en zona no apta
devuelve **422** con el bloqueo legal. **Caveat que se muestra siempre:** el POT
aplica por predio, no por barrio → confirmar dirección + RNT + autorización de la
copropiedad.

## 3.5 El simulador de rentabilidad

Endpoint `POST /simular` ([`calculadora.py`](../api/routers/calculadora.py)).
Entra: presupuesto, barrio, modalidad, horizonte. Sale: score de oportunidad,
yield bruto/neto, años de recupero, ingreso/mes, ganancia a 5 años, gráfico y
flujo de caja.

**Ingreso bruto mensual** según modalidad:
- Airbnb: `presupuesto × yield_airbnb/100/12` (o ingreso real ÷ 12).
- Renta larga: `arriendo $/m² × área`.
- Renta media: `presupuesto × yield_renta_media/100/12` (o renta larga × prima
  ~1.4).

**Cascada de flujo de caja** (deducciones, con sus tasas por defecto):
```
ingreso bruto
 − vacancia         (airbnb 25% · media 15% · larga 5%; 0 si el ingreso ya es real)
 − fee plataforma   (airbnb 15% del ingreso)
 − retención fuente (3.5% si el ingreso supera ~$1.3M)
 − administración   (lo que ponga el usuario, default 0)
 − mantenimiento    (airbnb 1.5%/año del valor · renta 1.0%/año)
 − seguro           (0.3%/año del valor)
 − predial          (tabla oficial de milaje sobre el avalúo catastral)
 = ingreso neto
 − cuota de crédito  (default: cuota inicial 30%, tasa 13%, plazo 15 años)
 = flujo real
```
**OPEX simplificado** (si no detallas rubros): airbnb 38 % / media 22 % / larga
28 % del ingreso bruto (y 18 % / 15 % cuando el ingreso ya es real, para no restar
la vacancia dos veces).

**Salidas y topes:**
- `yield_neto = ingreso neto anual ÷ presupuesto`. **Tope 25 %** → si lo supera se
  oculta y marca `datos_insuficientes` (guarda de muestra chica).
- Valorización: `valor_5 = presupuesto × (1 + var/100)^5`. `var_anual` cae en
  cascada: IPVN del estrato → IPVN nacional → parámetro → 10.1 % hardcodeado.
- `rating`: por yield (airbnb exc≥10/buena≥7/mod≥4; larga 7/5/3).

> **Gotcha equipo:** el modelo multianual del cliente
> ([`-simFinanzas.ts`](../src/routes/realtor/-simFinanzas.ts)) trata la tasa como
> **efectiva anual** (así la cotizan los bancos en CO), mientras el servidor la
> trata como **nominal** (`/12`). Mismo 13 % → cuotas ligeramente distintas. Es
> deliberado, pero hay que saberlo.

---

# 4. El dashboard — punto por punto

Panel privado del realtor (`/realtor/dashboard`). 4 secciones, acción primero:
**Bandeja · Mis listings · Herramientas · Resultados**. (El recorrido visual está
en [`TUTORIAL_DASHBOARD_REALTOR.md`](TUTORIAL_DASHBOARD_REALTOR.md); aquí va la
**lógica de fondo**.)

## 4.1 Cómo llega un lead (asignación vs pool)

Cuando un propietario pide agente, el lead (`intake`) sigue este orden exacto
([`asignador_service.py`](../api/services/asignador_service.py)):

1. **Resolver la zona** del inmueble (barrio → su comuna).
2. **Patrocinadores (zona pagada) primero.** Se buscan los que pagan ese barrio y
   esa comuna, ordenados por antigüedad (el más viejo gana).
3. **Turno comuna-vs-barrio 2:1** ([`reparto_zona.py`](../api/services/reparto_zona.py)):
   si hay pagando en ambos niveles, un contador reparte en ciclo de 3
   (comuna, comuna, barrio, …) → la comuna va primero. Dentro del nivel elegido,
   el patrocinador más antiguo.
4. **Si no hay patrocinador → Realtor Preferido** (slots gratis de la zona, también
   2:1 y luego round-robin).
5. **Si no hay nadie → Pool abierto** (`estado='en_pool'`, sin dueño).

El lead asignado va a **un solo agente**, en exclusiva. Se reclama de forma
atómica (`UPDATE … WHERE estado='nuevo' RETURNING`) → si dos lo toman a la vez, uno
pierde limpio (rollback), sin "quemar" el turno.

### El pool abierto — "todos lo ven, el primero con permiso se lo queda"
([`pool_abierto.py`](../api/services/pool_abierto.py)). Cuando el dueño llena la
ficha abierta:
- **Quién lo ve:** todos los realtors que pagan esa comuna **o** ese barrio.
- **Contactar:** al tocar "Contactar al propietario" se revela el **contacto**
  (nombre, teléfono); varios agentes pueden estar "contactando" a la vez.
- **Quedárselo:** el que consigue el permiso toca "Quedarme" (atestigua permiso +
  datos correctos). Se bloquea con `FOR UPDATE` → si el dueño ya eligió a otro,
  sale **409**. Queda **un solo realtor, para siempre**; se revela la **dirección
  exacta y cómo se entra** (solo a él); el listing pasa a borrador→publicado.
- **No contactar o descartar NO toca el puntaje** (está en el código y en el
  correo).
- **Red de seguridad 24 h:** si nadie se lo queda en 24 h, pasa a la cola del
  equipo (`en_revision`), sigue visible/tomable.

> La **rotación** comuna/barrio es para inmuebles de portales, no para estos.

## 4.2 Rotación de listings de portal (slots "agente preferido")

**Distinto del pool.** Aquí no hay dueño ni permiso: solo decide **qué agente se
muestra** en un listing scrapeado / en el carrusel del mapa.
([`realtor_preferido_service.py`](../api/services/realtor_preferido_service.py)).
- **Capacidad:** 2 slots por barrio, 4 por comuna.
- **Round-robin:** un cursor (`realtor_preferido_rotacion.contador`) va rotando por
  posición → `activos[contador % n]`. Orden fijo y repetido, sin ponderar por
  velocidad de respuesta.
- **Carrusel** (sin escribir en DB): ventana de tiempo de 20 s → muestra 2 slots
  consecutivos; estable detrás de CDN.
- **Directorio** (`realtor_slot_order.py`): permutación aleatoria **ponderada**
  (posición 1 pesa más, pero todas tienen peso > 0 → nadie invisible), estable por
  sesión.
- **Pagar:** un agente que paga puede desplazar el último slot *gratis*; se activa
  solo con webhook de pago verificado. El precio depende de la categoría A/B/C de la
  comuna y es el del producto de GHL.

| | Pool abierto | Rotación de portal |
|---|---|---|
| Objeto | inmueble de un dueño real | listing scrapeado / tarjeta del mapa |
| Visibilidad | todos los de la zona a la vez | un agente por turno (cursor) |
| Resultado | el dueño elige → exclusivo, para siempre | solo orden de aparición |
| Exclusividad | sí | no (rota en cada request / 20 s) |

## 4.3 SLA / speed-to-lead

- **Grado de servicio** (`_grado_servicio`, sobre la mediana de horas en responder
  visitas, 90 días): ≤4h = A ("los leads llegan calientes") · ≤12h = B · ≤24h = C
  · >24h = D ("se enfrían").
- **Lead "caliente" (Pro):** agente premium o dueño con plan pro/agente → franja
  dorada y prioridad.
- **"Vencida":** el lead asignado se devuelve al pool a las **24 h**
  (`ASIGNADO_TIMEOUT_HORAS`), con recordatorio a las **12 h**. El barrido corre
  *al leer* `/asignados` (sin cron).
- **No-show** de visita = del comprador: se registra pero **no penaliza** el
  puntaje.

## 4.4 Mis listings — ciclo de vida

`borrador → en_revision → publicado → pausado → cerrado` (máquina de estados en
[`listing_service.py`](../api/services/listing_service.py)). Publicar mete la fila
al caché al instante; pausar/cerrar/eliminar la saca. Eliminar es **soft-delete**
(recuperable con soporte); un `publicado` sigue en el mapa público hasta el próximo
refresh — la UI lo avisa.

## 4.5 Herramientas

- **Comparador** (solo realtor, `GET /comparador/listings`): usa **la misma lógica
  de comparables** del detalle (zona = barrio ∪ comuna, mismo tipo, área ±20 %),
  más el veredicto POT por inmueble y los agregados de historial (n° de rebajas).
  Lo demás (yield, scores, liquidez) lo lee de los modelos de inversión.
- **Simulador** (§3.5).
- **Servicios:** perfil público, horario de visitas (los interesados solo agendan
  en esas franjas), y **compra de zonas** self-serve (motor del negocio: los
  inmuebles publicados en tu zona te llegan como propietarios nuevos).

## 4.6 Las métricas de desempeño

### El puntaje (Standing) — `_puntaje_standing` en [`realtor.py`](../api/routers/realtor.py)
Pesos: **contribución 35 % · velocidad 35 % · aceptación 30 %**.

| Componente | Peso | Ventana | Cómo normaliza a 0–100 |
|---|---|---|---|
| **Contribución** (cierres reportados) | 35 % | 12 meses | `min(cierres, 5)/5 × 100`, **+10 % si el cierre trae cédula catastral** (verificable), topado a 100 |
| **Velocidad** (mediana de respuesta) | 35 % | 90 días | escalón: ≤4h=100 · ≤12h=75 · ≤24h=50 · else 25 · sin responder nada=0 |
| **Aceptación** (leads tomados ÷ asignados) | 30 % | 90 días | ratio × 100 |

- **La asistencia a visitas NO penaliza** (está excluida a propósito; un plantón es
  del comprador). Se muestra solo de referencia.
- **Mínimo de actividad = 3** (visitas respondidas + leads + cierres). Debajo de
  eso no hay puntaje ("datos insuficientes") — no se inventa un 0.
- El **ranking** solo se calcula con ≥2 agentes que califican.

### Otros indicadores (`/desempeno`)
Tasa de aceptación · mediana de horas en aceptar (excluye las esperas del pool) ·
vistas 30d (de `user_events`) · show-rate · ofertas/interesados · mediana de
respuesta → grado de servicio.

### Los embudos

**Embudo 1 — zona pagada** (por cada zona que patrocinas, del mes):
- **Llegaron** = `intake` de la zona este mes.
- **Tomados** = los que tú tomaste.
- **Publicados / Cerrados** = listings en estado publicado / cerrado atados a tus
  intakes.
- **Costo por cliente** = `precio mensual de la zona ÷ llegaron`.
- (El front deriva **"Perdidas"** = los que no tomaste + los plantones.)

**Embudo 2 — interés real (30 días)** (`/embudo`, o el modelo `embudo_zona.sql`):
- **Vistas en mapa** = evento `listing_preview` (popup).
- **Abrieron detalle** = evento `listing_view` (drawer).
- **Favoritos** = `raw.favoritos_listings`.
- **Visitas** = `visita_solicitud`.

### Comparables de cierre (gated por reciprocidad)
Solo visibles si reportaste ≥ 1 cierre (con matrícula) en 12 meses. Devuelven
precio/fecha/zona/tipo/área/$m² reales (nunca matrícula ni dirección). **Reportar
tus cierres alimenta el dato de todos** — y sube tu puntaje.

---

# 5. Por qué le sirve al realtor (resumen)

1. **Llega primero** — leads de su zona + SLA visible + alertas de precio.
2. **Un tap para todo** — pensado para la calle, desde el celular.
3. **Sabe más que el cliente** — valor estimado por comparables, historial real,
   caminabilidad, seguridad, temperatura de mercado.
4. **Cierra inversionistas** — comparador + simulador con flujo de caja real.
5. **Ve si su plata rinde** — embudo de zona con costo por cliente, honesto.
6. **Construye reputación** — reportar cierres y verificar documentos sube el
   puntaje y da sellos que el comprador ve.

---

## Apéndice — tablas y archivos clave

| Tema | Fuente |
|---|---|
| Caché del mapa, dedup, refresh | [`api/cache.py`](../api/cache.py) |
| Detalle de inmueble + gating | [`api/routers/listings.py`](../api/routers/listings.py) |
| Avalúo / predial | [`api/services/avaluo_catastral.py`](../api/services/avaluo_catastral.py) |
| Simulador | [`api/routers/calculadora.py`](../api/routers/calculadora.py) · [`-simFinanzas.ts`](../src/routes/realtor/-simFinanzas.ts) |
| Asignación de leads / pool | [`asignador_service.py`](../api/services/asignador_service.py) · [`pool_abierto.py`](../api/services/pool_abierto.py) · [`reparto_zona.py`](../api/services/reparto_zona.py) |
| Rotación de portal | [`realtor_preferido_service.py`](../api/services/realtor_preferido_service.py) |
| Standing, métricas, embudos | [`api/routers/realtor.py`](../api/routers/realtor.py) · [`realtor_resultados.py`](../api/routers/realtor_resultados.py) |
| Scores de barrio (dbt) | `dbt/models/analytics/{barrios_score_consolidado,score_corto/mediano/largo_plazo,barrios_mercado,mercado_apto_m2,barrios_seguridad,barrios_verde,barrios_liquidez}.sql` |
| Precio / catastro / valorización (dbt) | `dbt/models/analytics/{zonas_nivel_precio,catastro_comuna_resumen,avaluo_catastral_ref,avaluo_catastral_factor_barrio,proyecciones_valorizacion}.sql` |
| Mapa / colores | [`MapView.tsx`](../src/components/MapView.tsx) · [`mapColors.ts`](../src/config/mapColors.ts) · [`comunas.py`](../api/routers/comunas.py) |
