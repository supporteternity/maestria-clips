"use client";
// Pantalla Estilos (front fácil, Fase 5; maqueta v3 V.estilos). Responde a dos preguntas: «¿cómo copio un estilo?» (arriba,
// EEstiloEnlace en 3 pasos) y «¿qué estilos tengo?» (galería «Tus estilos»: cada tarjeta con la foto del gancho del reel
// original o, sin él, la de su vídeo de prueba, GET /api/estilos/:id/poster?gancho=1, y su estado en una palabra). Al tocar una se abre su ficha (EDetalleEstilo) con lo sencillo y,
// plegado en «Avanzado», validar, transcribir, cambiar la muestra y borrar. Subir archivos de estilo (EAnadirEstilo) y, en
// modo central, carpetas, publicar y motores (EEstilosCarpetas, F7/C5) van en «Más opciones», al final.
// T10: /estilos?estilo=<id> (Competencia → «Usarlo en mis vídeos») abre la ficha de ese estilo.
import { useCallback, useEffect, useRef, useState } from "react";
import { llamar } from "@/lib/llamar";
import { lineaValidacion, type EstiloLista } from "@/lib/edicion-ui";
import { palabraEstado } from "@/lib/estilos-pantalla";
import { AvisoFallo, Vacio, type Fallo } from "./Estados";
import { VMarco } from "./VTarjetaVideo";
import { EAnadirEstilo } from "./EAnadirEstilo";
import { EEstilosCarpetas } from "./EEstilosCarpetas";
import { EFichaEstilo } from "./EFichaEstilo";
import { EEstiloEnlace } from "./EEstiloEnlace";
import { EDetalleEstilo } from "./EDetalleEstilo";
import { Pantalla } from "./Pantalla";
import { useIdioma } from "./Idioma";
import { Palette } from "lucide-react";

export { sinMuestra } from "./EDetalleEstilo";

/** La foto de su vídeo de prueba encima del dibujo del estilo (regla 50) y, al pasar el ratón, el vídeo (VMarco, como en
 *  Editar). Solo se pide si la API dice `tiene_poster` (sin 404): si no, o mientras carga, se ve el dibujo, nunca un hueco. */
function FotoEstilo({ e, vivo }: { e: EstiloLista; vivo: boolean }) {
  const id = encodeURIComponent(e.id);
  return (
    <div className="foto" aria-hidden="true">
      <EFichaEstilo apariencia={e.apariencia} soloMovil className="!mb-0 !aspect-auto !h-full !max-h-none !rounded-none !border-0" />
      {e.tiene_poster && <VMarco poster={`/api/estilos/${id}/poster?gancho=1`} video={e.tiene_video ? `/api/estilos/${id}/video` : null} vivo={vivo} play={!!e.tiene_video} />}
    </div>
  );
}

