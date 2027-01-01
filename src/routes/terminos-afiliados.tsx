import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { TerminosProgramaPagina, type Seccion } from "@/components/legal/TerminosPrograma";

export const Route = createFileRoute("/terminos-afiliados")({
  head: () =>
    seo({
      title: "Términos del Programa de Afiliados · Medellín Social",
      description: "Reglas del Programa de Afiliados Comunitarios: comisiones, pagos, anulaciones y conducta.",
      path: "/terminos-afiliados",
    }),
  component: TerminosAfiliadosPage,
});

// BORRADOR en revisión legal. Mismo texto que docs/legal/terminos-programa-afiliados.md (sin las notas
// internas para el abogado). Los [[MARCADORES]] se completan antes de publicar. Al cambiar el texto, subir
// la versión que guarda el backend junto con la aceptación.
const VIGENCIA = "Versión 0.1 (borrador) · Vigencia: [[FECHA]]";

const INTRO =
  "Estos términos (los «Términos del Programa») regulan la relación entre **EASE Association**, NIT [[NIT]], domicilio [[DOMICILIO]], [[CIUDAD]] («Medellín Social») y la persona que solicitó y fue aprobada como afiliada (el «**Afiliado**»). Forman un solo conjunto con los [Términos y Condiciones de Uso](/terminos) y la [Política de Tratamiento de Datos](/politica-privacidad). Si hay contradicción sobre el Programa, prevalece este documento.";

