"use client";
// Panel «Ajustes» en la tarjeta de un estilo copiado (14-dic): tamaño de los subtítulos, gráficos (sí/no, cada cuántos
// segundos y cuál destacar), B-roll (sí/no y cada cuántos segundos) y, D3, D4 y D6 (20-dic), limpiar el ruido de fondo, el montaje y el trazo de los gráficos. GET/PUT /api/estilos/:id/ajustes. Solo piezas y
// clases que ya existen (maqueta-v1). D9 (20-dic): al lado, la vista previa en vivo (<hyperframes-player>) con los ajustes
// aún sin guardar; POST /api/estilos/:id/vista-previa la compone 400 ms después del último cambio.
import { createElement, useEffect, useState } from "react";
import { SlidersHorizontal, Save } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { traducirError } from "@/lib/errores-ui";
import type { ClaveTexto } from "@/i18n/textos";
import { useIdioma } from "./Idioma";
import { ADELANTOS_MS, ANIM_SUBTITULO, EFECTOS_CORTES, ESTILOS_CIERRE, GANCHOS, LIMITES, MUSICA_DESDE, TRAZOS, VERSUS, cuerpoDeAjustes, type EfectosCortes, type MusicaDesde, type Trazo } from "@/lib/ajustes-estilo";

interface Ajustes {
  tam_subtitulos: number;
  graficos: boolean;
  graficos_cada_s: number;
  tipos: string[];
  destacar: string | null;
  broll: boolean;
  broll_cada_s: number;
  limpiar_audio: boolean;
  variar_transiciones: boolean;
  efectos_cortes: EfectosCortes;
  adelanto_ms: number;
  trazo: Trazo;
  anim_subtitulo: string;
  cierre: string;
  con_cierre: boolean;
  gancho: string | null;
  versus: string;
  musica_desde: MusicaDesde;
}

const ET = "text-[12px] font-semibold text-[var(--texto-2)]";
const ESPERA_VISTA_MS = 400;
/** Navegador 21-dic (6): a partir de aquí, «Preparando…» dice que el equipo va cargado. */
const AVISO_CARGADO_MS = 10_000;
/** AV-5: la vista previa no lleva música ni limpieza del ruido (vista_previa.py), así que cambiarlas no la recompone. */
const sinLoQueNoSeVe = ({ musica_desde: _m, limpiar_audio: _l, ...resto }: Record<string, unknown>) => resto;

/** El <hyperframes-player> del repo (motores/comun/vendor), una sola vez por página. */
function cargarPlayer(estiloId: string) {
  if (customElements.get("hyperframes-player") || document.querySelector("script[data-hf-player]")) return;
  const s = document.createElement("script");
  s.src = `/api/estilos/${encodeURIComponent(estiloId)}/vista-previa/hyperframes-player.global.js`;
  s.dataset.hfPlayer = "";
  document.head.appendChild(s);
}

