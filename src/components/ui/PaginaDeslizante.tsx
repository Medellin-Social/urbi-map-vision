// Cambio de página con animación de deslizar (como pasar hojas hacia un lado) y las
// tarjetas entrando una tras otra, en vez de aparecer todas de golpe.
//
// Uso:
//   <PaginaDeslizante pagina={paginaMostrada} className="grid ...">
//     {items.map((x) => <ItemDeslizante key={x.id}>…</ItemDeslizante>)}
//   </PaginaDeslizante>
// `pagina` debe ser la página que REALMENTE se está mostrando (con placeholderData
// en react-query, la anterior sigue mientras carga la nueva → no parpadea).
import { useRef } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";

const DESPLAZAMIENTO = 56; // px que se corre la página al entrar/salir

const pagina: Variants = {
  entra: (dir: number) => ({ x: dir * DESPLAZAMIENTO, opacity: 0 }),
  quieta: {
    x: 0, opacity: 1,
    transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1], staggerChildren: 0.045, delayChildren: 0.04 },
  },
  sale: (dir: number) => ({ x: -dir * DESPLAZAMIENTO, opacity: 0, transition: { duration: 0.18, ease: "easeIn" } }),
};

const item: Variants = {
  entra: { opacity: 0, y: 10 },
  quieta: { opacity: 1, y: 0, transition: { duration: 0.25, ease: "easeOut" } },
};

export function PaginaDeslizante({ pagina: n, className, style, children }: {
  pagina: number; className?: string; style?: React.CSSProperties; children: React.ReactNode;
}) {
  const reducido = useReducedMotion();
  // Hacia adelante entra desde la derecha; hacia atrás, desde la izquierda. La
  // dirección se guarda junto a la página (un re-render sin cambio no la pierde).
  const ref = useRef({ n, dir: 1 });
  if (n !== ref.current.n) ref.current = { n, dir: n > ref.current.n ? 1 : -1 };
  const dir = ref.current.dir;

  if (reducido) return <div className={className} style={style}>{children}</div>;
  return (
    // overflow-x: clip → el deslizamiento no crea barra horizontal.
    <div style={{ overflowX: "clip" }}>
      <AnimatePresence mode="wait" initial={false} custom={dir}>
        <motion.div key={n} custom={dir} variants={pagina} initial="entra" animate="quieta" exit="sale"
          className={className} style={style}>
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** Hijo de PaginaDeslizante: entra con un leve retraso respecto al anterior. */
export function ItemDeslizante({ children, className, style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return <motion.div variants={item} className={className} style={style}>{children}</motion.div>;
}
