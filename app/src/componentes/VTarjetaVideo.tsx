"use client";
// F4 (Versiones v2): el marco 9:16 con póster y vídeo (se reproduce solo cuando está «vivo») y la tarjeta de un clip de la
// galería. El vídeo va mudo, en bucle, sin controles, aria-hidden (el botón ya dice qué es) y preload="none": no se baja
// nada hasta que se pide. Quién está vivo lo decide la galería (uno a la vez, siguienteVivo en lib/galeria-vista.ts).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Play } from "lucide-react";
import type { AccionVideo } from "@/lib/galeria-vista";

const CONSULTA_MOVIMIENTO = "(prefers-reduced-motion: reduce)";

/** ¿La persona pidió menos movimiento? (prefers-reduced-motion). Sin matchMedia (pruebas, servidor), no. */
export function useReducirMovimiento(): boolean {
  return useSyncExternalStore(
    (avisar) => {
      const m = typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(CONSULTA_MOVIMIENTO) : null;
      m?.addEventListener?.("change", avisar);
      return () => m?.removeEventListener?.("change", avisar);
    },
    () => (typeof window.matchMedia === "function" ? Boolean(window.matchMedia(CONSULTA_MOVIMIENTO)?.matches) : false),
    () => false,
  );
}

/** Reproduce o para un vídeo sin romper donde play() no existe o lo rechaza (autoplay bloqueado, jsdom). */
function mandar(v: HTMLVideoElement | null, vivo: boolean) {
  if (!v) return;
  try {
    if (vivo) {
      const p = v.play?.();
      if (p && typeof (p as Promise<void>).catch === "function") (p as Promise<void>).catch(() => {});
    } else {
      v.pause?.();
      if (v.currentTime) v.currentTime = 0;
    }
  } catch {
    // jsdom no reproduce vídeo: no pasa nada.
  }
}

export function VMarco({
  poster,
  video,
  vivo,
  preload = "none",
  fotograma = false,
  sup,
  inf,
  play = true,
  respaldo,
}: {
  poster: string | null;
  video: string | null;
  vivo: boolean;
  preload?: "none" | "metadata";
  /** El vídeo se ve siempre (su primer fotograma con preload="metadata"), no solo cuando está vivo. */
  fotograma?: boolean;
  sup?: React.ReactNode;
  inf?: React.ReactNode;
  play?: boolean;
  /** Front fácil: sin foto (o si falla), fondo de color con este texto (la primera frase), nunca un hueco. */
  respaldo?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  // Un póster que no existe (404) no deja una imagen rota: se ve el degradado de la maqueta v1.
  const [posterRoto, setPosterRoto] = useState<string | null>(null);
  useEffect(() => mandar(ref.current, vivo), [vivo]);
  const conPoster = poster && posterRoto !== poster;
  return (
    <span className={`v2-marco${vivo ? " vivo" : ""}${fotograma ? " v2-fotograma" : ""}`}>
      {respaldo && <span className="gui3-sin-foto" aria-hidden="true">{respaldo}</span>}
      {conPoster && <img src={poster} alt="" loading="lazy" onError={() => setPosterRoto(poster)} />}
      {video && <video ref={ref} src={video} muted loop playsInline preload={preload} aria-hidden="true" tabIndex={-1} />}
      {play && video && (
        <span className="v2-play" aria-hidden="true">
          <Play />
        </span>
      )}
      {sup && <span className="v2-sup">{sup}</span>}
      {inf && <span className="v2-inf">{inf}</span>}
    </span>
  );
}

/**
 * Tarjeta de un clip: un botón de verdad (teclado y lector de pantalla) que abre el clip. Con el ratón, pasar por encima
 * reproduce; en táctil, el primer toque reproduce y el segundo abre. `alAccion` avisa a la galería.
 */
export function VTarjetaVideo({
  etiqueta,
  poster,
  video,
  vivo,
  alAccion,
  sup,
  inf,
  respaldo,
  children,
}: {
  etiqueta: string;
  poster: string | null;
  video: string | null;
  vivo: boolean;
  alAccion: (a: AccionVideo) => void;
  sup?: React.ReactNode;
  inf?: React.ReactNode;
  respaldo?: string;
  children?: React.ReactNode;
}) {
  // El tipo del último puntero que bajó sobre la tarjeta: con «touch» o «pen», el clic es un toque.
  const puntero = useRef<string>("");
  return (
    <button
      type="button"
      className="v2-clip"
      aria-label={etiqueta}
      onPointerEnter={(e) => e.pointerType === "mouse" && alAccion("entrar")}
      onPointerLeave={(e) => e.pointerType === "mouse" && alAccion("salir")}
      onPointerDown={(e) => {
        puntero.current = e.pointerType;
      }}
      onClick={() => {
        const tactil = puntero.current === "touch" || puntero.current === "pen";
        puntero.current = "";
        alAccion(tactil ? "tocar" : "pulsar");
      }}
    >
      <VMarco poster={poster} video={video} vivo={vivo} sup={sup} inf={inf} respaldo={respaldo} />
      {children}
    </button>
  );
}
