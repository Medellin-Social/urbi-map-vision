import { SpotlightTour, type TourStep } from "./SpotlightTour";

// «Cómo funciona» de HERRAMIENTAS: UNO por herramienta, y haciendo una de verdad.
//   • Comparador → replayEvent "replay-comparador": compara 2 barrios y luego 2 inmuebles.
//   • Simulador  → replayEvent "replay-simulador": arma una simulación completa.
// Pasos `tocar` = toca lo iluminado; pasos `listo` = hazlo tú (elegir, escribir…) y el
// tour sigue solo cuando quedó hecho. «Saltar este paso» si no se puede (sin datos).
// autoShow=false: los abre el botón «Cómo funciona» de cada herramienta.

const lleno = (sel: string) => {
  const el = document.querySelector<HTMLSelectElement | HTMLInputElement>(sel);
  return !!el && el.value !== "";
};
const seleccionados = (sel: string) => Number(document.querySelector<HTMLElement>(sel)?.dataset.seleccionados ?? 0);

// ── Comparador ────────────────────────────────────────────────────────────────
const COMPARADOR: TourStep[] = [
  {
    title: { es: "Cómo funciona el Comparador", en: "How the Comparator works" },
    body: {
      es: "Sirve para que tu cliente decida con números: pones lado a lado barrios o inmuebles y ves cuál gana en cada cosa. Vamos a hacer una comparación de verdad, paso a paso. En los pasos con 👆 te toca a ti.",
      en: "It helps your client decide with numbers: put neighborhoods or properties side by side and see which wins on each item. Let's run a real comparison, step by step. On 👆 steps it's your turn.",
    },
    clickSelector: "#subtab-comparador",
    icon: "⚖️",
  },
  {
    title: { es: "3 formas de comparar", en: "3 ways to compare" },
    body: {
      es: "1) Por barrio: ¿en QUÉ ZONA conviene? Compara hasta 4 barrios (rentabilidad, valorización, precio, seguridad, metro, Airbnb). 2) Por listing → Mis listings: TUS inmuebles publicados (2 a 5), para mostrarle al dueño o al comprador cómo se para cada uno. 3) Por listing → Cualquier listing: CUALQUIER inmueble del mapa (tuyo, de otro agente o de un portal), hasta 4. Ej.: el cliente duda entre 3 apartamentos que vio.",
      en: "1) By neighborhood: WHICH AREA is better? Compare up to 4 neighborhoods (returns, appreciation, price, safety, metro, Airbnb). 2) By listing → My listings: YOUR published properties (2 to 5). 3) By listing → Any listing: ANY property on the map (yours, another agent's or a portal's), up to 4. E.g. the client is torn between 3 apartments.",
    },
    selector: '[data-tour="comp-modo"]',
  },
  // — Por barrio —
  {
    title: { es: "Empecemos por barrio", en: "Let's start by neighborhood" },
    body: { es: "Primero comparamos zonas.", en: "First we compare areas." },
    selector: '[data-tour="comp-modo-barrio"]',
    tocar: { es: "Toca «Por barrio»", en: "Tap «By neighborhood»" },
  },
  {
    title: { es: "Elige una comuna", en: "Pick a comuna" },
    body: {
      es: "Solo se muestran los barrios de la comuna que elijas. Elige la que te pregunte el cliente (por ejemplo Laureles-Estadio o El Poblado).",
      en: "Only that comuna's neighborhoods are shown. Pick the one your client asks about (e.g. Laureles-Estadio or El Poblado).",
    },
    selector: '[data-tour="comp-comuna"]',
    tocar: { es: "Elige una comuna en la lista", en: "Choose a comuna from the list" },
    listo: () => lleno('[data-tour="comp-comuna"]'),
  },
  {
    title: { es: "Toca 2 barrios (o más)", en: "Tap 2 neighborhoods (or more)" },
    body: {
      es: "Cada barrio que tocas toma un color y un número; hasta 4. Para quitarlo, tócalo otra vez. Con 2 ya aparece la comparación.",
      en: "Each neighborhood you tap gets a color and number; up to 4. Tap again to remove it. With 2 the comparison shows up.",
    },
    selector: '[data-tour="comp-barrios"]',
    tocar: { es: "Toca al menos 2 barrios", en: "Tap at least 2 neighborhoods" },
    listo: () => seleccionados('[data-tour="comp-barrios"]') >= 2,
  },
  {
    title: { es: "Cómo leer la tabla", en: "How to read the table" },
    body: {
      es: "Una columna por barrio. «💰 Rentabilidad & negocio»: yield bruto (lo que renta al año sobre el precio), yield en renta media, años para recuperar la inversión, valorización por año y a 5 años, y liquidez (qué tan rápido se vende). «📍 Precio & zona»: precio por m², arriendo típico, seguridad, zonas verdes, distancia al metro y estrato. El punto verde marca el mejor de cada fila (↑ más es mejor, ↓ menos es mejor).",
      en: "One column per neighborhood. «💰 Returns & business»: gross yield, mid-term rent yield, payback years, yearly and 5-year appreciation, and liquidity. «📍 Price & area»: price per m², typical rent, safety, green areas, metro distance and stratum. The green dot marks the best in each row (↑ higher is better, ↓ lower is better).",
    },
    selector: '[data-tour="comp-tabla-barrios"]',
  },
  {
    title: { es: "¿Se puede Airbnb?", en: "Is Airbnb allowed?" },
    body: {
      es: "Ojo: según el nuevo POT, la renta corta solo se permite en zonas de alta o media mixtura. «Permitido» quiere decir que el barrio tiene zonas aptas: confirma la dirección exacta, el RNT y lo que diga la copropiedad antes de prometerlo.",
      en: "Under the new POT, short-term rental is only allowed in high/medium mixed-use areas. «Allowed» means the neighborhood has eligible areas: confirm the exact address, RNT and the building's rules before promising it.",
    },
    selector: '[data-tour="comp-pot"]',
  },
  {
    title: { es: "Queda guardada sola", en: "It saves itself" },
    body: {
      es: "Cada comparación se guarda sola en el historial. Con ⭐ la guardas con nombre para abrirla de nuevo frente al cliente.",
      en: "Each comparison is saved to the history automatically. Use ⭐ to save it with a name and reopen it with the client.",
    },
    selector: '[data-tour="comp-historial"]',
  },
  // — Por listing —
  {
    title: { es: "Ahora, inmuebles", en: "Now, properties" },
    body: { es: "Ya sabes comparar zonas. Ahora comparamos inmuebles concretos.", en: "Now let's compare specific properties." },
    selector: '[data-tour="comp-modo-listing"]',
    tocar: { es: "Toca «Por listing»", en: "Tap «By listing»" },
  },
  {
    title: { es: "¿Tus inmuebles o cualquiera?", en: "Yours or any?" },
    body: {
      es: "«Mis listings»: solo tus inmuebles publicados; eliges 2 a 5 tocando sus tarjetas. «Cualquier listing»: cualquiera del mapa, aunque no sea tuyo (de otro agente o de un portal), hasta 4. Usa este cuando el cliente trae inmuebles que vio por su cuenta.",
      en: "«My listings»: only your published properties; pick 2 to 5 by tapping their cards. «Any listing»: any property on the map, even if it isn't yours, up to 4. Use it when the client brings properties they found.",
    },
    selector: '[data-tour="comp-fuente"]',
  },
  {
    title: { es: "Probemos con cualquiera", en: "Let's try any listing" },
    body: { es: "Es el que más se usa con clientes.", en: "It's the one used most with clients." },
    selector: '[data-tour="comp-fuente-cualquiera"]',
    tocar: { es: "Toca «Cualquier listing»", en: "Tap «Any listing»" },
  },
  {
    title: { es: "Camino 1: desde el mapa", en: "Path 1: from the map" },
    body: {
      es: "El más cómodo: te pregunta venta o arriendo y el barrio, te lleva al mapa y cada inmueble trae «+ Comparar». Cuando tengas 2 o más, «Comparar» te devuelve aquí con la tabla. (No lo tocamos ahora para no salir del tutorial.)",
      en: "The easiest: it asks sale or rent and the neighborhood, takes you to the map and each property has «+ Compare». With 2 or more, «Compare» brings you back here with the table. (We won't tap it now so we stay in the tutorial.)",
    },
    selector: '[data-tour="comp-ir-mapa"]',
  },
  {
    title: { es: "Camino 2: aquí mismo", en: "Path 2: right here" },
    body: { es: "Sin salir del dashboard, buscas en una lista.", en: "Without leaving the dashboard, search a list." },
    selector: '[data-tour="comp-ver-lista"]',
    tocar: { es: "Toca «O buscar en una lista aquí»", en: "Tap «Or search a list here»" },
  },
  {
    title: { es: "Elige el barrio", en: "Pick the neighborhood" },
    body: {
      es: "Escribe el barrio (por ejemplo Laureles) y elígelo de la lista. Debajo eliges si buscas Venta o Arriendo.",
      en: "Type the neighborhood (e.g. Laureles) and choose it from the list. Below, pick Sale or Rent.",
    },
    selector: '[data-tour="comp-buscar"]',
    tocar: { es: "Escribe y elige un barrio", en: "Type and choose a neighborhood" },
    listo: () => !document.querySelector('[data-testid="comp-buscar-barrio"]'),
  },
  {
    title: { es: "Agrega 2 inmuebles", en: "Add 2 properties" },
    body: {
      es: "Toca «+ Comparar» en los que quieras. Se van juntando en la barra oscura de abajo (máximo 4); tocar una foto de la barra lo quita. Si no salen inmuebles, cambia a Arriendo/Venta u otro barrio.",
      en: "Tap «+ Compare» on the ones you want. They stack in the dark bar below (max 4); tapping a photo there removes it. If none show up, switch Sale/Rent or the neighborhood.",
    },
    selector: '[data-tour="comp-resultados"]',
    tocar: { es: "Toca «+ Comparar» en 2 inmuebles", en: "Tap «+ Compare» on 2 properties" },
    listo: () => seleccionados('[data-tour="comp-bandeja"]') >= 2,
  },
  {
    title: { es: "¡A comparar!", en: "Compare!" },
    body: { es: "¡Listo! Ya tienes 2. Abre la comparación.", en: "Done! You have 2. Open the comparison." },
    selector: '[data-tour="comp-comparar"]',
    tocar: { es: "Toca «Comparar»", en: "Tap «Compare»" },
  },
  {
    title: { es: "Cómo leer la comparación de inmuebles", en: "How to read the property comparison" },
    body: {
      es: "Arriba, el punto fuerte de cada uno, si sigue publicado y quién lo tiene. Luego: «El inmueble» (precio, m², habitaciones, piso, estrato, administración…), «¿Está bien de precio?» (frente al barrio y a otros parecidos, avalúo, si ya bajó de precio, días publicado), «Cuánto pagaría al mes» (si es arriendo), «Si es para invertir» (cuánto rentaría, valorización, Airbnb según el POT) y «La zona». El mejor valor de cada fila va resaltado.",
      en: "Up top, each one's strong point, whether it's still listed and who has it. Then: «The property», «Is the price right?», «Monthly cost» (if rent), «If it's an investment» and «The area». The best value in each row is highlighted.",
    },
    selector: '[data-tour="comp-tabla-listings"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con «Cómo funciona» vuelves a ver esta guía. «+ Agregar más inmuebles» suma hasta 4 a la comparación.",
      en: "«How it works» replays this guide. «+ Add more properties» adds up to 4 to the comparison.",
    },
    selector: '[data-tour="tools-tour-replay"]',
  },
];

