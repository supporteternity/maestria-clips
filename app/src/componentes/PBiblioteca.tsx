"use client";
// «Mis guiones» de la pantalla Guiones (front fácil, Fase 3; antes «Biblioteca» al final de Vídeos con un árbol de 280 px):
// tarjetas 9:16 con la foto del gancho del vídeo de origen (o fondo de color con el tema si no la hay o falla) y
// «Grabado / Sin grabar». Tocar una abre el guion en el paso 3. `/guiones?guion=<id>` abre ese guion al leer la lista.
// N10 · Se vuelve a leer sola cuando la pantalla crea o rehace un guion (evento `mclips:biblioteca`).
import { useCallback, useEffect, useState } from "react";
import { FileText, RefreshCw } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { EstructuraGuardada, GuionGuardado } from "@/lib/biblioteca";
import type { VideoCompetencia } from "@/lib/competencia";
import { videoDeGuion } from "@/lib/guiones-ui";
import { AvisoFallo, Vacio, type Fallo } from "./Estados";
import type { GuionVisto } from "./PRehacerGuion";
import { useIdioma } from "./Idioma";

/** Evento del navegador que pide volver a leer la biblioteca (lo emite Guiones al crear o rehacer un guion). */
export const EVENTO_BIBLIOTECA = "mclips:biblioteca";

/** Llama a `alCambiar` con cada EVENTO_BIBLIOTECA de `objetivo`; devuelve la función que deja de escuchar. */
export function escucharBiblioteca(objetivo: EventTarget, alCambiar: () => void): () => void {
  const oyente = () => alCambiar();
  objetivo.addEventListener(EVENTO_BIBLIOTECA, oyente);
  return () => objetivo.removeEventListener(EVENTO_BIBLIOTECA, oyente);
}

/** Lo último leído de cada lista y el fallo de su última lectura. */
export interface EstadoBiblioteca { estructuras?: EstructuraGuardada[]; guiones?: GuionGuardado[]; fallos: { estructuras?: Fallo; guiones?: Fallo } }

/** Apunta el resultado de leer una lista. Una lectura fallida no borra lo último leído (así no se cierra lo abierto). */
export function conLectura<Q extends "estructuras" | "guiones">(s: EstadoBiblioteca, que: Q, r: { lista: NonNullable<EstadoBiblioteca[Q]> } | { fallo: Fallo }): EstadoBiblioteca {
  const fallos = { ...s.fallos };
  if ("fallo" in r) return { ...s, fallos: { ...fallos, [que]: r.fallo } };
  delete fallos[que];
  return { ...s, [que]: r.lista, fallos };
}

/** F3 · Carga con la pieza «esqueleto» de la maqueta; el texto «Cargando…» queda para lectores de pantalla. */
export function EsqueletoFilas({ filas = 3 }: { filas?: number }) {
  const { t } = useIdioma();
  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">{t("app.cargando")}</span>
      {Array.from({ length: filas }, (_, i) => <div key={i} aria-hidden="true" className="esqueleto h-14" />)}
    </div>
  );
}

/** La foto del gancho en su marco 9:16. Sin foto, o si falla al cargar, el fondo de color con `texto`: nunca un hueco. */
export function FotoGancho({ src, alt, texto, children }: { src: string | null | undefined; alt: string; texto: string; children?: React.ReactNode }) {
  const [rota, setRota] = useState<string | null>(null);
  const ver = src && rota !== src;
  return (
    <span className="v2-marco">
      {ver ? <img src={src} loading="lazy" alt={alt} onError={() => setRota(src)} /> : <span className="gui3-sin-foto">{texto}</span>}
      {children}
    </span>
  );
}

/** Lo que abre una tarjeta: el guion y el vídeo de la competencia del que sale (si lo hay). */
export interface GuionAbierto { guion: GuionVisto & { tema: string }; videoId: string | null }

const abrirDe = (g: GuionGuardado, estructuras: EstructuraGuardada[]): GuionAbierto => ({
  guion: { id: g.id, texto: g.texto, version: g.version, tema: g.tema },
  videoId: estructuras.find((e) => e.id === g.estructura_id)?.video_competencia_id ?? null,
});

