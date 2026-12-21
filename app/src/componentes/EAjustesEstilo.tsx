"use client";
// Panel «Ajustes» en la tarjeta de un estilo copiado (14-dic): tamaño de los subtítulos, gráficos (sí/no, cada cuántos
// segundos y cuál destacar), B-roll (sí/no y cada cuántos segundos) y, D3 y D4 (20-dic), limpiar el ruido de fondo y el montaje. GET/PUT /api/estilos/:id/ajustes. Solo piezas y
// clases que ya existen (maqueta-v1).
import { useEffect, useState } from "react";
import { SlidersHorizontal, Save } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { traducirError } from "@/lib/errores-ui";
import type { ClaveTexto } from "@/i18n/textos";
import { useIdioma } from "./Idioma";
import { ADELANTOS_MS, EFECTOS_CORTES, type EfectosCortes } from "@/lib/ajustes-estilo";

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
}

const ET = "text-[12px] font-semibold text-[var(--texto-2)]";

/** `fijo` (front fácil, ficha de un estilo): los ajustes salen ya abiertos, sin botón para plegarlos. */
export function EAjustesEstilo({ estiloId, fijo = false }: { estiloId: string; fijo?: boolean }) {
  const { t, idioma } = useIdioma();
  const [abierto, setAbierto] = useState(fijo);
  const [a, setA] = useState<Ajustes | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState(false);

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
    const { tam_subtitulos, graficos, graficos_cada_s, destacar, broll, broll_cada_s, limpiar_audio, variar_transiciones, efectos_cortes, adelanto_ms } = a;
    const r = await llamar<{ ajustes: Ajustes }>(`/api/estilos/${estiloId}/ajustes`, { metodo: "PUT", cuerpo: { tam_subtitulos, graficos, graficos_cada_s, destacar, broll, broll_cada_s, limpiar_audio, variar_transiciones, efectos_cortes, adelanto_ms } });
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
        <div className="flex flex-col gap-3">
          {numeroEn("tam_subtitulos", 40, 140, 2, "aj.tam_subtitulos")}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={a.graficos} onChange={(e) => setA({ ...a, graficos: e.target.checked })} />
            <span>{t("aj.graficos")}</span>
          </label>
          <div className="grid grid-cols-2 gap-3">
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
      )}
      {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
      {hecho && <p role="status" className="aviso-caja info">{t("aj.guardado")}</p>}
    </div>
  );
}