// ── Simulador ─────────────────────────────────────────────────────────────────
const SIMULADOR: TourStep[] = [
  {
    title: { es: "Cómo funciona el Simulador", en: "How the Simulator works" },
    body: {
      es: "Responde lo que todo cliente pregunta: si compro este inmueble para arrendar, ¿cuánto me queda al mes, cuánta plata necesito y cuánto gano? Vamos a hacer una simulación de verdad. Todo se recalcula solo cada vez que cambias algo.",
      en: "It answers what every client asks: if I buy this to rent it out, how much do I keep monthly, how much money do I need and how much do I earn? Let's run a real simulation. Everything recalculates when you change anything.",
    },
    clickSelector: "#subtab-simulador",
    icon: "📈",
  },
  {
    title: { es: "1. La comuna", en: "1. The comuna" },
    body: { es: "Los arriendos y la valorización salen de datos reales de la zona.", en: "Rents and appreciation come from real area data." },
    selector: '[data-tour="sim-comuna"]',
    tocar: { es: "Elige una comuna", en: "Choose a comuna" },
    listo: () => lleno('[data-tour="sim-comuna"]'),
  },
  {
    title: { es: "2. El barrio", en: "2. The neighborhood" },
    body: { es: "Con el barrio elegido aparece la simulación.", en: "Once the neighborhood is chosen the simulation appears." },
    selector: '[data-tour="sim-barrio"]',
    tocar: { es: "Elige un barrio", en: "Choose a neighborhood" },
    listo: () => lleno('[data-tour="sim-barrio"]'),
  },
  {
    title: { es: "3. El presupuesto", en: "3. The budget" },
    body: {
      es: "Es el precio del inmueble, en millones. Escríbelo o toca uno de los botones. Debajo te dice cuántos m² compras con eso en ese barrio.",
      en: "The property price, in millions. Type it or tap a button. Below it tells you how many m² that buys in that neighborhood.",
    },
    selector: '[data-tour="sim-presupuesto"]',
    tocar: { es: "Toca un presupuesto (por ejemplo $500M)", en: "Tap a budget (e.g. $500M)" },
  },
  {
    title: { es: "4. Cómo lo va a arrendar", en: "4. How it will be rented" },
    body: {
      es: "Airbnb (por noches), renta media (amoblado, por meses) o renta larga (contrato normal). Si el POT no permite Airbnb en ese barrio, sale bloqueado.",
      en: "Airbnb (nightly), mid-term (furnished, monthly) or long-term (regular lease). If the POT doesn't allow Airbnb there, it's blocked.",
    },
    selector: '[data-tour="sim-modalidad"]',
    tocar: { es: "Toca una modalidad", en: "Tap a mode" },
  },
  {
    title: { es: "5. De contado o con crédito, y a cuántos años", en: "5. Cash or mortgage, and for how long" },
    body: {
      es: "Con crédito pones la cuota inicial, la tasa que cotice el banco y el plazo: el simulador resta la cuota cada mes. El horizonte es a cuántos años se mira la ganancia (como si se vendiera ese año).",
      en: "With a mortgage you set the down payment, the bank's rate and the term: the monthly payment is subtracted. The horizon is how many years out the gain is measured (as if sold that year).",
    },
    selector: '[data-tour="sim-pago"]',
    tocar: { es: "Prueba «Con crédito» o cambia los años", en: "Try «With mortgage» or change the years" },
  },
  {
    title: { es: "Costos y supuestos", en: "Costs & assumptions" },
    body: {
      es: "Aquí están administración, vacancia (meses vacíos), mantenimiento, seguro, predial, gastos de compra, comisión al vender, alza del arriendo y valorización. Vienen con valores típicos; si el cliente sabe los reales, cámbialos.",
      en: "Admin fee, vacancy, maintenance, insurance, property tax, purchase costs, selling commission, rent increase and appreciation. They come with typical values; change them if the client knows the real ones.",
    },
    selector: '[data-tour="sim-costos"]',
  },
  {
    title: { es: "Lo que el cliente pregunta primero", en: "What the client asks first" },
    body: {
      es: "«Te queda al mes»: lo que entra limpio (menos la cuota si hay crédito). «Plata que necesitas»: lo que pone de su bolsillo. «Ganancia en N años» y «Rentabilidad anual (TIR)»: lo que gana sumando arriendo y venta. «Ganancia anual por arriendo»: lo que renta al año sobre el precio. «Retorno sobre tu plata», «Recuperas tu plata en» y la valorización de la zona.",
      en: "«Monthly take-home», «Money you need», «Gain in N years» and «Annual return (IRR)», «Annual rental yield», «Cash-on-cash return», «Payback» and the area's appreciation.",
    },
    selector: '[data-tour="sim-kpis"]',
  },
  {
    title: { es: "Airbnb vs renta media vs renta larga", en: "Airbnb vs mid vs long-term" },
    body: {
      es: "El mismo inmueble con los mismos costos, en las 3 modalidades. La que más rinde lleva «Mejor rentabilidad». Toca una para verla en detalle.",
      en: "Same property and costs in all 3 modes. The best one gets «Best return». Tap one to see it in detail.",
    },
    selector: '[data-tour="sim-modalidades"]',
  },
  {
    title: { es: "A dónde va la plata cada mes", en: "Where the money goes each month" },
    body: {
      es: "Del arriendo bruto se restan vacancia, comisiones, administración, mantenimiento, seguro y predial, y queda el neto. Con crédito, también la cuota. Si el arriendo no alcanza la cuota, te dice cuánto hay que poner al mes.",
      en: "Gross rent minus vacancy, fees, admin, maintenance, insurance and tax gives the net. With a mortgage, minus the payment too. If rent doesn't cover it, it tells you how much to add monthly.",
    },
    selector: '[data-tour="sim-flujo"]',
  },
  {
    title: { es: "Cómo crece la plata", en: "How the money grows" },
    body: {
      es: "Año a año: el valor del inmueble (o tu parte, si hay crédito) más el arriendo acumulado, frente a la plata que pusiste (línea punteada). «Ver año por año» abre la tabla con los números.",
      en: "Year by year: the property value (or your share, with a mortgage) plus accumulated rent, against the money you put in (dashed line). «See year by year» opens the table.",
    },
    selector: '[data-tour="sim-proyeccion"]',
  },
  {
    title: { es: "¿Y si no sale como se espera?", en: "What if it doesn't go as planned?" },
    body: {
      es: "Cada casilla es la rentabilidad si el arriendo (filas) y la valorización (columnas) salen distinto. Azul rinde más, naranja menos. Muéstrale al cliente el peor caso: genera confianza.",
      en: "Each cell is the return if rent (rows) and appreciation (columns) differ. Blue earns more, orange less. Show the client the worst case: it builds trust.",
    },
    selector: '[data-tour="sim-sensibilidad"]',
  },
  {
    title: { es: "La zona y los supuestos", en: "The area and the assumptions" },
    body: {
      es: "Rentabilidad y precio del barrio, seguridad, qué tan fácil se vende y el valor en 5 años. En «Supuestos del cálculo» ves de dónde sale cada número. Es un estimado para orientar, no una oferta.",
      en: "The neighborhood's return and price, safety, liquidity and 5-year value. «Calculation assumptions» shows where each number comes from. It's an estimate, not an offer.",
    },
    selector: '[data-tour="sim-zona"]',
  },
  {
    title: { es: "Queda guardada", en: "It's saved" },
    body: {
      es: "Cada simulación se guarda sola en el historial; con ⭐ la guardas con nombre para mostrársela al cliente después.",
      en: "Each simulation is saved to the history; use ⭐ to save it with a name and show it to the client later.",
    },
    selector: '[data-tour="sim-historial"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: { es: "Con «Cómo funciona» vuelves a ver esta guía cuando quieras.", en: "«How it works» replays this guide anytime." },
    selector: '[data-tour="tools-tour-replay"]',
  },
];

export function RealtorComparadorTourModal() {
  return <SpotlightTour steps={COMPARADOR} storageKey="realtor_comparador_tour_seen" replayEvent="replay-comparador" autoShow={false} />;
}

export function RealtorSimuladorTourModal() {
  return <SpotlightTour steps={SIMULADOR} storageKey="realtor_simulador_tour_seen" replayEvent="replay-simulador" autoShow={false} />;
}

/** Herramientas: un «Cómo funciona» por herramienta (el botón dispara el de la pestaña abierta). */
export function RealtorToolsTourModal() {
  return (
    <>
      <RealtorComparadorTourModal />
      <RealtorSimuladorTourModal />
    </>
  );
}
