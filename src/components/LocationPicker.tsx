import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { MAPBOX_TOKEN } from "@/lib/mapboxToken";
import { K } from "@/design/tokens";

// Pin de ubicación arrastrable (Mapbox). Compartido por /publicar y el editor de
// ficha del realtor. onChange SOLO se llama cuando la PERSONA mueve el pin (clic o
// arrastre); un cambio de lat/lon por fuera (geocoding) reposiciona el marcador sin
// re-disparar onChange. Fallback a inputs manuales si no hay WebGL.

const fbInputCls =
  "w-full rounded-lg border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#0F8A4F]/30 focus:border-[#0F8A4F] transition-colors";
const fbInputStyle = { borderColor: K.line, background: "#fff", color: K.ink };

function FbField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <label style={{ fontSize: 13, color: K.muted, fontWeight: 500 }}>{label}</label>
      {children}
    </div>
  );
}

export function LocationPicker({
  lat, lon, onChange, height = 340,
}: {
  lat: number | null; lon: number | null;
  /** Solo se llama cuando la PERSONA mueve el pin (clic o arrastre). */
  onChange: (lat: number, lon: number) => void;
  height?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef       = useRef<mapboxgl.Map | null>(null);
  const markerRef    = useRef<mapboxgl.Marker | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    try {
      if (!mapboxgl.supported()) {
        setMapError("Tu navegador no soporta mapas WebGL. Ingresa las coordenadas manualmente.");
        return;
      }

      mapboxgl.accessToken = MAPBOX_TOKEN;
      const initLat = lat ?? 6.2442;
      const initLon = lon ?? -75.5812;

      const map = new mapboxgl.Map({
        container: containerRef.current,
        style: "mapbox://styles/mapbox/light-v11",
        center: [initLon, initLat],
        zoom: lat ? 15 : 12,
        attributionControl: false,
      });
      mapRef.current = map;

      map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");

      const marker = new mapboxgl.Marker({ draggable: true, color: K.teal })
        .setLngLat([initLon, initLat])
        .addTo(map);
      markerRef.current = marker;

      marker.on("dragend", () => {
        const pos = marker.getLngLat();
        onChange(pos.lat, pos.lng);
      });

      map.on("click", (e) => {
        marker.setLngLat(e.lngLat);
        onChange(e.lngLat.lat, e.lngLat.lng);
      });

      map.on("error", () => {
        setMapError("Error cargando el mapa. Verifica tu conexión.");
      });
    } catch (err) {
      setMapError("No se pudo inicializar el mapa. Ingresa las coordenadas manualmente.");
    }

    return () => {
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Pin puesto desde fuera (geocoding de la dirección): mover marcador y centrar.
  useEffect(() => {
    const map = mapRef.current, marker = markerRef.current;
    if (!map || !marker || lat == null || lon == null) return;
    const cur = marker.getLngLat();
    if (Math.abs(cur.lat - lat) < 1e-7 && Math.abs(cur.lng - lon) < 1e-7) return;
    marker.setLngLat([lon, lat]);
    map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 16), duration: 800 });
  }, [lat, lon]);

  if (mapError) {
    return (
      <div>
        <div
          style={{
            background: "#FFF8F0",
            border: `1px solid ${K.coral}`,
            borderRadius: 10,
            padding: "16px",
            marginBottom: 12,
            fontSize: 13,
            color: K.coral,
          }}
        >
          {mapError}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <FbField label="Latitud">
            <input
              className={fbInputCls}
              style={fbInputStyle}
              type="number"
              step="0.00001"
              placeholder="6.24220"
              value={lat ?? ""}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!isNaN(v) && lon !== null) onChange(v, lon);
                else if (!isNaN(v)) onChange(v, -75.5812);
              }}
            />
          </FbField>
          <FbField label="Longitud">
            <input
              className={fbInputCls}
              style={fbInputStyle}
              type="number"
              step="0.00001"
              placeholder="-75.58120"
              value={lon ?? ""}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!isNaN(v) && lat !== null) onChange(lat, v);
                else if (!isNaN(v)) onChange(6.2442, v);
              }}
            />
          </FbField>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div
        ref={containerRef}
        style={{
          width: "100%", height, borderRadius: 12,
          overflow: "hidden", border: `1px solid ${K.line}`,
        }}
      />
      {lat && lon ? (
        <p style={{ fontSize: 12, color: K.teal, marginTop: 6, fontWeight: 600 }}>
          ✓ Ubicación marcada: {lat.toFixed(5)}, {lon.toFixed(5)}
        </p>
      ) : (
        <p style={{ fontSize: 12, color: K.muted, marginTop: 6 }}>
          Haz clic en el mapa o arrastra el pin para marcar la ubicación exacta.
        </p>
      )}
    </div>
  );
}