/** `fijo` (front fácil, ficha de un estilo): los ajustes salen ya abiertos, sin botón para plegarlos. */
/** `refresco` sube cuando cambia algo que el panel no lleva pero la vista previa sí (el modo, en EModoEstilo). */
/** `sinMuestra` (EC-4): sin muestra.mp4 la vista previa daría siempre 409; no se pide y se dice directamente. */
export function EAjustesEstilo({ estiloId, fijo = false, refresco = 0, sinMuestra = false }: { estiloId: string; fijo?: boolean; refresco?: number; sinMuestra?: boolean }) {
  const { t, idioma } = useIdioma();
  const [abierto, setAbierto] = useState(fijo);
  const [a, setA] = useState<Ajustes | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState(false);
  const [vista, setVista] = useState<{ url?: string; aviso?: string; preparando?: boolean; cargado?: boolean; lenta?: boolean }>({});
  const [intento, setIntento] = useState(0);
  const pedido = a ? JSON.stringify(sinLoQueNoSeVe(cuerpoDeAjustes(a))) : null;

  useEffect(() => {
    if (!pedido || sinMuestra) return;
    let vigente = true;
    // Navegador 21-dic (7): la petición anterior se cancela al pedir otra, así no queda su 409 «reemplazada» en la consola.
    const corte = new AbortController();
    let cargado: ReturnType<typeof setTimeout> | undefined;
    const reloj = setTimeout(async () => {
      setVista((v) => (v.lenta ? { url: v.url, preparando: true } : { ...v, preparando: true, cargado: false }));
      cargado = setTimeout(() => setVista((v) => ({ ...v, cargado: true })), AVISO_CARGADO_MS);
      const pedir = () => llamar<{ url: string }>(`/api/estilos/${estiloId}/vista-previa`, { metodo: "POST", cuerpo: JSON.parse(pedido), signal: corte.signal });
      let r = await pedir();
      // AV-2: otra pestaña la reemplazó; se pide otra vez, hasta dos, con un respiro entre medias.
      for (let i = 0; i < 2 && vigente && r.error?.codigo === "vista_previa_reemplazada"; i++) {
        await new Promise((listo) => setTimeout(listo, 300 * i));
        if (vigente) r = await pedir();
      }
      if (!vigente) return;
      clearTimeout(cargado);
      // Si sigue igual: la de antes sin aviso; sin una de antes, el aviso, para no quedarse en «Preparando…» para siempre.
      if (r.error?.codigo === "vista_previa_reemplazada") {
        const aviso = traducirError(r.error, idioma).mensaje;
        return setVista((v) => (v.url ? { url: v.url } : { aviso }));
      }
      if (!r.error) {
        cargarPlayer(estiloId);
        return setVista({ url: r.datos.url });
      }
      // Sin muestra no hay reproductor; con un ajuste que no vale se queda la vista previa de antes con el aviso.
      const aviso = r.error.codigo === "sin_muestra" ? t("aj.vista_sin_muestra") : r.error.codigo === "error_red" ? t("app.error_red") : traducirError(r.error, idioma).mensaje;
      setVista((v) => ({ url: r.error.codigo === "sin_muestra" ? undefined : v.url, aviso, lenta: r.error.codigo === "vista_previa_lenta" }));
    }, ESPERA_VISTA_MS);
    return () => {
      vigente = false;
      clearTimeout(reloj);
      clearTimeout(cargado);
      corte.abort();
    };
    // t e idioma no piden otra vista previa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido, estiloId, refresco, sinMuestra, intento]);

  async function cargar() {
    const r = await llamar<{ ajustes: Ajustes }>(`/api/estilos/${estiloId}/ajustes`);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : traducirError(r.error, idioma).mensaje);
    setA(r.datos.ajustes);
  }

  async function abrir() {
    const nuevo = !abierto;
    setAbierto(nuevo);
    setHecho(false);
    if (!nuevo || a) return;
    await cargar();
  }

  useEffect(() => {
    if (fijo) void cargar();
    // Solo al abrir la ficha.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function guardar() {
    if (!a) return;
    setOcupado(true);
    setFallo(null);
    setHecho(false);
    const r = await llamar<{ ajustes: Ajustes }>(`/api/estilos/${estiloId}/ajustes`, { metodo: "PUT", cuerpo: cuerpoDeAjustes(a) });
    setOcupado(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : traducirError(r.error, idioma).mensaje);
    setA(r.datos.ajustes);
    setHecho(true);
  }

  const numeroEn = (campo: "tam_subtitulos" | "graficos_cada_s" | "broll_cada_s", min: number, max: number, paso: number, etiqueta: ClaveTexto, desactivado = false) =>
    a && (
      <label className="flex min-w-0 flex-col gap-1.5">
        <span className={ET}>{t(etiqueta)}</span>
        <input type="number" min={min} max={max} step={paso} value={a[campo]} disabled={desactivado} onChange={(e) => setA({ ...a, [campo]: Number(e.target.value) })} />
      </label>
    );

  const elegir = (campo: "anim_subtitulo" | "cierre" | "gancho" | "versus", valores: readonly string[], etiqueta: ClaveTexto, prefijo: string, desactivado = false) =>
    a && (
      <label className="flex min-w-0 flex-col gap-1.5">
        <span className={ET}>{t(etiqueta)}</span>
        <select value={a[campo] ?? ""} disabled={desactivado} onChange={(e) => setA({ ...a, [campo]: e.target.value })} className="max-w-full">
          {valores.map((x) => (
            <option key={x} value={x}>{t(`${prefijo}.${x}` as ClaveTexto)}</option>
          ))}
        </select>
      </label>
    );

  return (
    <div className="flex flex-col gap-2 text-[13px]" data-ajustes-estilo>
      {!fijo && (
        <button type="button" className="btn btn-borde btn-peq self-start" aria-expanded={abierto} onClick={() => void abrir()}>
          <SlidersHorizontal aria-hidden="true" />
          {abierto ? t("aj.ocultar") : t("aj.ver")}
        </button>
      )}
      {abierto && !a && !fallo && <p className="sub">{t("aj.cargando")}</p>}
      {abierto && a && (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
        <div className="flex min-w-0 flex-col gap-3">
          {numeroEn("tam_subtitulos", ...LIMITES.tam_subtitulos, 2, "aj.tam_subtitulos")}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={a.graficos} onChange={(e) => setA({ ...a, graficos: e.target.checked })} />
            <span>{t("aj.graficos")}</span>
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {numeroEn("graficos_cada_s", 4, 15, 0.5, "aj.graficos_cada_s", !a.graficos)}
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className={ET}>{t("aj.destacar")}</span>
              <select value={a.destacar ?? ""} disabled={!a.graficos} onChange={(e) => setA({ ...a, destacar: e.target.value || null })} className="max-w-full">
                <option value="">{t("aj.destacar_ninguno")}</option>
                {a.tipos.map((x) => (
                  <option key={x} value={x}>{t(`aj.tipo.${x}` as ClaveTexto)}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className={ET}>{t("aj.trazo")}</span>
            <select value={a.trazo} onChange={(e) => setA({ ...a, trazo: e.target.value as Trazo })} className="max-w-full">
              {TRAZOS.map((x) => (
                <option key={x} value={x}>{t(`aj.trazo.${x}` as ClaveTexto)}</option>
              ))}
            </select>
          </label>
          <p className="sub -mt-1">{t("aj.trazo_ayuda")}</p>
          {/* A4 (21-dic): piezas de HyperFrames que se ven en la vista previa de al lado */}
          <span className={ET}>{t("aj.piezas")}</span>
          {/* P6 (22-dic): cierre opcional (cta.activo) */}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={a.con_cierre} onChange={(e) => setA({ ...a, con_cierre: e.target.checked })} />
            <span>{t("aj.con_cierre")}</span>
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {elegir("anim_subtitulo", ANIM_SUBTITULO, "aj.anim_subtitulo", "aj.anim")}
            {elegir("cierre", ESTILOS_CIERRE, "aj.cierre", "aj.cierre", !a.con_cierre)}
            {a.gancho === null ? <p className="sub self-end">{t("aj.gancho_sin")}</p> : elegir("gancho", GANCHOS, "aj.gancho", "aj.gancho")}
            {elegir("versus", VERSUS, "aj.versus", "aj.versus", !a.graficos)}
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={a.broll} onChange={(e) => setA({ ...a, broll: e.target.checked })} />
            <span>{t("aj.broll")}</span>
          </label>
          {numeroEn("broll_cada_s", 3, 20, 0.5, "aj.broll_cada_s", !a.broll)}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={a.limpiar_audio} onChange={(e) => setA({ ...a, limpiar_audio: e.target.checked })} />
            <span>{t("aj.limpiar_audio")}</span>
          </label>
          <p className="sub -mt-1">{t("aj.limpiar_audio_ayuda")}</p>
          <label className="flex flex-col gap-1">
            <span className={ET}>{t("aj.musica_desde")}</span>
            <select value={a.musica_desde} onChange={(e) => setA({ ...a, musica_desde: e.target.value as MusicaDesde })} className="max-w-full">
              {MUSICA_DESDE.map((x) => (
                <option key={x} value={x}>{t(`aj.musica_desde.${x}` as ClaveTexto)}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={a.variar_transiciones} onChange={(e) => setA({ ...a, variar_transiciones: e.target.checked })} />
            <span>{t("aj.variar_transiciones")}</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className={ET}>{t("aj.efectos_cortes")}</span>
            <select value={a.efectos_cortes} onChange={(e) => setA({ ...a, efectos_cortes: e.target.value as EfectosCortes })} className="max-w-full">
              {EFECTOS_CORTES.map((x) => (
                <option key={x} value={x}>{t(`aj.efectos_cortes.${x}` as ClaveTexto)}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={ET}>{t("aj.adelanto_ms")}</span>
            <select value={a.adelanto_ms} onChange={(e) => setA({ ...a, adelanto_ms: Number(e.target.value) })} className="max-w-full">
              {ADELANTOS_MS.map((x) => (
                <option key={x} value={x}>{x} ms</option>
              ))}
            </select>
          </label>
          <p className="sub -mt-1">{t("aj.montaje_ayuda")}</p>
          <p className="sub">{t("aj.ayuda")}</p>
          <button type="button" className="btn btn-primario self-start" disabled={ocupado} onClick={() => void guardar()}>
            <Save aria-hidden="true" />
            {ocupado ? t("aj.guardando") : t("aj.guardar")}
          </button>
        </div>
        <section className="flex min-w-0 flex-col gap-2 md:sticky md:top-0 md:self-start" aria-label={t("aj.vista_titulo")} data-vista-previa>
          <span className={ET}>{t("aj.vista_titulo")}</span>
          {sinMuestra ? (
            <p role="status" className="sub [overflow-wrap:anywhere]">{t("aj.vista_sin_muestra")}</p>
          ) : vista.url ? (
            createElement("hyperframes-player", { key: vista.url, src: vista.url, controls: true, className: "block aspect-[9/16] w-full overflow-hidden rounded-2xl bg-black" })
          ) : (
            !vista.aviso && <div className="grid aspect-[9/16] w-full place-items-center rounded-2xl bg-[var(--fondo-2)] text-center text-[12px] text-[var(--texto-2)]">{t(vista.cargado ? "aj.vista_preparando_cargado" : "aj.vista_preparando")}</div>
          )}
          {vista.url && vista.preparando && <p role="status" className="sub">{t(vista.cargado ? "aj.vista_preparando_cargado" : "aj.vista_preparando")}</p>}
          {vista.aviso && <p role="status" className="sub [overflow-wrap:anywhere]">{vista.aviso}</p>}
          {vista.lenta && (
            <button type="button" className="btn btn-borde btn-peq self-start" onClick={() => setIntento((i) => i + 1)}>
              {t("aj.vista_reintentar")}
            </button>
          )}
          {vista.url && <p className="sub">{t("aj.vista_difiere")}</p>}
        </section>
        </div>
      )}
      {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
      {hecho && <p role="status" className="aviso-caja info">{t("aj.guardado")}</p>}
    </div>
  );
}
