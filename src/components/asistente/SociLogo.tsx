/**
 * Logo de Soci: casa paisa (teja de barro, muros blancos, zócalo de colores tipo
 * Guatapé, balcón de madera con flores) con su lado "robot": antena con luz en el
 * techo, ventanas que son ojos LED y un circuito en el zócalo.
 *
 * SVG puro (sin dependencias): nítido de 20 a 120 px. Pensado sobre fondo propio
 * (círculo verde de marca); `fondo={false}` lo deja sin círculo.
 */
import { useId } from "react";

export function SociLogo({ size = 40, fondo = true, className = "" }: { size?: number; fondo?: boolean; className?: string }) {
  const id = useId().replace(/:/g, "");
  const g = (n: string) => `${n}-${id}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="Soci"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={g("bg")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1BAA63" />
          <stop offset="1" stopColor="#0B6B3D" />
        </linearGradient>
        <linearGradient id={g("teja")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E2724F" />
          <stop offset="1" stopColor="#B84A2E" />
        </linearGradient>
        <radialGradient id={g("led")}>
          <stop offset="0" stopColor="#E8FFF6" />
          <stop offset="0.45" stopColor="#7CF0C2" />
          <stop offset="1" stopColor="#7CF0C2" stopOpacity="0" />
        </radialGradient>
      </defs>

      {fondo && <circle cx="32" cy="32" r="32" fill={`url(#${g("bg")})`} />}

      {/* Antena (lado robot) */}
      <line x1="42" y1="17" x2="42" y2="9.5" stroke="#E8FFF6" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="42" cy="8.2" r="4" fill={`url(#${g("led")})`} />
      <circle cx="42" cy="8.2" r="1.7" fill="#E8FFF6" />

      {/* Techo de teja de barro con alero */}
      <path d="M9 30.5 L32 14 L55 30.5 Z" fill={`url(#${g("teja")})`} />
      <g stroke="#9C3B23" strokeWidth="0.9" strokeLinecap="round" opacity="0.55">
        <path d="M20 22.5 L16.5 30" />
        <path d="M26 18.2 L24 30" />
        <path d="M32 14.5 L32 30" />
        <path d="M38 18.2 L40 30" />
        <path d="M44 22.5 L47.5 30" />
      </g>
      <rect x="7.5" y="29.2" width="49" height="3.6" rx="1.8" fill="#8E3720" />

      {/* Muros blancos */}
      <rect x="13" y="32.8" width="38" height="20.2" fill="#FFF9EE" />

      {/* Ventanas = ojos LED, con marco de madera */}
      <rect x="16.2" y="35.6" width="9.2" height="7.6" rx="1.6" fill="#7A4A26" />
      <rect x="17.4" y="36.8" width="6.8" height="5.2" rx="1" fill="#0F2B22" />
      <circle cx="20.8" cy="39.4" r="2.6" fill={`url(#${g("led")})`} />
      <circle cx="20.8" cy="39.4" r="1.15" fill="#E8FFF6" />
      <rect x="38.6" y="35.6" width="9.2" height="7.6" rx="1.6" fill="#7A4A26" />
      <rect x="39.8" y="36.8" width="6.8" height="5.2" rx="1" fill="#0F2B22" />
      <circle cx="43.2" cy="39.4" r="2.6" fill={`url(#${g("led")})`} />
      <circle cx="43.2" cy="39.4" r="1.15" fill="#E8FFF6" />

      {/* Balcón de madera con flores bajo cada ventana */}
      <rect x="15.4" y="43.4" width="10.8" height="1.5" rx="0.6" fill="#7A4A26" />
      <rect x="37.8" y="43.4" width="10.8" height="1.5" rx="0.6" fill="#7A4A26" />
      <circle cx="17.6" cy="42.9" r="1.05" fill="#E5484D" />
      <circle cx="20.8" cy="42.7" r="1.05" fill="#F5A524" />
      <circle cx="24" cy="42.9" r="1.05" fill="#E5484D" />
      <circle cx="40" cy="42.9" r="1.05" fill="#F5A524" />
      <circle cx="43.2" cy="42.7" r="1.05" fill="#E5484D" />
      <circle cx="46.4" cy="42.9" r="1.05" fill="#F5A524" />

      {/* Puerta de arco, madera pintada */}
      <path d="M28 53 V41.5 a4 4 0 0 1 8 0 V53 Z" fill="#1F6FB2" />
      <path d="M32 37.5 V53" stroke="#17578C" strokeWidth="0.8" />
      <circle cx="34.4" cy="47" r="0.7" fill="#F5D06B" />

      {/* Zócalo de colores (Guatapé) con circuito */}
      <rect x="13" y="48.6" width="15" height="4.4" fill="#F2B33D" />
      <rect x="36" y="48.6" width="15" height="4.4" fill="#F2B33D" />
      <rect x="13" y="48" width="15" height="1.1" fill="#2E6FD8" />
      <rect x="36" y="48" width="15" height="1.1" fill="#2E6FD8" />
      <g stroke="#0B6B3D" strokeWidth="0.85" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 51.2 H19 L20.4 50 H24.5" />
        <path d="M49 51.2 H45 L43.6 50 H39.5" />
      </g>
      <circle cx="24.8" cy="50" r="0.9" fill="#0B6B3D" />
      <circle cx="39.2" cy="50" r="0.9" fill="#0B6B3D" />

      {/* Base */}
      <rect x="11" y="52.6" width="42" height="1.8" rx="0.9" fill="#0A4F2D" opacity="0.55" />
    </svg>
  );
}
