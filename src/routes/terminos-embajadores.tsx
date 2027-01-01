import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { TerminosProgramaPagina, type Seccion } from "@/components/legal/TerminosPrograma";

export const Route = createFileRoute("/terminos-embajadores")({
  head: () =>
    seo({
      title: "Términos del Programa de Embajadores · Medellín Social",
      description: "Reglas del Programa de Embajadores de Barrio: exclusividad, comisiones, contenido, pagos y conducta.",
      path: "/terminos-embajadores",
    }),
  component: TerminosEmbajadoresPage,
});

// BORRADOR en revisión legal. Mismo texto que docs/legal/terminos-programa-embajadores.md (sin las notas
// internas para el abogado), con el recurrente en 10 %. Los [[MARCADORES]] se completan antes de publicar.
// Al cambiar el texto, subir la versión que guarda el backend junto con la aceptación.
const VIGENCIA = "Versión 0.1 (borrador) · Vigencia: [[FECHA]]";

const INTRO =
  "Estos términos (los «Términos del Programa») regulan la relación entre **EASE Association**, NIT [[NIT]], domicilio [[DOMICILIO]], [[CIUDAD]] («Medellín Social») y la persona aprobada como embajadora de un barrio (el «**Embajador**»). Forman un solo conjunto con los [Términos y Condiciones de Uso](/terminos) y la [Política de Tratamiento de Datos](/politica-privacidad). Si hay contradicción sobre el Programa, prevalece este documento.";