const SECCIONES: Seccion[] = [
  {
    titulo: "1. Qué es el Programa",
    bloques: [
      { tipo: "p", texto: "El Afiliado presenta personas y negocios a Medellín Social mediante un enlace o código propio. Si la persona presentada se registra con ese enlace o código y luego **paga** un producto de Medellín Social, el Afiliado recibe una comisión según la cláusula 3. No hay cupo mínimo, exclusividad, sueldo ni garantía de ingresos." },
    ],
  },
  {
    titulo: "2. Naturaleza de la relación",
    bloques: [
      { tipo: "lista", items: [
        "El Afiliado actúa **por su cuenta y riesgo**, con su propio tiempo y medios. No hay contrato de trabajo, subordinación, horario ni exclusividad.",
        "No es agente, mandatario ni representante de Medellín Social: **no puede firmar, prometer precios, descuentos ni resultados** en nombre de Medellín Social.",
        "Medellín Social puede aprobar o rechazar solicitudes y desactivar el código de un Afiliado por las causas de la cláusula 8.",
      ]},
    ],
  },
  {
    titulo: "3. Comisión",
    bloques: [
      { tipo: "p", texto: "Esquema vigente al [[FECHA]] (en USD, sobre el valor pagado por la persona referida, sin impuestos):" },
      { tipo: "tabla", cabecera: ["Pago", "Comisión"], filas: [
        ["Primer pago de la persona referida", "**50 %**"],
        ["Cada pago siguiente de la misma persona (renovación u otra compra)", "**10 %**"],
      ]},
      { tipo: "lista", items: [
        "**Atribución:** la persona queda atribuida al Afiliado si se registra con su enlace o código, el código está activo, no es el propio Afiliado y la persona no tenía otro referidor (afiliado o embajador). Una persona tiene **un solo referidor**. Regla de 30 días: el enlace solo atribuye a cuentas creadas en los últimos 30 días; si la persona escribe el código a propósito al pagar, se atribuye sin importar la edad de la cuenta.",
        "**Duración del recurrente:** [[DECISIÓN: mientras la cuenta siga activa / hasta N meses]].",
        "**Cuándo se causa:** solo cuando el pago de la persona referida se **confirma** y no está en disputa. Un registro sin pago no genera comisión.",
        "**Cambios de esquema:** Medellín Social puede cambiar los porcentajes avisando con [[30]] días de anticipación. El cambio aplica a ventas futuras; lo ya generado se paga al porcentaje con que se calculó.",
      ]},
    ],
  },
  {
    titulo: "4. Pago",
    bloques: [
      { tipo: "lista", items: [
        "Las comisiones se muestran en el panel del Afiliado como «por cobrar» y «cobrado».",
        "Se pagan [[cada mes / trimestre]], a partir de un mínimo de [[USD 20]], por el método que el Afiliado registró en su panel (transferencia, Nequi, Daviplata, PayPal u otro).",
        "Las comisiones se calculan en **dólares** y se pagan en [[USD / COP a la TRM de ___]].",
        "Si faltan datos para pagar (ver cláusula 6), el pago se **suspende sin perder la comisión**, hasta completarlos.",
        "Medellín Social no cobra al Afiliado por participar.",
      ]},
    ],
  },
  {
    titulo: "5. Anulaciones y reembolsos",
    bloques: [
      { tipo: "p", texto: "Si la persona referida pide un reembolso, hay contracargo, fraude o el pago se revierte, la comisión de ese pago se **anula**. Si ya se había pagado al Afiliado, se **descuenta** de sus próximas comisiones; si no tiene más, se devuelve [[DECISIÓN: plazo y mecanismo]]. También se anula la comisión de pagos hechos con datos falsos, cuentas creadas por el propio Afiliado o compras de personas que el Afiliado controla." },
    ],
  },
  {
    titulo: "6. Datos fiscales y pago",
    bloques: [
      { tipo: "p", texto: "El Afiliado entrega datos veraces: nombre completo, tipo y número de documento, país, dirección y datos de la cuenta donde recibe el pago, y, si es responsable de IVA o tiene RUT/NIT, los soportes. Es responsable de **sus propios impuestos**. Medellín Social practica las **retenciones** que la ley exija y puede pedir cuenta de cobro o factura como soporte." },
    ],
  },
  {
    titulo: "7. Cómo debe promocionar",
    bloques: [
      { tipo: "p", texto: "El Afiliado debe: decir la verdad sobre Medellín Social y sus precios; indicar que es un afiliado independiente; respetar la ley de protección de datos, la del consumidor y las políticas de cada red social. **No puede:** enviar mensajes masivos no solicitados (spam) ni usar WhatsApp para marketing sin consentimiento de la persona; prometer ganancias, ascensos de posición o resultados; suplantar a Medellín Social; comprar tráfico con la marca de Medellín Social; usar listas de contactos obtenidas sin autorización; ni inducir compras con información falsa." },
    ],
  },
  {
    titulo: "8. Suspensión y terminación",
    bloques: [
      { tipo: "p", texto: "Cualquiera de las partes puede terminar el Programa en cualquier momento con aviso escrito (el panel basta). Medellín Social puede desactivar el código **de inmediato** por incumplir la cláusula 7, fraude, autorreferido, datos falsos o daño a la marca. Al terminar: (a) no se generan comisiones por nuevos registros; (b) las comisiones ya causadas y no anuladas se pagan según la cláusula 4; (c) las comisiones recurrentes de personas ya atribuidas [[DECISIÓN: continúan por N meses / terminan]]." },
    ],
  },
  {
    titulo: "9. Datos personales de las personas referidas",
    bloques: [
      { tipo: "p", texto: "Medellín Social es el **Responsable** de los datos de las personas que se registran. El Afiliado solo ve nombre (o correo enmascarado), estado y producto de cada referido en su panel; **no puede exportarlos, venderlos ni usarlos para otros fines**. Los datos del propio Afiliado se tratan según la [Política de Tratamiento de Datos](/politica-privacidad), incluidos datos de pago y fiscales, para pagarle y cumplir obligaciones contables (conservación según ley)." },
    ],
  },
  {
    titulo: "10. Propiedad intelectual",
    bloques: [
      { tipo: "p", texto: "Medellín Social concede al Afiliado una licencia limitada, revocable y no exclusiva para usar su nombre y los materiales del panel solo para promover el Programa. No puede registrar dominios, cuentas ni marcas confundibles." },
    ],
  },
  {
    titulo: "11. Ley aplicable y controversias",
    bloques: [
      { tipo: "p", texto: "Ley colombiana. Primero negociación directa por [[soporte@medellin.social]]; luego [[conciliación / jueces de Medellín]]." },
    ],
  },
  {
    titulo: "12. Aceptación electrónica",
    bloques: [
      { tipo: "p", texto: "Se acepta marcando la casilla del formulario o del panel (Ley 527 de 1999). Se guarda **versión, fecha, hora, IP y agente de usuario** de la aceptación. Un cambio sustancial exige aceptar la nueva versión para seguir generando comisiones." },
    ],
  },
];

function TerminosAfiliadosPage() {
  return (
    <TerminosProgramaPagina
      titulo="Términos del Programa de Afiliados Comunitarios"
      subtitulo="Medellín Social"
      vigencia={VIGENCIA}
      intro={INTRO}
      secciones={SECCIONES}
    />
  );
}
