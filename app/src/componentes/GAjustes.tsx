"use client";
// Pantalla Ajustes (A4): conexiones fuera del onboarding, idioma de los textos generados (FR-008)
// y tope mensual de créditos (FR-012). Nunca se muestra una clave: solo «configurada» y sus 4 últimos caracteres (regla 4).
// P8 (regla 30): créditos usados este mes con GET /api/creditos, con aviso a partir del 80 % del tope.
// E3 (v2): rejilla de V.ajustes de docs/maqueta-v2.html: a la izquierda «Conexiones de tu equipo» (AjConexiones, con
// «Repetir onboarding» al pie); a la derecha «Ajustes globales» o «Mi perfil», y debajo las preferencias de la marca.
import { useEffect, useState } from "react";
import type { Marca } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import { cuerpoAjustes, IDIOMAS_GENERADOS } from "@/lib/configuracion-ui";
import type { ClaveTexto } from "@/i18n/textos";
import { Coins, Save, SlidersHorizontal } from "lucide-react";
import { AvisoFallo } from "./Estados";
import { Esqueleto } from "./Logs";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";
import { AjustesGlobales } from "./AjustesGlobales";
import { AjServidor } from "./AjServidor";
import { AjPerfil } from "./AjPerfil";
import { AjContrasena } from "./AjContrasena";
import { AjConexiones } from "./AjConexiones";
import { AjGanchos } from "./AjGanchos";

/** Etiqueta de campo como `label.et` de la maqueta (12 px, seminegrita, texto-2). */
const ET = "text-[12px] font-semibold text-[var(--texto-2)]";

interface Creditos {
  usados_mes: number;
  tope: number | null;
  porcentaje: number | null;
}

