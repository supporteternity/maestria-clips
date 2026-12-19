"use client";
// «Colores de la marca» en Marca (diseño 2026-12-13 estilo-desde-enlace §7): los cuatro colores de reelkit y la letra, en
// GET/PUT /api/marca/branding. Al editar se ponen encima de cualquier estilo; «Usar los de cada estilo» los quita.
// Con el @usuario de la marca (diseño 2026-12-18 §2), que sale en el cierre; vacío, el del carrusel.
// «Sacarlos del logo» (diseño 2026-12-18-colores-exactos-del-logo) abre el modo logo: cada color se elige solo entre los
// del logo, y lo que el logo no da se queda como estaba guardado.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ImageIcon, Palette, Pencil, RotateCcw, Save, Sparkles, TriangleAlert } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { traducirError } from "@/lib/errores-ui";
import { colorValido } from "@/lib/estilo-enlace-ui";
import { handleValido } from "@/lib/carruseles-ui";
import { FUENTES } from "@/lib/replica";
import type { ClaveTexto } from "@/i18n/textos";
import { AvisoFallo } from "./Estados";
import { Esqueleto } from "./Logs";
import { useCarga } from "./useCarga";
import { EVENTO_MARCA_CAMBIADA } from "./GProgresoMarca";
import { EVENTO_LOGO } from "./Cabecera";
import { useIdioma } from "./Idioma";

