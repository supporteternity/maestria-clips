"use client";
// Competencia visual (diseño 2026-12-18 §1.2–1.4 y §1.9): cuentas vigiladas. Alta con red y enlace del perfil, «Buscar
// virales» con la caja de gasto, seguimiento del trabajo en la tarjeta, fallos con Reintentar y «Dejar de vigilar».
import { useState } from "react";
import Link from "next/link";
import { MoreHorizontal, Radar, Search, X } from "lucide-react";
import type { VistaPrevia } from "@/contratos/tipos";
import type { ResultadoBusqueda } from "@/lib/competencia";
import { llamar } from "@/lib/llamar";
import { avisosIdioma } from "@/lib/publicar-ui";
import { localDe, numero } from "@/lib/formato-graficos";
import { errorDeResultado, normalizarUsuario, PAGINAS_POR_BUSQUEDA, usuarioValido } from "@/lib/pantallas-b";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import { AvisoFallo } from "./Estados";
import { EsqueletoFilas } from "./PBiblioteca";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";
import { enfocarAlMontar } from "./useVentanaModal";
import { BotonReintentar, useFalloRed } from "./Conexion";
import { CConfirmarGasto } from "./CConfirmarGasto";
import { SeguirTrabajo } from "./SeguirTrabajo";

type Red = "instagram" | "tiktok";
interface Cuenta { id: string; red: Red; usuario: string; ultima_busqueda_en: string | null; virales: number; media_vistas?: number | null }
type Previa = Omit<VistaPrevia, "coste_creditos"> & { coste_creditos: number; requiere_confirmacion_extra: boolean; avisos_en?: string[]; fotos_max: number; coste_estimado: number; quedan?: number | null };
interface Aviso { mal: boolean; texto: string; reintentar: boolean }

/** «hace 2 días» / «2 days ago»: minutos, horas o días según lo lejos que quede. */
function haceCuanto(iso: string, idioma: string): string {
  const s = (Date.parse(iso) - Date.now()) / 1000;
  const f = new Intl.RelativeTimeFormat(localDe(idioma), { numeric: "always" });
  const a = Math.abs(s);
  if (a < 60) return new Intl.RelativeTimeFormat(localDe(idioma), { numeric: "auto" }).format(0, "second"); // «ahora», no «hace 0 minutos»
  if (a < 3600) return f.format(Math.round(s / 60), "minute");
  if (a < 86_400) return f.format(Math.round(s / 3600), "hour");
  return f.format(Math.round(s / 86_400), "day");
}

const MarcaRed = ({ red }: { red: Red }) => (
  <span className={`red ${red === "tiktok" ? "tt" : "ig"} flex-none`} aria-hidden="true">{red === "tiktok" ? "TT" : "IG"}</span>
);

