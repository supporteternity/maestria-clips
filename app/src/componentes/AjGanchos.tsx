"use client";
// Ajustes → «Ganchos que aprenden» (decisión 3.6; diseño 2026-12-16-ganchos-que-aprenden §6): el interruptor, el tope
// diario de llamadas a Claude y el aspecto del gancho quemado (PUT /api/marca), y lo que verá Claude según GET
// /api/ganchos/aprenden: cuántos ganchos hay medidos a 24 h, los mejores, los peores y la media por origen. Solo lee y
// guarda ajustes: no llama a Claude.
import { useEffect, useState } from "react";
import { Save, Sparkles } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { ClaveTexto } from "@/i18n/textos";
import { AvisoFallo } from "./Estados";
import { Esqueleto } from "./Logs";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";

const ET = "text-[12px] font-semibold text-[var(--texto-2)]";
const TOPE_MAXIMO = 200;

interface Medido {
  gancho: string;
  vistas_24h: number;
  tipo: string | null;
}
interface DatosGanchos {
  ganchos_ia: boolean;
  claude_tope_dia: number;
  gancho_aspecto: "maestria" | "classic";
  llamadas_hoy: number;
  quedan_hoy: number;
  medidos: number;
  minimo: number;
  mejores: Medido[];
  peores: Medido[];
  por_origen: { origen: string; medidos: number; media_vistas_24h: number }[];
}

/** El tope del campo: entero de 0 a 200, o null si no vale. */
export function topeDiario(texto: string): number | null {
  const limpio = texto.trim();
  if (!/^\d+$/.test(limpio)) return null;
  const n = Number(limpio);
  return n <= TOPE_MAXIMO ? n : null;
}

export function AjGanchos() {
  const { t, idioma } = useIdioma();
  const { carga, recargar } = useCarga<DatosGanchos>("/api/ganchos/aprenden");
  const [activo, setActivo] = useState(false);
  const [tope, setTope] = useState("20");
  const [aspecto, setAspecto] = useState<"maestria" | "classic">("maestria");
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState(false);

  useEffect(() => {
    if (carga.cargando || !carga.datos) return;
    setActivo(carga.datos.ganchos_ia);
    setTope(String(carga.datos.claude_tope_dia));
    setAspecto(carga.datos.gancho_aspecto);
  }, [carga]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setFallo(null);
    setHecho(false);
    const n = topeDiario(tope);
    if (n === null) return setFallo(t("v2.gan.tope_mal"));
    setGuardando(true);
    const r = await llamar("/api/marca", { metodo: "PUT", cuerpo: { ganchos_ia: activo, claude_tope_dia: n, gancho_aspecto: aspecto } });
    setGuardando(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    setHecho(true);
  }

  const miles = (n: number) => n.toLocaleString(idioma === "en" ? "en-US" : "es-ES");
  const lista = (titulo: ClaveTexto, filas: Medido[]) =>
    filas.length > 0 && (
      <div className="min-w-0">
        <h3 className={ET}>{t(titulo)}</h3>
        <ul className="mt-1 flex flex-col gap-1 text-sm">
          {filas.map((m) => (
            <li key={m.gancho} className="flex gap-2">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{m.gancho}</span>
              <span className="sub shrink-0">{t("v2.gan.vistas", { n: miles(m.vistas_24h) })}</span>
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <div className="vidrio tarjeta">
      <h2 className="mb-1 flex items-center gap-2 text-base font-bold"><Sparkles />{t("v2.gan.titulo")}</h2>
      <p className="sub mb-3">{t("v2.gan.sub")}</p>
      {carga.cargando ? (
        <Esqueleto filas={2} />
      ) : carga.fallo ? (
        <AvisoFallo tipo={carga.fallo} reintentar={recargar} />
      ) : (
        <>
          <form className="flex flex-col gap-3" onSubmit={(e) => void guardar(e)}>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input id="gan-activar" type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
              {t("v2.gan.activar")}
            </label>
            <div className="rejilla g2 !gap-3">
              <label className="flex flex-col gap-1.5">
                <span className={ET}>{t("v2.gan.tope")}</span>
                <input id="gan-tope" value={tope} onChange={(e) => setTope(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={4} aria-describedby="ayuda-gan-tope" />
                <span id="ayuda-gan-tope" className="sub">{t("v2.gan.tope_ayuda")}</span>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={ET}>{t("v2.gan.aspecto")}</span>
                <select id="gan-aspecto" value={aspecto} onChange={(e) => setAspecto(e.target.value as "maestria" | "classic")}>
                  <option value="maestria">{t("v2.gan.aspecto_maestria")}</option>
                  <option value="classic">{t("v2.gan.aspecto_classic")}</option>
                </select>
              </label>
            </div>
            <div className="fila">
              <span className="sub">{t("v2.gan.hoy", { usadas: carga.datos.llamadas_hoy, tope: carga.datos.claude_tope_dia })}</span>
              <span className="sp" />
              <button type="submit" className="btn btn-primario" disabled={guardando}><Save />{guardando ? t("g.aju_guardando") : t("v2.gan.guardar")}</button>
            </div>
            {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
            {hecho && <p role="status" className="aviso-caja info">{t("g.aju_guardado")}</p>}
          </form>
          <div className="mt-4 flex flex-col gap-3 border-t border-[var(--borde)] pt-4">
            <p className="text-sm">
              {carga.datos.mejores.length ? t("v2.gan.medidos", { n: carga.datos.medidos }) : t("v2.gan.sin_medidos", { minimo: carga.datos.minimo })}
            </p>
            <div className="rejilla g2 !gap-3">
              {lista("v2.gan.mejores", carga.datos.mejores)}
              {lista("v2.gan.peores", carga.datos.peores)}
            </div>
            {carga.datos.por_origen.length > 0 && (
              <div>
                <h3 className={ET}>{t("v2.gan.por_origen")}</h3>
                <ul className="mt-1 flex flex-col gap-1 text-sm">
                  {carga.datos.por_origen.map((o) => (
                    <li key={o.origen} className="flex gap-2">
                      <span className="chip">{t(`v2.gan.origen_${o.origen}` as ClaveTexto)}</span>
                      <span className="sub">{t("v2.gan.media", { media: miles(o.media_vistas_24h), n: o.medidos })}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Debajo de «Crear las 5 versiones» (diseño §6): con el interruptor encendido, qué hará Claude y cuántas llamadas quedan hoy. */
export function AvisoGanchosVersiones() {
  const { t } = useIdioma();
  const { carga } = useCarga<DatosGanchos>("/api/ganchos/aprenden");
  if (carga.cargando || !carga.datos || !carga.datos.ganchos_ia) return null;
  const d = carga.datos;
  const texto =
    d.quedan_hoy <= 0
      ? t("v2.gan.aviso_tope")
      : d.mejores.length
        ? t("v2.gan.aviso_con", { n: d.medidos, quedan: d.quedan_hoy })
        : t("v2.gan.aviso_sin", { minimo: d.minimo, quedan: d.quedan_hoy });
  return <p className="sub mt-2">{texto}</p>;
}