interface Branding {
  accent: string;
  good: string;
  bad: string;
  ink: string;
  letra?: string | null;
  handle?: string | null;
}
const COLORES = ["accent", "good", "bad", "ink"] as const;
/** Los del estilo de serie, para empezar a elegir. */
const DE_SERIE: Branding = { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D", ink: "#111111", letra: "" };
/** Los de Maestria (botón «Colores de Maestria»): el azul de su estilo y el marino de su logo. */
const MAESTRIA: Branding = { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D", ink: "#001F56", letra: "" };
const ET = "text-[12px] font-semibold text-[var(--texto-2)]";

type Hueco = (typeof COLORES)[number];
interface ColorDelLogo { hex: string; peso: number }
interface DelLogo { sugerido: Record<Hueco, string | null>; paleta: ColorDelLogo[]; logo_ruta: string | null }

/** Lo que da el logo encima de lo que había: los huecos que no da (null) se quedan como estaban. */
export function ponerDelLogo(sugerido: Record<Hueco, string | null>, base: Branding): Branding {
  const f = { ...base, letra: base.letra ?? "" };
  for (const c of COLORES) if (sugerido[c]) f[c] = sugerido[c] as string;
  return f;
}

/** Luminancia relativa (WCAG); la misma cuenta que lib/colores-logo, que no se puede importar aquí (usa ffmpeg). */
function luminancia(c: string): number {
  const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

/** Las muestras de la paleta del logo como botones de opción: solo se puede elegir entre ellas. Patrón ARIA de radio:
 *  una sola parada de Tab por grupo (la elegida o la primera) y las flechas cambian de color. */
export function MuestrasDelLogo({ etiqueta, paleta, valor, elegir }: { etiqueta: string; paleta: ColorDelLogo[]; valor: string; elegir: (hex: string) => void }) {
  const { t } = useIdioma();
  const actual = paleta.findIndex((p) => p.hex.toUpperCase() === valor.toUpperCase());
  function flechas(e: KeyboardEvent<HTMLSpanElement>) {
    const paso = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!paso || !paleta.length) return;
    e.preventDefault();
    const n = (Math.max(actual, 0) + (actual < 0 && paso > 0 ? 0 : paso) + paleta.length) % paleta.length;
    elegir(paleta[n].hex);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[n]?.focus();
  }
  return (
    <span role="radiogroup" aria-label={etiqueta} className="flex flex-wrap gap-2" onKeyDown={flechas}>
      {paleta.map((p, i) => {
        const si = i === actual;
        const nombre = t("g.mar_col_muestra", { hex: p.hex, pct: Math.round(p.peso * 100) });
        return (
          <button
            key={p.hex}
            type="button"
            role="radio"
            aria-checked={si}
            tabIndex={i === Math.max(actual, 0) ? 0 : -1}
            aria-label={nombre}
            title={nombre}
            onClick={() => elegir(p.hex)}
            className={`grid h-11 w-11 flex-none cursor-pointer place-items-center rounded-full border transition-shadow duration-150 ${si ? "border-transparent shadow-[0_0_0_2px_var(--solido),0_0_0_4px_var(--primario)]" : "border-[var(--borde-fuerte)] hover:shadow-[0_0_0_2px_var(--solido),0_0_0_4px_var(--borde-fuerte)]"}`}
            style={{ background: p.hex }}
          >
            {si && <Check aria-hidden="true" size={18} strokeWidth={3} color={luminancia(p.hex) > 0.4 ? "#111111" : "#FFFFFF"} />}
          </button>
        );
      })}
    </span>
  );
}

export function GColoresMarca() {
  const { t, idioma } = useIdioma();
  const carga = useCarga<{ branding: Branding | null }>("/api/marca/branding");
  const [f, setF] = useState<Branding>(DE_SERIE);
  const [tiene, setTiene] = useState(false);
  const [ocupado, setOcupado] = useState<"guardar" | "quitar" | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const [sacando, setSacando] = useState(false);
  /** Modo logo: la paleta del logo. null = edición a mano de siempre. */
  const [logo, setLogo] = useState<{ paleta: ColorDelLogo[]; ruta: string | null } | null>(null);

  /** Cambiar de marca fácil: rellena el formulario (no guarda) con los colores de Maestria. */
  function rellenar(b: Branding, aviso: ClaveTexto) {
    setLogo(null);
    setF({ ...f, ...b, letra: b.letra ?? "" }); // el @usuario que ya hay se queda
    setFallo(null);
    setHecho(t(aviso));
  }

  async function sacarDelLogo() {
    setSacando(true);
    setFallo(null);
    setHecho(null);
    const r = await llamar<DelLogo & { sin_logo?: boolean }>("/api/marca/branding/desde-logo", { metodo: "POST", cuerpo: {} });
    setSacando(false);
    // Si no sale una paleta nueva, no se deja la de antes (puede ser la de un logo que ya no está).
    if (r.error || r.datos.sin_logo || !r.datos.paleta.length) setLogo(null);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : traducirError(r.error, idioma).mensaje);
    const { sugerido, paleta } = r.datos;
    // Sin logo propio no hay colores que sacar (los de Maestria tienen su propio botón).
    if (r.datos.sin_logo) return setHecho(t("g.mar_col_sube"));
    if (!paleta.length) return setFallo(t("g.mar_col_sin"));
    const guardado = carga.carga.cargando || carga.carga.fallo ? null : carga.carga.datos.branding;
    setF(ponerDelLogo(sugerido, { ...(guardado ?? DE_SERIE), letra: f.letra, handle: f.handle }));
    setLogo({ paleta, ruta: r.datos.logo_ruta });
    setHecho(t("g.mar_col_hecho"));
  }

  // Si se sube o quita el logo con el modo logo abierto (EVENTO_LOGO, lo emite la tarjeta Logo), la paleta se vuelve a
  // pedir: si no, se podrían guardar colores del logo anterior. EVENTO_LOGO también llega al guardar el Perfil, así que
  // solo se pide si el logo es otro (cada subida tiene ruta nueva); si no, se perderían los colores aún sin guardar.
  // El ref lleva siempre la versión del último render.
  const alCambiarLogo = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    alCambiarLogo.current = async () => {
      if (!logo) return;
      const m = await llamar<{ logo_ruta: string | null }>("/api/marca");
      if (m.error || m.datos.logo_ruta !== logo.ruta) void sacarDelLogo();
    };
  });
  useEffect(() => {
    const f = () => void alCambiarLogo.current();
    window.addEventListener(EVENTO_LOGO, f);
    return () => window.removeEventListener(EVENTO_LOGO, f);
  }, []);

  useEffect(() => {
    if (carga.carga.cargando || carga.carga.fallo) return;
    const b = carga.carga.datos.branding;
    setTiene(!!b);
    setF(b ? { ...b, letra: b.letra ?? "", handle: b.handle ?? "" } : DE_SERIE);
  }, [carga.carga]);

  async function enviar(branding: Branding | null, accion: "guardar" | "quitar") {
    setFallo(null);
    setHecho(null);
    setOcupado(accion);
    const r = await llamar<{ branding: Branding | null }>("/api/marca/branding", { metodo: "PUT", cuerpo: { branding } });
    setOcupado(null);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : traducirError(r.error, idioma).mensaje);
    setTiene(!!r.datos.branding);
    if (!r.datos.branding) { setF(DE_SERIE); setLogo(null); }
    setHecho(t(accion === "guardar" ? "brand.guardado" : "brand.quitado"));
    window.dispatchEvent(new Event(EVENTO_MARCA_CAMBIADA));
  }

  const handleMal = !!f.handle?.trim() && !handleValido(f.handle);
  const validos = COLORES.every((c) => colorValido(f[c])) && !handleMal;
  return (
    <div id="marca-colores" className="vidrio tarjeta scroll-mt-4" data-colores-marca>
      <h2 className="titulo-seccion flex items-center gap-2"><Palette aria-hidden="true" />{t("brand.titulo")}</h2>
      <p className="sub mt-2">{t("brand.sub")}</p>
      {carga.carga.cargando ? (
        <div className="mt-3"><Esqueleto filas={2} alto="h-12" /></div>
      ) : carga.carga.fallo ? (
        <AvisoFallo tipo={carga.carga.fallo} reintentar={carga.recargar} />
      ) : (
        <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void enviar({ ...f, letra: f.letra?.trim() || null, handle: f.handle?.trim() || null }, "guardar"); }}>
          {!tiene && <p className="sub">{t("brand.sin")}</p>}
          <div className="flex flex-wrap gap-2" data-branding-atajos>
            <button type="button" className="btn btn-borde" disabled={ocupado !== null || sacando} onClick={() => rellenar(MAESTRIA, "brand.maestria_hecho")}>
              <Sparkles aria-hidden="true" />
              {t("brand.maestria")}
            </button>
            <button type="button" className="btn btn-borde" disabled={ocupado !== null || sacando} onClick={() => void sacarDelLogo()}>
              <ImageIcon aria-hidden="true" />
              {sacando ? t("brand.del_logo_sacando") : t("brand.del_logo")}
            </button>
          </div>
          {logo && (
            <div className="flex flex-col gap-1.5" data-paleta-logo>
              <span className={ET}>{t("g.mar_col_paleta")}</span>
              <span className="flex h-3 overflow-hidden rounded-full border border-[var(--borde)]">
                {logo.paleta.map((p) => (
                  <span key={p.hex} title={t("g.mar_col_muestra", { hex: p.hex, pct: Math.round(p.peso * 100) })} style={{ background: p.hex, flexGrow: Math.max(p.peso, 0.04) }} />
                ))}
              </span>
            </div>
          )}
          {logo ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {COLORES.map((c) => {
                const etiqueta = t(`brand.${c}` as ClaveTexto);
                const fuera = !logo.paleta.some((p) => p.hex.toUpperCase() === f[c].toUpperCase());
                return (
                  <div key={c} className="flex min-w-0 flex-col gap-1.5">
                    <span className={ET}>{etiqueta}</span>
                    <MuestrasDelLogo etiqueta={etiqueta} paleta={logo.paleta} valor={f[c]} elegir={(hex) => setF({ ...f, [c]: hex })} />
                    {fuera && (
                      <span className="sub flex items-center gap-1.5">
                        <span aria-hidden="true" className="inline-block h-3.5 w-3.5 flex-none rounded-full border border-[var(--borde-fuerte)]" style={{ background: colorValido(f[c]) ? f[c] : "transparent" }} />
                        {t("g.mar_col_no_en_logo")}
                      </span>
                    )}
                    {c === "accent" && colorValido(f.accent) && luminancia(f.accent) < 0.12 && (
                      <span className="sub flex items-center gap-1.5"><TriangleAlert aria-hidden="true" size={14} className="flex-none" />{t("g.mar_col_oscuro")}</span>
                    )}
                  </div>
                );
              })}
              <div className="sm:col-span-2">
                <button type="button" className="btn btn-borde" onClick={() => setLogo(null)}>
                  <Pencil aria-hidden="true" />
                  {t("g.mar_col_a_mano")}
                </button>
              </div>
            </div>
          ) : (
          <div className="grid grid-cols-2 gap-3">
            {COLORES.map((c) => (
              <label key={c} className="flex min-w-0 flex-col gap-1.5">
                <span className={ET}>{t(`brand.${c}` as ClaveTexto)}</span>
                <span className="flex items-center gap-2">
                  <input type="color" value={colorValido(f[c]) ? f[c] : "#000000"} onChange={(e) => setF({ ...f, [c]: e.target.value.toUpperCase() })} className="!h-10 !w-12 flex-none cursor-pointer !p-1" aria-label={t(`brand.${c}` as ClaveTexto)} />
                  <input value={f[c]} onChange={(e) => setF({ ...f, [c]: e.target.value.trim() })} className="!w-auto min-w-0 flex-1 font-mono" aria-label={`${t(`brand.${c}` as ClaveTexto)} (#rrggbb)`} aria-invalid={!colorValido(f[c]) || undefined} />
                </span>
              </label>
            ))}
          </div>
          )}
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className={ET}>{t("brand.letra")}</span>
            <select value={f.letra ?? ""} onChange={(e) => setF({ ...f, letra: e.target.value })} className="max-w-full" aria-describedby="brand-letra-ayuda">
              <option value="">{t("brand.letra_estilo")}</option>
              {FUENTES.map((x) => (
                <option key={x} value={x}>{x}</option>
              ))}
            </select>
            <span id="brand-letra-ayuda" className="sub">{t("brand.letra_ayuda")}</span>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className={ET}>{t("brand.handle")}</span>
            <input value={f.handle ?? ""} onChange={(e) => setF({ ...f, handle: e.target.value })} placeholder="@tumarca" autoComplete="off" spellCheck={false} maxLength={31} className="max-w-full" aria-invalid={handleMal || undefined} aria-describedby="brand-handle-ayuda" />
            <span id="brand-handle-ayuda" className={handleMal ? "aviso-caja" : "sub"}>{t(handleMal ? "brand.handle_mal" : "brand.handle_ayuda")}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primario" disabled={!validos || ocupado !== null}>
              <Save aria-hidden="true" />
              {ocupado === "guardar" ? t("brand.guardando") : t("brand.guardar")}
            </button>
            {tiene && (
              <button type="button" className="btn btn-borde" disabled={ocupado !== null} onClick={() => void enviar(null, "quitar")}>
                <RotateCcw aria-hidden="true" />
                {t("brand.quitar")}
              </button>
            )}
          </div>
          {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
          {hecho && <p role="status" className="aviso-caja info">{hecho}</p>}
        </form>
      )}
    </div>
  );
}
