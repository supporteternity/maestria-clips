"use client";
// F7 (V2-FR-060): carpetas de estilos como V.estilos de la maqueta v2 (Carpetas a la izquierda; los estilos de la elegida a
// la derecha). Solo en modo central: en local (v1) no pinta nada. Lee GET /api/estilos/carpetas (solo estilos que pasan el
// validador; los rotos van aparte), publica (POST /api/estilos/:id/publicar) si el rol puede y baja los del central
// (POST /api/estilos/sincronizar). Los permisos de los botones salen de puede() en el servidor; la barrera es la RLS.
// C5: la pantalla Estilos pone en la cabecera su botón «Añadir nuevo estilo de edición» (`accion`) y, abierto, su panel
// (`panel`) debajo; `alSaberCentral` le dice si hay central (un fallo cuenta como local, para no perder nada).
// T1: «+ Nueva carpeta» como en la maqueta (al final del desplegable de carpetas): `ElegirCarpeta` sirve para mover un
// estilo y para crearlo (EAnadirEstilo, EEstiloEnlace, con `useCarpetasDeEstilos`). La carpeta nueva existe en cuanto un
// estilo entra en ella (no hay tabla de carpetas: sale del carpeta_menu de los estilos).
// S2 (auditoría 16-dic §6): bloque «Motores» de la maqueta bajo las carpetas, solo lectura: los motores de motores/ con su
// para qué (una prueba vigila que la lista sea la de las carpetas con ejecutar.py).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, CloudDownload, Cog, Folder, FolderOpen, Send } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { AvisoFallo, falloAvisable, type Fallo } from "./Estados";
import { carpetaElegida, rutasDeCarpetas, NUEVA_CARPETA } from "@/lib/estilos-carpetas";
import { useIdioma } from "./Idioma";

/** Los motores que trae la app (carpetas de motores/ con ejecutar.py), en el orden del trabajo. */
export const MOTORES_DE_LA_APP = ["transcribir", "recortar", "reelkit", "versiones", "huella", "limpiar", "descargar", "carrusel", "fijado_youtube", "objeto3d", "parecido", "analisis_reel", "estilo_local"] as const;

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

/** Lo elegido en un desplegable de carpetas: una de la lista o NUEVA_CARPETA con el texto escrito. */
export interface EleccionCarpeta {
  seleccion: string;
  nueva: string;
}

/** Carpetas del menú para elegir al crear un estilo: null mientras se leen; `central` falso (o un fallo) = no se elige. */
export function useCarpetasDeEstilos(): { central: boolean; rutas: string[] } | null {
  const [datos, setDatos] = useState<{ central: boolean; rutas: string[] } | null>(null);
  useEffect(() => {
    let vivo = true;
    void llamar<Datos>("/api/estilos/carpetas").then((r) => {
      if (vivo) setDatos(r.error ? { central: false, rutas: [] } : { central: r.datos.central === true, rutas: rutasDeCarpetas(r.datos.carpetas) });
    });
    return () => {
      vivo = false;
    };
  }, []);
  return datos;
}

/** Desplegable de carpetas con «+ Nueva carpeta» al final; con ella, un campo para escribir la ruta (con «/» para subcarpetas). */
export function ElegirCarpeta({ id, rutas, valor, alCambiar, etiqueta = "visible", disabled }: { id: string; rutas: string[]; valor: EleccionCarpeta; alCambiar: (v: EleccionCarpeta) => void; etiqueta?: "visible" | "oculta"; disabled?: boolean }) {
  const { t } = useIdioma();
  const opciones = rutas.includes(valor.seleccion) || valor.seleccion === NUEVA_CARPETA ? rutas : [...rutas, valor.seleccion];
  const esNueva = valor.seleccion === NUEVA_CARPETA;
  const mal = esNueva && valor.nueva.trim() !== "" && !carpetaElegida(NUEVA_CARPETA, valor.nueva);
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <label className={etiqueta === "visible" ? "et" : "sr-only"} htmlFor={id}>{etiqueta === "visible" ? t("v2.f7.carpeta") : t("v2.f7.mover")}</label>
      <select id={id} className="min-w-0" value={valor.seleccion} disabled={disabled} onChange={(x) => alCambiar({ seleccion: x.target.value, nueva: valor.nueva })}>
        {opciones.map((r) => (
          <option key={r} value={r}>{r}</option>
        ))}
        <option value={NUEVA_CARPETA}>{t("v2.f7.nueva")}</option>
      </select>
      {esNueva && (
        <>
          <label className={etiqueta === "visible" ? "et" : "sr-only"} htmlFor={`${id}-nueva`}>{t("v2.f7.nueva_nombre")}</label>
          <input
            id={`${id}-nueva`}
            className={etiqueta === "visible" ? "" : "mt-2"}
            value={valor.nueva}
            maxLength={130}
            autoComplete="off"
            disabled={disabled}
            aria-invalid={mal || undefined}
            aria-describedby={`${id}-nueva-ayuda`}
            placeholder={t("v2.f7.nueva_nombre")}
            onChange={(x) => alCambiar({ seleccion: NUEVA_CARPETA, nueva: x.target.value })}
          />
          <p id={`${id}-nueva-ayuda`} className="sub mt-1" role={mal ? "alert" : undefined}>{mal ? t("v2.f7.nueva_mal") : t("v2.f7.nueva_ayuda")}</p>
        </>
      )}
    </div>
  );
}