const SECCIONES: Seccion[] = [
  {
    titulo: "1. Qué es el Programa",
    bloques: [
      { tipo: "p", texto: "El Embajador es la cara de **un barrio** en Medellín Social. Puede: (a) referir personas con su enlace o código; (b) ganar una participación por las ventas cerradas en su barrio; y (c) enviar contenido del barrio (artículos, videos, presentación propia) que el equipo revisa antes de publicar. No hay sueldo, cupo mínimo ni garantía de ingresos." },
    ],
  },
  {
    titulo: "2. Naturaleza de la relación",
    bloques: [
      { tipo: "lista", items: [
        "El Embajador actúa **por su cuenta y riesgo**, con su propio tiempo y medios. No hay contrato de trabajo, subordinación ni horario. Tampoco es empleado, agente ni representante: **no puede firmar ni prometer precios o resultados** en nombre de Medellín Social.",
        "Puede ser **periodista o creador independiente**; su nombre aparece como autor de lo que se publique bajo su firma (cláusula 7).",
      ]},
    ],
  },
  {
    titulo: "3. Exclusividad del barrio",
    bloques: [
      { tipo: "lista", items: [
        "Hay **un Embajador activo por barrio**, por orden de llegada. Aprobado el Embajador, el barrio no se ofrece a nadie más mientras siga activo.",
        "La exclusividad es **territorial, no de producto**. No impide que Medellín Social venda o publique en el barrio, ni da derecho a comisión por ventas anteriores a la aprobación.",
        "Si el Embajador está inactivo por más de [[90]] días sin actividad (referidos, contenido o respuesta al equipo), Medellín Social puede **liberar el barrio** con aviso de [[15]] días.",
      ]},
    ],
  },
  {
    titulo: "4. Comisiones",
    bloques: [
      { tipo: "p", texto: "Esquema vigente al [[FECHA]] (en USD, sobre el valor pagado, sin impuestos):" },
      { tipo: "tabla", cabecera: ["Origen", "Cuándo", "Comisión"], filas: [
        ["Referido directo: primer pago", "Paga una persona que se registró con su código", "**50 %**"],
        ["Referido directo: pagos siguientes", "Renovaciones u otras compras de la misma persona", "**10 %**"],
        ["Override territorial", "Venta de un producto **de barrio** (cupo de barrio, negocio destacado, evento destacado) cerrada en su barrio, la haya traído él o no", "**5 %**"],
      ]},
      { tipo: "lista", items: [
        "**Un solo referidor por persona:** si la persona ya tenía afiliado o embajador atribuido, no se reatribuye. Si la compra la hace el propio Embajador o un referido directo suyo, no se paga override además de la comisión directa.",
        "**Duración del recurrente y del override:** [[DECISIÓN: mientras la cuenta siga activa / N meses]].",
        "**Cuándo se causa:** solo cuando el pago se **confirma** y no está en disputa.",
        "**Cambios de esquema:** aviso de [[30]] días; aplica a ventas futuras.",
        "**Reclutamiento de afiliados:** [[DECISIÓN: el Programa NO paga por afiliados reclutados / paga X]]. La landing del Programa menciona una meta de reclutamiento; este texto no crea una comisión por ello.",
      ]},
    ],
  },
  {
    titulo: "5. Pago, anulaciones y datos fiscales",
    bloques: [
      { tipo: "p", texto: "Aplican, con las mismas reglas, las cláusulas **4, 5 y 6** de los [Términos del Programa de Afiliados](/terminos-afiliados): calendario y mínimo de pago, moneda y TRM, anulación por reembolso o fraude (con descuento en pagos futuros), datos fiscales veraces, retenciones e impuestos a cargo del Embajador." },
    ],
  },
  {
    titulo: "6. Conducta y conflictos de interés",
    bloques: [
      { tipo: "p", texto: "El Embajador debe: actuar con honestidad e imparcialidad; **declarar** si tiene interés en un negocio, agente o inmueble que recomiende; no aceptar pagos, regalos o comisiones de terceros por promover o ignorar a un negocio; tratar con respeto a vecinos y negocios; no hacer spam ni usar datos obtenidos sin autorización; cumplir la ley de consumo y de datos. Acepta el **código de conducta** y la capacitación del Programa, y completar los requisitos de su calificación (identidad, privacidad y confidencialidad, conflicto de interés, seguridad comunitaria, etc.)." },
    ],
  },
  {
    titulo: "7. Contenido que crea el Embajador",
    bloques: [
      { tipo: "p", texto: "Aplica a artículos, videos (enlaces), textos de presentación, fotos y cualquier material que el Embajador envíe o publique en la Plataforma:" },
      { tipo: "lista", items: [
        "**Titularidad y licencia:** el Embajador conserva la autoría. Concede a Medellín Social una licencia **mundial, no exclusiva, gratuita y por el tiempo de protección legal** para publicar, reproducir, adaptar formato y tamaño, traducir y difundirlo en la Plataforma, el boletín y redes oficiales, con su nombre como autor. Para videos alojados en TikTok, YouTube o Instagram, la licencia se limita a enlazar y mostrar.",
        "**Declaraciones:** el contenido es **suyo**, veraz, no difama, no viola derechos de autor, imagen, intimidad ni datos de terceros. Si aparecen personas identificables, tiene su autorización. No incluye publicidad encubierta: lo patrocinado se marca como tal.",
        "**Moderación:** Medellín Social **revisa antes de publicar** y puede aprobar, rechazar (con motivo) o retirar contenido en cualquier momento. La aprobación no convierte a Medellín Social en autor ni responsable del contenido.",
        "**Derechos morales:** se respeta la autoría. El Embajador autoriza ediciones editoriales menores.",
        "**Al terminar:** el contenido ya publicado puede seguir visible con su nombre como autor, salvo solicitud de retiro por razón legítima; se retira en [[10]] días hábiles.",
      ]},
    ],
  },
  {
    titulo: "8. Datos personales",
    bloques: [
      { tipo: "p", texto: "Aplica la cláusula 9 de los Términos de Afiliados. Además, la **foto, bio, Instagram y video** del Embajador se muestran **públicamente** en la página de su barrio con su autorización (casilla específica). Los datos de negocios que el Embajador contacte (prospectos) son solo para invitarlos a Medellín Social; no pueden usarse para otra cosa." },
    ],
  },
  {
    titulo: "9. Suspensión y terminación",
    bloques: [
      { tipo: "p", texto: "Igual a la cláusula 8 de los Términos de Afiliados, y además: al terminar, el barrio queda libre; las comisiones ya causadas se pagan; las recurrentes y el override [[DECISIÓN: continúan por N meses / terminan]]; el contenido publicado sigue la cláusula 7." },
    ],
  },
  {
    titulo: "10. Ley aplicable y controversias",
    bloques: [
      { tipo: "p", texto: "Ley colombiana. Primero negociación directa por [[soporte@medellin.social]]; luego [[conciliación / jueces de Medellín]]." },
    ],
  },
  {
    titulo: "11. Aceptación electrónica",
    bloques: [
      { tipo: "p", texto: "Se acepta marcando la casilla del formulario o del panel (Ley 527 de 1999). Se guarda **versión, fecha, hora, IP y agente de usuario**. Un cambio sustancial exige aceptar la nueva versión para seguir generando comisiones." },
    ],
  },
];

function TerminosEmbajadoresPage() {
  return (
    <TerminosProgramaPagina
      titulo="Términos del Programa de Embajadores de Barrio"
      subtitulo="Medellín Social"
      vigencia={VIGENCIA}
      intro={INTRO}
      secciones={SECCIONES}
    />
  );
}
