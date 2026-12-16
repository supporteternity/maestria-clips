"use client";
// F7 (V2-FR-060): carpetas de estilos como V.estilos de la maqueta v2 (Carpetas a la izquierda; los estilos de la elegida a
// la derecha). Solo en modo central: en local (v1) no pinta nada. Lee GET /api/estilos/carpetas (solo estilos que pasan el
// validador; los rotos van aparte), publica (POST /api/estilos/:id/publicar) si el rol puede y baja los del central
// (POST /api/estilos/sincronizar). Los permisos de los botones salen de puede() en el servidor; la barrera es la RLS.
// C5: la pantalla Estilos pone en la cabecera su botón «Añadir nuevo estilo de edición» (`accion`) y, abierto, su panel
// (`panel`) debajo; `alSaberCentral` le dice si hay central (un fallo cuenta como local, para no perder nada).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, CloudDownload, Folder, FolderOpen, Send } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { useIdioma } from "./Idioma";

interface EstiloMenu {
  id: string;
  nombre: string;
  motor: string;
  carpeta_menu: string;
  origen: "local" | "central";
  publicado_version: number | null;
}
interface Nodo {
  ruta: string;
  nombre: string;
  estilos: EstiloMenu[];
  subcarpetas: Nodo[];
  total: number;
}
interface Datos {
  central: boolean;
  carpetas: Nodo[];
  rotos: { id: string; nombre: string; motivo: string }[];
  puede: { publicar_cliente: boolean; publicar_global: boolean };
}

/** Todas las carpetas en orden (padre y luego sus hijas), con su nivel para sangrarlas. */
function aplanar(nodos: Nodo[], nivel = 0): { nodo: Nodo; nivel: number }[] {
  return nodos.flatMap((n) => [{ nodo: n, nivel }, ...aplanar(n.subcarpetas, nivel + 1)]);
}

