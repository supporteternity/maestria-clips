"use client";
// Front fácil (agente P): la miniatura 9:16 de un vídeo en Publicar y Trial Reels (maqueta v3, `vid()`): la foto del gancho
// siempre a la vista. Debajo de la foto va un fondo de color con la frase; si la foto falla o no hay, se ve eso, nunca un
// hueco. Con el ratón encima reproduce el vídeo (mudo, sin bajar nada hasta entonces), salvo con «reducir movimiento».
// Con `alPulsar` es un botón (aria-pressed = elegido); sin él, una caja que solo enseña.
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { useReducirMovimiento } from "./VTarjetaVideo";

/** Uno de los 6 fondos de la maqueta, siempre el mismo para el mismo vídeo. */
export function fondoDe(semilla: string): number {
  let h = 0;
  for (const c of semilla) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (h % 6) + 1;
}

export function PubVideo({
  id,
  poster,
  video = null,
  frase,
  etiqueta,
  elegido = false,
  insignia,
  esquina,
  pie,
  alPulsar,
  desactivado = false,
}: {
  /** Va en data-video-id (y elige el fondo). */
  id: string;
  poster: string | null;
  video?: string | null;
  /** La frase que se ve si no hay foto. */
  frase: string;
  /** Nombre accesible del botón (solo con alPulsar). */
  etiqueta?: string;
  elegido?: boolean;
  insignia?: React.ReactNode;
  esquina?: React.ReactNode;
  pie?: React.ReactNode;
  alPulsar?: () => void;
  desactivado?: boolean;
}) {
  const [roto, setRoto] = useState<string | null>(null);
  const [vivo, setVivo] = useState(false);
  const reducir = useReducirMovimiento();
  const img = useRef<HTMLImageElement>(null);
  // Si la imagen falló antes de hidratar, React no vio su error: se mira cómo quedó.
  useEffect(() => {
    const i = img.current;
    if (i?.complete && i.getAttribute("src") && i.naturalWidth === 0) setRoto(i.getAttribute("src"));
  }, [poster]);
  const foto = (
    <>
      <span className={`pub3-foto pub3-f${fondoDe(id)}`}>
        <span className="pub3-frase">{frase}</span>
        {poster && roto !== poster && <img ref={img} src={poster} alt="" loading="lazy" onError={() => setRoto(poster)} />}
        {video && vivo && !reducir && <video src={video} autoPlay muted loop playsInline aria-hidden="true" tabIndex={-1} />}
        {elegido && (
          <span className="pub3-ok" aria-hidden="true">
            <Check className="i14" />
          </span>
        )}
        {insignia != null && <span className="pub3-insignia">{insignia}</span>}
        {esquina != null && <span className="pub3-esquina">{esquina}</span>}
      </span>
      {pie != null && <span className="pub3-pie">{pie}</span>}
    </>
  );
  const clase = `pub3-vid${elegido ? " elegido" : ""}`;
  if (!alPulsar) return <div className={clase} data-video-id={id}>{foto}</div>;
  return (
    <button
      type="button"
      className={clase}
      data-video-id={id}
      aria-label={etiqueta}
      aria-pressed={elegido}
      disabled={desactivado}
      onClick={alPulsar}
      onPointerEnter={(e) => e.pointerType === "mouse" && setVivo(true)}
      onPointerLeave={() => setVivo(false)}
    >
      {foto}
    </button>
  );
}