export function PBiblioteca({ videos, grabados, abierto, alAbrir, alElegir }: { videos: VideoCompetencia[]; grabados: Set<string>; abierto: string | null; alAbrir: (a: GuionAbierto) => void; alElegir?: () => void }) {
  const { t } = useIdioma();
  // Al volver a leer se sigue enseñando lo último leído.
  const [estado, setEstado] = useState<EstadoBiblioteca>({ fallos: {} });

  const leerEstructuras = useCallback(async () => {
    const r = await llamar<{ estructuras: EstructuraGuardada[] }>("/api/estructuras");
    setEstado((s) => conLectura(s, "estructuras", r.error ? { fallo: r.estado === 401 ? "sin_sesion" : "red" } : { lista: r.datos.estructuras }));
  }, []);
  const leerGuiones = useCallback(async () => {
    const r = await llamar<{ guiones: GuionGuardado[] }>("/api/guiones");
    setEstado((s) => conLectura(s, "guiones", r.error ? { fallo: r.estado === 401 ? "sin_sesion" : "red" } : { lista: r.datos.guiones }));
  }, []);
  const recargar = useCallback(() => {
    void leerEstructuras();
    void leerGuiones();
  }, [leerEstructuras, leerGuiones]);

  useEffect(() => {
    recargar();
    return escucharBiblioteca(window, recargar);
  }, [recargar]);

  // T10: /guiones?guion=<id> («Hacer guion» de Competencia) abre ese guion, una sola vez, al leer las dos listas.
  const [guionDeUrl, setGuionDeUrl] = useState<string | null>(null);
  useEffect(() => setGuionDeUrl(new URLSearchParams(window.location.search).get("guion")), []);
  useEffect(() => {
    if (!guionDeUrl || !estado.estructuras || !estado.guiones) return;
    setGuionDeUrl(null);
    const g = estado.guiones.find((x) => x.id === guionDeUrl);
    if (g) alAbrir(abrirDe(g, estado.estructuras));
  }, [guionDeUrl, estado.estructuras, estado.guiones, alAbrir]);

  const fallo = estado.fallos.estructuras ?? estado.fallos.guiones ?? null;
  const { estructuras, guiones } = estado;
  let cuerpo: React.ReactNode;
  if (fallo) cuerpo = <AvisoFallo tipo={fallo} reintentar={recargar} />;
  else if (!estructuras || !guiones) cuerpo = <EsqueletoFilas filas={2} />;
  else if (guiones.length === 0) cuerpo = <Vacio icono={<FileText aria-hidden="true" />} texto={t("gui3.mis_vacio")} boton={alElegir && t("gui3.mis_ir_paso1")} onClick={alElegir} />;
  else
    cuerpo = (
      <ul className="gui3-galeria grande">
        {guiones.map((g) => {
          const v = videoDeGuion(g, estructuras, videos);
          const grabado = grabados.has(g.id);
          return (
            <li key={g.id}>
              <button type="button" className="v2-clip" aria-pressed={abierto === g.id} aria-label={t("gui3.abrir", { tema: g.tema })} onClick={() => alAbrir(abrirDe(g, estructuras))}>
                <FotoGancho src={v?.fotograma_url} alt="" texto={g.tema}>
                  <span className="v2-sup">
                    <span className={`chip ${grabado ? "ok" : "gris"}`}>{t(grabado ? "gui3.grabado" : "gui3.sin_grabar")}</span>
                  </span>
                  <span className="v2-inf"><span className="chip gris ml-auto">{t("p.reh_version", { n: g.version })}</span></span>
                </FotoGancho>
                <span className="gui3-pie">{g.tema}</span>
              </button>
            </li>
          );
        })}
      </ul>
    );

  return (
    <section id="mis-guiones" className="vidrio tarjeta scroll-mt-4" aria-labelledby="gui3-mis">
      <div className="fila mb-3">
        <h2 id="gui3-mis" className="titulo-seccion">{t("gui3.mis")}</h2>
        <span className="sp" />
        <button className="btn btn-borde btn-peq" onClick={recargar}><RefreshCw className="i14" />{t("bib7.actualizar")}</button>
      </div>
      {cuerpo}
    </section>
  );
}