export function EEstilosCarpetas({ accion, panel, alSaberCentral }: { accion?: ReactNode; panel?: ReactNode; alSaberCentral?: (central: boolean) => void } = {}) {
  const { t } = useIdioma();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "mal"; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [destinos, setDestinos] = useState<Record<string, string>>({});

  const avisar = useRef(alSaberCentral);
  useEffect(() => {
    avisar.current = alSaberCentral;
  });
  const cargar = useCallback(async () => {
    const r = await llamar<Datos>("/api/estilos/carpetas");
    avisar.current?.(!r.error && r.datos.central === true);
    if (!r.error) setDatos(r.datos);
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const lista = useMemo(() => aplanar(datos?.carpetas ?? []), [datos]);
  if (!datos?.central) return null;
  const actual = lista.find((x) => x.nodo.ruta === elegida)?.nodo ?? lista[0]?.nodo;

  async function sincronizar() {
    setOcupado("sincronizar");
    const r = await llamar<{ bajados: string[]; al_dia: number; quitados: number }>("/api/estilos/sincronizar", { metodo: "POST" });
    setOcupado(null);
    if (r.error) return setAviso({ tipo: "mal", texto: r.error.mensaje });
    setAviso({ tipo: "ok", texto: t("v2.f7.sincronizado", { bajados: r.datos.bajados.length, al_dia: r.datos.al_dia, quitados: r.datos.quitados }) });
    void cargar();
  }

  async function publicar(e: EstiloMenu, ambito: "cliente" | "global") {
    setOcupado(e.id);
    const r = await llamar<{ publicado: { version: number } }>(`/api/estilos/${encodeURIComponent(e.id)}/publicar`, { metodo: "POST", cuerpo: { ambito } });
    setOcupado(null);
    if (r.error) return setAviso({ tipo: "mal", texto: r.error.mensaje });
    setAviso({ tipo: "ok", texto: t("v2.f7.publicado", { nombre: e.nombre, version: r.datos.publicado.version }) });
    void cargar();
  }

  async function mover(e: EstiloMenu) {
    const carpeta = destinos[e.id];
    if (!carpeta) return;
    setOcupado(e.id);
    const r = await llamar<{ estilo: { carpeta_menu: string } }>(`/api/estilos/${encodeURIComponent(e.id)}/carpeta`, { metodo: "PUT", cuerpo: { carpeta } });
    setOcupado(null);
    if (r.error) return setAviso({ tipo: "mal", texto: r.error.mensaje });
    setAviso({ tipo: "ok", texto: t("v2.f7.movido", { nombre: e.nombre, carpeta: r.datos.estilo.carpeta_menu }) });
    void cargar();
  }

  return (
    <section className="flex min-w-0 flex-col gap-3.5" aria-labelledby="f7-titulo">
      <div className="fila">
        <h2 id="f7-titulo" className="text-lg font-semibold">{t("v2.f7.titulo")}</h2>
        <span className="sp" />
        <button type="button" className="btn btn-borde btn-peq" disabled={ocupado !== null} onClick={() => void sincronizar()}>
          <CloudDownload className="i14" aria-hidden="true" />
          {ocupado === "sincronizar" ? t("v2.f7.sincronizando") : t("v2.f7.sincronizar")}
        </button>
        {accion}
      </div>
      <p className="sub">{t("v2.f7.sub")}</p>
      {panel}
      {aviso && (
        <p role={aviso.tipo === "ok" ? "status" : "alert"} className={`aviso-caja ${aviso.tipo === "ok" ? "info" : ""} [overflow-wrap:anywhere]`}>
          {aviso.texto}
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <nav className="vidrio tarjeta" aria-labelledby="f7-carpetas">
          <h3 id="f7-carpetas" className="titulo-seccion mb-2">{t("v2.f7.carpetas")}</h3>
          <ul className="flex flex-col gap-0.5">
            {lista.map(({ nodo, nivel }) => {
              const on = nodo.ruta === actual?.ruta;
              return (
                <li key={nodo.ruta}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setElegida(nodo.ruta)}
                    style={{ paddingLeft: `${10 + nivel * 16}px` }}
                    className={`flex w-full items-center gap-2 rounded-[10px] py-2 pr-2.5 text-left text-[13.5px] ${on ? "bg-[var(--primario-suave)] font-semibold text-[var(--primario)]" : "text-[var(--texto-2)] hover:bg-[var(--primario-suave)]"}`}
                  >
                    {on ? <FolderOpen className="i14" aria-hidden="true" /> : <Folder className="i14" aria-hidden="true" />}
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{nodo.nombre}</span>
                    <span className="tabular-nums text-[12px] text-[var(--texto-3)]">{nodo.total}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="flex min-w-0 flex-col gap-3">
          <h3 className="text-base font-semibold [overflow-wrap:anywhere]">{actual?.ruta}</h3>
          {!actual?.estilos.length ? (
            <p className="vidrio tarjeta vacio">{t("v2.f7.vacia")}</p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
              {actual.estilos.map((e) => (
                <li key={e.id} className="vidrio tarjeta flex flex-col gap-2 !p-3.5">
                  <b className="[overflow-wrap:anywhere]">{e.nombre}</b>
                  <div className="fila !gap-1.5">
                    <span className="chip gris">{t("v2.f7.motor", { motor: e.motor })}</span>
                    <span className="chip ok">
                      <Check className="i14" aria-hidden="true" />
                      {e.origen === "central" ? t("v2.f7.del_central") : t("e.est_validado")}
                    </span>
                    {e.publicado_version !== null && <span className="chip gris">{t("v2.f7.version", { version: e.publicado_version })}</span>}
                  </div>
                  {e.origen === "local" && (
                    <>
                      <div className="fila !gap-2">
                        <label className="sr-only" htmlFor={`f7-mover-${e.id}`}>{t("v2.f7.mover")}</label>
                        <select
                          id={`f7-mover-${e.id}`}
                          className="min-w-0 flex-1"
                          value={destinos[e.id] ?? e.carpeta_menu}
                          onChange={(x) => setDestinos((d) => ({ ...d, [e.id]: x.target.value }))}
                        >
                          {lista.map(({ nodo }) => (
                            <option key={nodo.ruta} value={nodo.ruta}>{nodo.ruta}</option>
                          ))}
                        </select>
                        <button type="button" className="btn btn-borde btn-peq" disabled={ocupado !== null || !destinos[e.id] || destinos[e.id] === e.carpeta_menu} onClick={() => void mover(e)}>
                          {t("v2.f7.mover_aplicar")}
                        </button>
                      </div>
                      <div className="fila !gap-2">
                        {datos.puede.publicar_cliente && (
                          <button type="button" className="btn btn-primario btn-peq" disabled={ocupado !== null} onClick={() => void publicar(e, "cliente")}>
                            <Send className="i14" aria-hidden="true" />
                            {ocupado === e.id ? t("v2.f7.publicando") : t("v2.f7.publicar_cliente")}
                          </button>
                        )}
                        {datos.puede.publicar_global && (
                          <button type="button" className="btn btn-borde btn-peq" disabled={ocupado !== null} onClick={() => void publicar(e, "global")}>
                            {t("v2.f7.publicar_global")}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {datos.rotos.length > 0 && (
            <div className="aviso-caja flex flex-col gap-1" role="group" aria-labelledby="f7-rotos">
              <b id="f7-rotos">{t("v2.f7.rotos_titulo")}</b>
              <ul className="flex flex-col gap-0.5">
                {datos.rotos.map((r) => (
                  <li key={r.id} className="[overflow-wrap:anywhere]">{t("v2.f7.roto", { nombre: r.nombre, motivo: r.motivo })}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