/** «Créditos de este mes: N de T (P %)», o «N créditos este mes (sin tope)», y el aviso a partir del 80 %. */
function CreditosDelMes({ recarga }: { recarga: number }) {
  const { t } = useIdioma();
  const { carga, recargar } = useCarga<Creditos>("/api/creditos");
  useEffect(() => {
    if (recarga) void recargar();
    // Solo al guardar un tope nuevo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recarga]);
  if (carga.cargando) return <Esqueleto filas={1} alto="h-8" />;
  if (carga.fallo) return <AvisoFallo tipo={carga.fallo} reintentar={recargar} />;
  const c = carga.datos!;
  const linea =
    c.tope === null
      ? t("est8.creditos_sin_tope", { n: c.usados_mes })
      : c.tope === 0
        ? t("est8.creditos_linea_tope_cero", { n: c.usados_mes })
        : t("est8.creditos_linea", { n: c.usados_mes, tope: c.tope, p: c.porcentaje ?? 0 });
  const avisar = c.tope !== null && (c.tope === 0 || (c.porcentaje ?? 0) >= 80);
  // Barra `prog` de la maqueta solo con un tope de verdad (> 0): el porcentaje lo da la API.
  const barra = c.tope !== null && c.tope > 0 ? Math.max(0, Math.min(100, c.porcentaje ?? 0)) : null;
  return (
    <div className="flex flex-col gap-2" data-creditos>
      <span className="titulo-seccion flex items-center gap-2"><Coins className="i14" />{t("est8.creditos_titulo")}</span>
      <span className="[overflow-wrap:anywhere]">{linea}</span>
      {barra !== null && (
        <div className={`prog ${avisar ? "aviso" : "ok"} !mt-0`} role="progressbar" aria-label={t("est8.creditos_titulo")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={barra}>
          <i style={{ width: `${barra}%` }} />
        </div>
      )}
      {avisar && <p role="status" className="aviso-caja [overflow-wrap:anywhere]">{t("est8.creditos_aviso")}</p>}
    </div>
  );
}

function Preferencias() {
  const { t } = useIdioma();
  const marca = useCarga<Marca>("/api/marca");
  const [idioma, setIdioma] = useState<string>("neutro");
  const [tope, setTope] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState(false);
  const [recargaCreditos, setRecargaCreditos] = useState(0);

  useEffect(() => {
    if (marca.carga.cargando || !marca.carga.datos) return;
    setIdioma(marca.carga.datos.idioma_textos);
    setTope(marca.carga.datos.tope_creditos_mes === null ? "" : String(marca.carga.datos.tope_creditos_mes));
  }, [marca.carga]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setFallo(null);
    setHecho(false);
    const c = cuerpoAjustes(idioma, tope);
    if (!c.ok) return setFallo(t(c.error === "tope" ? "g.aju_tope_mal" : "g.aju_idioma_mal"));
    setGuardando(true);
    const r = await llamar<Marca>("/api/marca", { metodo: "PUT", cuerpo: c.cuerpo });
    setGuardando(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    setTope(r.datos.tope_creditos_mes === null ? "" : String(r.datos.tope_creditos_mes));
    setHecho(true);
    setRecargaCreditos((n) => n + 1);
  }

  return (
    <div className="vidrio tarjeta">
      <h2 className="mb-3 flex items-center gap-2 text-base font-bold"><SlidersHorizontal />{t("g.aju_preferencias")}</h2>
      {marca.carga.cargando ? (
        <Esqueleto filas={2} />
      ) : marca.carga.fallo ? (
        <AvisoFallo tipo={marca.carga.fallo} reintentar={marca.recargar} />
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(e) => void guardar(e)}>
          <div className="rejilla g2 !gap-3">
          <label className="flex flex-col gap-1.5">
            <span className={ET}>{t("g.aju_idioma")}</span>
            <select value={idioma} onChange={(e) => setIdioma(e.target.value)} aria-describedby="ayuda-idioma">
              {IDIOMAS_GENERADOS.map((i) => (
                <option key={i} value={i}>{t(`g.aju_idioma_${i}` as ClaveTexto)}</option>
              ))}
            </select>
            <span id="ayuda-idioma" className="sub">{t("g.aju_idioma_ayuda")}</span>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={ET}>{t("g.aju_tope")}</span>
            <input value={tope} onChange={(e) => setTope(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={12} aria-describedby="ayuda-tope" />
            <span id="ayuda-tope" className="sub">{t("g.aju_tope_ayuda")}</span>
          </label>
          </div>
          <div className="fila">
            <span className="sp" />
            <button type="submit" className="btn btn-primario" disabled={guardando}><Save />{guardando ? t("g.aju_guardando") : t("g.aju_guardar")}</button>
          </div>
          {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
          {hecho && <p role="status" className="aviso-caja info">{t("g.aju_guardado")}</p>}
        </form>
      )}
      <div className="mt-4 border-t border-[var(--borde)] pt-4">
        <CreditosDelMes recarga={recargaCreditos} />
      </div>
    </div>
  );
}

export function GAjustes() {
  const { t } = useIdioma();
  return (
    <section className="entra flex flex-col gap-4" aria-labelledby="titulo-pantalla">
      <div>
        {/* El título se ve en la cabecera azul: aquí solo para lectores de pantalla. */}
        <h1 id="titulo-pantalla" className="sr-only">{t("g.aju_titulo")}</h1>
        <p className="sub">{t("g.aju_sub")}</p>
      </div>
      {/* Como la maqueta: dos columnas en pantallas anchas. Izquierda, las conexiones; derecha, los ajustes. */}
      <div className="grid items-start gap-4 min-[1100px]:grid-cols-2">
        <AjConexiones />
        <div className="flex min-w-0 flex-col gap-4">
          {/* F5b (v2): «Ajustes globales», solo el superadmin en modo central; si no, no pinta nada. */}
          <AjustesGlobales />
          {/* E4: «Mi perfil», en modo central para quien no tiene Ajustes globales; si no, no pinta nada. */}
          <AjPerfil />
          {/* «Contraseña», en modo central para todos (también el superadmin); si no, no pinta nada. */}
          <AjContrasena />
          <Preferencias />
          {/* Decisión 3.6: «Ganchos que aprenden» y el aspecto del gancho, ajustes de la marca. */}
          <AjGanchos />
        </div>
      </div>
      {/* F1b (A11): Servidor central, solo para el superadmin (la API responde 403 a los demás y no se pinta). */}
      <AjServidor />
    </section>
  );
}