export function CCuentas({ alCambiar }: { alCambiar?: () => void }) {
  const { t, idioma } = useIdioma();
  const cuentas = useCarga<{ competencia: Cuenta[] }>("/api/competencia");
  const falloRed = useFalloRed();
  const [abierto, setAbierto] = useState(false);
  const [red, setRed] = useState<Red>("instagram");
  const [texto, setTexto] = useState("");
  const [errorAlta, setErrorAlta] = useState<string | null>(null);
  const [anadiendo, setAnadiendo] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [borrar, setBorrar] = useState<Cuenta | null>(null);
  const [preparando, setPreparando] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<{ cuenta: Cuenta; previa: Previa } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [trabajos, setTrabajos] = useState<Record<string, string>>({});
  const [avisos, setAvisos] = useState<Record<string, Aviso>>({});
  const [sinClave, setSinClave] = useState(false);
  const n = (x: number) => numero(x, idioma);
  const avisar = (id: string, a: Aviso | null) => setAvisos((p) => { const q = { ...p }; if (a) q[id] = a; else delete q[id]; return q; });
  const cambio = () => { cuentas.recargar(); alCambiar?.(); };

  const valido = usuarioValido(texto, red);
  async function anadir(ev: React.FormEvent) {
    ev.preventDefault();
    if (!valido) return;
    setAnadiendo(true);
    setErrorAlta(null);
    const r = await llamar("/api/competencia", { metodo: "POST", cuerpo: { red, usuario: normalizarUsuario(texto) } });
    setAnadiendo(false);
    if (r.error) return setErrorAlta(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    setTexto("");
    setAbierto(false);
    cambio();
  }

  async function vistaPrevia(c: Cuenta) {
    avisar(c.id, null);
    setPreparando(c.id);
    const r = await llamar<Previa>(`/api/competencia/${c.id}/buscar/vista-previa`, { metodo: "POST", cuerpo: {} });
    setPreparando(null);
    if (r.error) {
      if (r.error.codigo === "sin_clave") return setSinClave(true);
      const f = falloRed(r.error, r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
      return avisar(c.id, { mal: true, texto: f.texto, reintentar: true });
    }
    setConfirmando({ cuenta: c, previa: r.datos });
  }

  async function buscar(confirmarTope: boolean) {
    if (!confirmando) return;
    const { cuenta, previa } = confirmando;
    setEnviando(true);
    const r = await llamar<{ trabajo_id: string }>(`/api/competencia/${cuenta.id}/buscar`, {
      metodo: "POST",
      cuerpo: { confirmar: true, token_confirmacion: previa.token_confirmacion, ...(confirmarTope ? { confirmar_tope: true } : {}) },
    });
    setEnviando(false);
    setConfirmando(null);
    if (r.error) {
      if (r.error.codigo === "sin_clave") return setSinClave(true);
      const f = falloRed(r.error, r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
      return avisar(cuenta.id, { mal: true, texto: f.texto, reintentar: true });
    }
    setTrabajos((p) => ({ ...p, [cuenta.id]: r.datos.trabajo_id }));
  }

  function terminado(c: Cuenta, fin: TrabajoVisto) {
    setTrabajos((p) => { const q = { ...p }; delete q[c.id]; return q; });
    if (fin.estado === "fallido") {
      const codigo = (fin.resultado as { codigo?: string } | null)?.codigo;
      const textoFallo = codigo === "sin_creditos" ? t("b.comp2.sin_creditos") : (errorDeResultado(fin.resultado, idioma) ?? t("trabajo.fallido"));
      avisar(c.id, { mal: true, texto: textoFallo, reintentar: true });
    } else {
      const r = fin.resultado as ResultadoBusqueda;
      const guardados = r.nuevos + r.actualizados;
      const hecho = `${t("b.comp2.hecho", { n: n(guardados), virales: n(r.virales), c: n(r.creditos) })}. ${t("b.comp2.busqueda_ayuda", { paginas: PAGINAS_POR_BUSQUEDA })}`;
      avisar(c.id, { mal: false, texto: r.incompleta ? `${hecho}. ${t("b.comp2.incompleta", { n: n(guardados) })}` : hecho, reintentar: r.incompleta });
    }
    cambio();
  }

  async function dejar(c: Cuenta) {
    setBorrar(null);
    const r = await llamar(`/api/competencia/${c.id}`, { metodo: "DELETE" });
    if (r.error) return avisar(c.id, { mal: true, texto: r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje, reintentar: false });
    cambio();
  }

  const lista = cuentas.carga.cargando || cuentas.carga.fallo ? null : cuentas.carga.datos.competencia;
  const formAbierto = abierto || lista?.length === 0;
  const ocupado = (id: string) => preparando !== null || enviando || id in trabajos;

  const formulario = (
    <form onSubmit={anadir} className="vidrio tarjeta flex w-80 max-w-full flex-none flex-col gap-3">
      <div className="flex gap-2" role="group" aria-label={t("b.comp2.red")}>
        {(["instagram", "tiktok"] as const).map((r) => (
          <button key={r} type="button" className="btn btn-borde flex-1" aria-pressed={red === r} onClick={() => setRed(r)}>
            <MarcaRed red={r} />
            {t(r === "tiktok" ? "b.comp2.red_tiktok" : "b.comp2.red_instagram")}
          </button>
        ))}
      </div>
      <input
        value={texto}
        onChange={(e) => { setTexto(e.target.value); setErrorAlta(null); }}
        placeholder={t("b.comp2.usuario_ejemplo")}
        aria-label={t("b.comp2.usuario_ejemplo")}
        aria-describedby="ccuentas-linea"
        autoCapitalize="none"
        autoComplete="off"
      />
      <p id="ccuentas-linea" className="sub min-h-5 [overflow-wrap:anywhere]" role={errorAlta ? "alert" : undefined}>
        {errorAlta ?? (texto.trim() === "" ? "" : valido ? t("b.comp2.se_anadira", { usuario: normalizarUsuario(texto) }) : t("b.comp2.usuario_mal"))}
      </p>
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primario flex-1" disabled={!valido || anadiendo}>{t("b.comp2.anadir_boton")}</button>
        {lista && lista.length > 0 && (
          <button type="button" className="btn btn-borde" onClick={() => { setAbierto(false); setTexto(""); }}>
            <X aria-hidden="true" />
            <span className="sr-only">{t("b.comp2.cancelar")}</span>
          </button>
        )}
      </div>
    </form>
  );

  return (
    <section className="flex flex-col gap-3" aria-label={t("b.comp2.titulo")}>
      {sinClave && (
        <p id="ccuentas-sin-clave" role="alert" className="aviso-caja flex flex-wrap items-center gap-3">
          <span className="flex-1">{t("b.comp2.sin_clave")}</span>
          <Link href="/ajustes" className="btn btn-borde">{t("b.comp2.sin_clave_enlace")}</Link>
        </p>
      )}
      {cuentas.carga.cargando ? (
        <EsqueletoFilas filas={1} />
      ) : cuentas.carga.fallo ? (
        <AvisoFallo tipo={cuentas.carga.fallo} reintentar={cuentas.recargar} />
      ) : (
        <>
          {lista!.length === 0 && (
            <div className="vacio"><Radar className="mx-auto mb-2" aria-hidden="true" /><p>{t("b.comp2.vacio")}</p></div>
          )}
          {/* Front fácil (plan 2026-12-20 §2b): «Añadir cuenta» primero y tarjetas de una fila, para que los vídeos
              entren en la primera pantalla. */}
          <ul className="flex gap-3 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
            <li className="flex flex-none">
              {formAbierto ? (
                formulario
              ) : (
                <button type="button" className="vigilada anadir w-48" onClick={() => setAbierto(true)}>{t("b.comp2.anadir")}</button>
              )}
            </li>
            {lista!.map((c) => {
              const aviso = avisos[c.id];
              return (
                <li key={c.id} className="vidrio tarjeta vigilada flex w-64 flex-none flex-col gap-2 !px-3.5 !py-3">
                  <div className="flex items-center gap-2.5">
                    <MarcaRed red={c.red} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-bold" title={`@${c.usuario}`}>@{c.usuario}</p>
                      <p className="sub line-clamp-2 text-[11.5px] leading-snug">
                        {[
                          c.ultima_busqueda_en ? t("b.comp2.buscado", { cuando: haceCuanto(c.ultima_busqueda_en, idioma) })
                            : c.virales === 0 && !trabajos[c.id] ? t("b.comp2.sin_buscar") : null,
                          c.virales > 0 ? (c.virales === 1 ? t("b.comp2.virales_uno") : t("b.comp2.virales", { n: n(c.virales) })) : null,
                          c.media_vistas ? t("b.comp2.mediana", { n: n(c.media_vistas) }) : null,
                        ].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    {!trabajos[c.id] && (
                      <button
                        type="button"
                        className={`btn ${c.ultima_busqueda_en ? "btn-borde" : "btn-primario"} btn-peq min-h-11 min-w-11 flex-none`}
                        disabled={sinClave || ocupado(c.id)}
                        aria-describedby={sinClave ? "ccuentas-sin-clave" : undefined}
                        title={t("b.comp2.buscar")}
                        data-buscar={c.id}
                        onClick={() => void vistaPrevia(c)}
                      >
                        <Search className="i14" aria-hidden="true" />
                        <span className="sr-only">{t("com.buscar_de", { usuario: c.usuario })}</span>
                      </button>
                    )}
                    <div className="relative flex-none">
                      <button type="button" className="btn btn-borde btn-peq min-h-11 min-w-11" aria-expanded={menu === c.id} onClick={() => setMenu(menu === c.id ? null : c.id)}>
                        <MoreHorizontal className="i14" aria-hidden="true" />
                        <span className="sr-only">{t("b.comp2.mas_opciones")}</span>
                      </button>
                      {menu === c.id && (
                        <button type="button" className="btn btn-borde absolute right-0 top-full z-10 mt-1 whitespace-nowrap" onClick={() => { setMenu(null); setBorrar(c); }}>
                          {t("b.comp2.dejar")}
                        </button>
                      )}
                    </div>
                  </div>
                  {borrar?.id === c.id && (
                    <div role="dialog" aria-label={t("b.comp2.dejar")} className="aviso-caja flex flex-col gap-2">
                      <p ref={enfocarAlMontar} tabIndex={-1} className="outline-none [overflow-wrap:anywhere]">{t("b.comp2.dejar_pregunta", { usuario: c.usuario })}</p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn btn-primario" onClick={() => void dejar(c)}>{t("b.comp2.dejar_si")}</button>
                        <button type="button" className="btn btn-borde" onClick={() => setBorrar(null)}>{t("b.comp2.cancelar")}</button>
                      </div>
                    </div>
                  )}
                  {trabajos[c.id] && <SeguirTrabajo id={trabajos[c.id]} alTerminar={(fin) => terminado(c, fin)} />}
                  {aviso && (
                    <div role={aviso.mal ? "alert" : "status"} className={`aviso-caja ${aviso.mal ? "" : "info"} flex flex-wrap items-center gap-2`}>
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{aviso.texto}</span>
                      {aviso.reintentar && <BotonReintentar alPulsar={() => void vistaPrevia(c)} desactivado={sinClave || ocupado(c.id)} />}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {confirmando && (
            <CConfirmarGasto
              titulo={t("b.comp2.confirmar_buscar", { usuario: confirmando.cuenta.usuario })}
              coste={confirmando.previa.coste_creditos}
              costeExtraMax={confirmando.previa.fotos_max}
              estimacion={`${t("b.comp2.estimacion_explica", { n: n(confirmando.previa.coste_creditos), extra: n(confirmando.previa.fotos_max) })} ${
                confirmando.previa.coste_estimado > confirmando.previa.coste_creditos
                  ? t("b.comp2.estimacion_ultima", { n: n(confirmando.previa.coste_estimado) })
                  : t("b.comp2.estimacion_normal", { n: n(confirmando.previa.coste_creditos) })
              }`}
              queHara={idioma === "en" && confirmando.previa.que_pasara_en ? confirmando.previa.que_pasara_en : confirmando.previa.que_pasara}
              avisos={avisosIdioma(confirmando.previa.avisos, confirmando.previa.avisos_en, idioma)}
              requiereExtra={confirmando.previa.requiere_confirmacion_extra}
              quedan={confirmando.previa.quedan}
              etiquetaConfirmar={t("b.comp2.si_buscar")}
              enviando={enviando}
              alConfirmar={(tope) => void buscar(tope)}
              alCancelar={() => setConfirmando(null)}
              volverA={() => [...document.querySelectorAll<HTMLElement>("[data-buscar]")].find((b) => b.dataset.buscar === confirmando.cuenta.id)}
            />
          )}
        </>
      )}
    </section>
  );
}