export function EEstilos() {
  const { t, idioma } = useIdioma();
  // Lista propia (no useCarga): al volver a leerla tras una prueba no se vacía la pantalla.
  const [lista, setLista] = useState<EstiloLista[] | null>(null);
  const [falloLista, setFalloLista] = useState<Fallo | null>(null);
  const [pistas, setPistas] = useState<{ id: string; nombre: string; bpm?: number | null }[]>([]);
  const cargar = useCallback(async () => {
    const r = await llamar<{ estilos: EstiloLista[] }>("/api/estilos");
    if (r.error) return setFalloLista(r.estado === 401 ? "sin_sesion" : "red");
    setFalloLista(null);
    setLista(r.datos.estilos);
    // Las pistas de Mi marca → Música, para el selector de música de cada estilo (sin ellas, solo «Sin música»).
    const p = await llamar<{ pistas: { id: string; nombre: string; bpm?: number | null }[] }>("/api/marca/musica");
    if (!p.error && Array.isArray(p.datos.pistas)) setPistas(p.datos.pistas);
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const [abierto, setAbierto] = useState<string | null>(null);
  const [marcado, setMarcado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [vivo, setVivo] = useState<string | null>(null);
  const urlVista = useRef(false);
  useEffect(() => {
    if (urlVista.current || !lista) return;
    urlVista.current = true;
    // Un id que no está en la lista (desconocido o de otra marca) deja la lista normal.
    const id = new URLSearchParams(window.location.search).get("estilo");
    if (id && lista.some((e) => e.id === id)) setAbierto(id);
  }, [lista]);

  const detalle = abierto ? lista?.find((e) => e.id === abierto) : undefined;

  return (
    <Pantalla titulo="e.est_titulo">
      <p className="sub">{t("e.est_sub")}</p>

      <EEstiloEnlace
        lista={lista}
        alCambiar={() => void cargar()}
        alGuardar={(id, nombre) => {
          setMarcado(id);
          setAviso(t("est3.guardado", { nombre }));
        }}
      />

      <section className="flex min-w-0 flex-col gap-3.5" aria-labelledby="est-lista">
        <div className="fila !gap-2">
          <h2 id="est-lista" className="text-lg font-semibold">{t("e.est_lista")}</h2>
          <span className="sub">{t("est3.tus_estilos_sub")}</span>
        </div>
        {aviso && <p role="status" className="aviso-caja info [overflow-wrap:anywhere]">{aviso}</p>}
        {falloLista ? (
          <AvisoFallo tipo={falloLista} reintentar={() => void cargar()} />
        ) : lista === null ? (
          // C5: la carga se dice con texto visible; en móvil, una sola tarjeta de espera (no tres vacías apiladas).
          <div role="status" className="flex flex-col gap-3">
            <p className="sub">{t("v2.c5.cargando")}</p>
            <div className="est3-galeria">
              <div aria-hidden="true" className="esqueleto h-64" />
              <div aria-hidden="true" className="esqueleto hidden h-64 sm:block" />
              <div aria-hidden="true" className="esqueleto hidden h-64 sm:block" />
            </div>
          </div>
        ) : lista.length === 0 ? (
          <div data-estilos-vacio className="contents">
            {/* El botón lleva al paso 1 de «Copiar el estilo de un reel»: el campo del enlace (focus() lo trae a la vista). */}
            <Vacio className="vidrio tarjeta" icono={<Palette aria-hidden="true" />} texto={t("s2.vacio")} boton={t("s2.vacio_boton")} onClick={() => document.getElementById("enlace-url")?.focus()} />
          </div>
        ) : (
          <ul className="est3-galeria">
            {lista.map((e) => {
              const estado = palabraEstado(e.estado);
              const linea = lineaValidacion(e.estado, e.validado_en, idioma);
              return (
                <li key={e.id}>
                  <button type="button" className="est3-tarjeta" data-estilo-tarjeta={e.id} aria-haspopup="dialog" aria-current={marcado === e.id || abierto === e.id ? "true" : undefined} onClick={() => setAbierto(e.id)}
                    onPointerEnter={(x) => x.pointerType === "mouse" && setVivo(e.id)}
                    onPointerLeave={() => setVivo((v) => (v === e.id ? null : v))}
                  >
                    <FotoEstilo e={e} vivo={vivo === e.id} />
                    <span className="pie">
                      <b>{e.nombre}</b>
                      <span className={`chip ${estado.clase} self-start`}>{t(estado.clave)}</span>
                      <small>{t(linea.clave, { fecha: linea.fecha })}</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <details className="vidrio tarjeta" data-mas-opciones>
        <summary className="cursor-pointer font-semibold">{t("est3.mas_opciones")}</summary>
        <div className="mt-4 flex min-w-0 flex-col gap-4">
          <EAnadirEstilo alCambiar={() => void cargar()} />
          {/* F7 (v2): carpetas, publicar y bajar estilos del central. En modo local no pinta nada. */}
          <EEstilosCarpetas />
        </div>
      </details>

      {detalle && (
        <EDetalleEstilo
          key={detalle.id}
          estilo={detalle}
          pistas={pistas}
          alCerrar={() => setAbierto(null)}
          alCambiar={() => void cargar()}
          alBorrar={(nombre) => {
            setAbierto(null);
            setAviso(t("est8.borrado", { nombre }));
            void cargar();
          }}
        />
      )}
    </Pantalla>
  );
}