export function EEstilosCarpetas({ accion, panel, alSaberCentral }: { accion?: ReactNode; panel?: ReactNode; alSaberCentral?: (central: boolean) => void } = {}) {
  const { t } = useIdioma();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  // U1: tras bajar, además del resumen, los que llegaron rotos y los que fallaron, cada uno con su motivo.
  const [aviso, setAviso] = useState<{ tipo: "ok" | "mal"; texto: string; listas?: { titulo: string; lineas: string[] }[] } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [destinos, setDestinos] = useState<Record<string, EleccionCarpeta>>({});

  const avisar = useRef(alSaberCentral);
  useEffect(() => {
    avisar.current = alSaberCentral;
  });
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const cargar = useCallback(async () => {
    const r = await llamar<Datos>("/api/estilos/carpetas");
    avisar.current?.(!r.error && r.datos.central === true);
    setFallo(r.error ? falloAvisable(r.estado) : null);
    if (!r.error) setDatos(r.datos);
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const lista = useMemo(() => aplanar(datos?.carpetas ?? []), [datos]);
  if (fallo) return <AvisoFallo tipo={fallo} reintentar={() => void cargar()} />;
  if (!datos?.central) return null;
  const actual = lista.find((x) => x.nodo.ruta === elegida)?.nodo ?? lista[0]?.nodo;

  async function sincronizar() {
    setOcupado("sincronizar");
    const r = await llamar<{ bajados: string[]; al_dia: number; quitados: number; rotos?: { nombre: string; motivos: string[] }[]; fallidos?: { nombre: string; motivo: string }[] }>(
      "/api/estilos/sincronizar",
      { metodo: "POST" },
    );
    setOcupado(null);
    if (r.error) return setAviso({ tipo: "mal", texto: r.error.mensaje });
    const rotos = (r.datos.rotos ?? []).map((x) => t("v2.f7.roto", { nombre: x.nombre, motivo: x.motivos.join(" ") }));
    const fallidos = (r.datos.fallidos ?? []).map((x) => t("v2.f7.roto", { nombre: x.nombre, motivo: x.motivo }));
    const listas = [
      ...(rotos.length ? [{ titulo: t("v2.f7.sinc_rotos"), lineas: rotos }] : []),
      ...(fallidos.length ? [{ titulo: t("v2.f7.sinc_fallidos"), lineas: fallidos }] : []),
    ];
    setAviso({ tipo: "ok", texto: t("v2.f7.sincronizado", { bajados: r.datos.bajados.length, al_dia: r.datos.al_dia, quitados: r.datos.quitados }), ...(listas.length ? { listas } : {}) });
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

  const destino = (e: EstiloMenu) => (destinos[e.id] ? carpetaElegida(destinos[e.id].seleccion, destinos[e.id].nueva) : null);

  async function mover(e: EstiloMenu) {
    const carpeta = destino(e);
    if (!carpeta) return;
    setOcupado(e.id);
    const r = await llamar<{ estilo: { carpeta_menu: string } }>(`/api/estilos/${encodeURIComponent(e.id)}/carpeta`, { metodo: "PUT", cuerpo: { carpeta } });
    setOcupado(null);
    if (r.error) return setAviso({ tipo: "mal", texto: r.error.mensaje });
    setAviso({ tipo: "ok", texto: t("v2.f7.movido", { nombre: e.nombre, carpeta: r.datos.estilo.carpeta_menu }) });
    setDestinos(({ [e.id]: _hecho, ...resto }) => resto);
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
        <div role={aviso.tipo === "ok" ? "status" : "alert"} className={`aviso-caja ${aviso.tipo === "ok" && !aviso.listas ? "info" : ""} flex flex-col gap-1 [overflow-wrap:anywhere]`}>
          <p>{aviso.texto}</p>
          {aviso.listas?.map((l) => (
            <div key={l.titulo}>
              <b>{l.titulo}</b>
              <ul className="flex flex-col gap-0.5">
                {l.lineas.map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            </div>
          ))}
        </div>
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
          <div role="group" aria-labelledby="f7-motores" className="mt-4">
            <h3 id="f7-motores" className="titulo-seccion mb-1.5">{t("v2.f7.motores")}</h3>
            <p className="sub mb-1.5 text-[12px]">{t("v2.f7.motores_sub")}</p>
            <ul className="flex flex-col gap-1.5">
              {MOTORES_DE_LA_APP.map((m) => (
                <li key={m} className="flex items-start gap-2 px-2.5 py-1 text-[13px]">
                  <Cog className="i14 mt-0.5 shrink-0 text-[var(--texto-3)]" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="font-medium text-[var(--texto-2)]">{m}</span>
                    <span className="block text-[12px] text-[var(--texto-3)]">{t(`v2.f7.motor_${m}`)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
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
                      <div className="fila !items-start !gap-2">
                        <ElegirCarpeta
                          id={`f7-mover-${e.id}`}
                          etiqueta="oculta"
                          rutas={lista.map(({ nodo }) => nodo.ruta)}
                          valor={destinos[e.id] ?? { seleccion: e.carpeta_menu, nueva: "" }}
                          alCambiar={(v) => setDestinos((d) => ({ ...d, [e.id]: v }))}
                        />
                        <button type="button" className="btn btn-borde btn-peq" disabled={ocupado !== null || !destino(e) || destino(e) === e.carpeta_menu} onClick={() => void mover(e)}>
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
