"use client";
// Pantalla Cuentas (A1): las cuentas propias que publican por Zernio. Lista y alta (GET/POST /api/cuentas).
// B2 (regla 20): ubicación de la marca, ubicación propia de cada cuenta y alta de ubicaciones.
// v2 · F3a (modo central): las 4 redes con filtro, clipper asignado, compartir y ubicación por cuenta o global. Lo que
// enseña cada rol sale de puede(); la barrera de verdad es la RLS del central.
// Front fácil (plan 2026-12-20 §2a, maqueta v3 V.cuentas): «Conectar cuenta» arriba abre una ventana de 3 pasos; cada
// cuenta es una tarjeta con una sola línea de aviso si falta Zernio; metas y ubicación en «Ajustes de la cuenta»
// plegado; las ubicaciones, en su pestaña. Sin cambios de API.
import { useState } from "react";
import type { ClaveTexto } from "@/i18n/textos";
import { puede } from "@/lib/permisos";
import type { Rol } from "@/lib/central/tipos";
import { llamar } from "@/lib/llamar";
import { cuerpoCuenta, cuerpoUbicacion, textoUbicacion, ubicacionElegida, type CamposUbicacion } from "@/lib/cuentas-ui";
import { UsuarioPartible } from "@/lib/cortes-usuario";
import { CircleCheck, Eye, Link2, MapPin, Plug, Plus, Share2, SlidersHorizontal, Users } from "lucide-react";
import { AvisoFallo, Vacio } from "./Estados";
import { Esqueleto } from "./Logs";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";
import { VentanaF2 } from "./EqInvitar";

type Red = "instagram" | "tiktok" | "youtube" | "facebook";
interface Cuenta { id: string; red: Red; usuario: string; zernio_cuenta_id: string | null; estado: "activa" | "pausada" | "desconectada"; ubicacion_id: string | null; clipper_id?: string | null; compartida?: boolean; meta_reels_dia?: number | null; meta_trials_dia?: number | null }
/** Lo que GET /api/cuentas añade en modo central. */
interface DatosCentral { rol: Rol | null; yo?: string; ubicacion_modo: "por_cuenta" | "global"; clippers: { id: string; nombre: string }[] }

const REDES: Red[] = ["instagram", "tiktok", "youtube", "facebook"];
/** Clase del distintivo de cada red (`.red.ig` … en globals.css, como la maqueta). */
const SIGLA: Record<Red, string> = { instagram: "ig", tiktok: "tt", youtube: "yt", facebook: "fb" };
interface Ubicacion { id: string; ciudad: string; estado: string | null; pais: string; codigo: string | null; latitud: number | null; longitud: number | null }

/** Etiqueta de campo como `label.et` de la maqueta (12 px, seminegrita, texto-2). */
const ET = "text-[12px] font-semibold text-[var(--texto-2)]";

const CAMPOS_VACIOS: CamposUbicacion = { ciudad: "", estado: "", pais: "", codigo: "", latitud: "", longitud: "" };

type Pestana = "cuentas" | "ubicaciones";

export function ACuentas() {
  const { t } = useIdioma();
  const cuentas = useCarga<{ cuentas: Cuenta[]; central?: DatosCentral }>("/api/cuentas");
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecha, setHecha] = useState<string | null>(null);
  const [pestana, setPestana] = useState<Pestana>("cuentas");
  const [conectando, setConectando] = useState(false);
  const ubicaciones = useCarga<{ ubicaciones: Ubicacion[] }>("/api/ubicaciones");
  const marca = useCarga<{ ubicacion_defecto_id: string | null; nombre?: string }>("/api/marca");
  const [campos, setCampos] = useState<CamposUbicacion>(CAMPOS_VACIOS);
  const [guardandoUbi, setGuardandoUbi] = useState(false);
  /** La ubicación que se va a quitar: se pide confirmar en la propia fila. */
  const [quitando, setQuitando] = useState<string | null>(null);

  const mensaje = (r: { error: { codigo: string; mensaje: string } }) => (r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
  const avisar = (f: string | null, h: string | null) => {
    setFallo(f);
    setHecha(h);
  };

  async function crearUbicacion(e: React.FormEvent) {
    e.preventDefault();
    avisar(null, null);
    const cuerpo = cuerpoUbicacion(campos);
    if (!cuerpo) return setFallo(t("a.cue_ubi_numeros"));
    setGuardandoUbi(true);
    const r = await llamar<{ ubicacion: Ubicacion }>("/api/ubicaciones", { metodo: "POST", cuerpo });
    setGuardandoUbi(false);
    if (r.error) return setFallo(mensaje(r));
    setHecha(t("a.cue_ubi_hecha", { nombre: textoUbicacion(r.datos.ubicacion) }));
    setCampos(CAMPOS_VACIOS);
    ubicaciones.recargar();
  }

  async function quitarUbicacion(u: Ubicacion) {
    avisar(null, null);
    setQuitando(null);
    const r = await llamar(`/api/ubicaciones/${encodeURIComponent(u.id)}`, { metodo: "DELETE" });
    if (r.error) return setFallo(mensaje(r));
    setHecha(t("a.cue_ubi_quitada", { nombre: textoUbicacion(u) }));
    ubicaciones.recargar();
    marca.recargar();
    cuentas.refrescar();
  }

  async function elegirDeMarca(valor: string) {
    avisar(null, null);
    const r = await llamar("/api/marca", { metodo: "PUT", cuerpo: { ubicacion_defecto_id: ubicacionElegida(valor) } });
    if (r.error) return setFallo(mensaje(r));
    marca.recargar();
  }

  async function elegirDeCuenta(id: string, valor: string) {
    avisar(null, null);
    const r = await llamar(`/api/cuentas/${id}`, { metodo: "PUT", cuerpo: { ubicacion_id: ubicacionElegida(valor) } });
    if (r.error) return setFallo(mensaje(r));
    cuentas.refrescar(); // sin desmontar las tarjetas: no se pierde lo que se escribe en otra
  }

  /** Metas diarias (0037): se guardan al salir del campo si cambiaron; vacío = sin meta. */
  async function guardarMeta(c: Cuenta, campo: "meta_reels_dia" | "meta_trials_dia", valor: string) {
    const nuevo = valor.trim() === "" ? null : Number(valor);
    if (nuevo === (c[campo] ?? null)) return;
    avisar(null, null);
    const r = await llamar(`/api/cuentas/${c.id}`, { metodo: "PUT", cuerpo: { [campo]: nuevo } });
    if (r.error) return setFallo(mensaje(r));
    setHecha(t("a.cue_meta_hecha", { usuario: c.usuario }));
    cuentas.refrescar(); // sin desmontar las tarjetas: no se pierde la meta que se escribe en otra
  }

  const lista: Cuenta[] = cuentas.carga.cargando ? [] : (cuentas.carga.datos?.cuentas ?? []);
  const ubis: Ubicacion[] = ubicaciones.carga.cargando ? [] : (ubicaciones.carga.datos?.ubicaciones ?? []);
  const deMarca = marca.carga.cargando ? null : (marca.carga.datos?.ubicacion_defecto_id ?? null);
  const opciones = ubis.map((u) => <option key={u.id} value={u.id}>{textoUbicacion(u)}</option>);
  const campo = (clave: keyof CamposUbicacion, max: number, extra: { required?: boolean; inputMode?: "decimal"; placeholder?: string } = {}) => (
    <label className="flex flex-col gap-1.5">
      <span className={ET}>{t(`a.cue_ubi_${clave}`)}</span>
      <input value={campos[clave]} onChange={(e) => setCampos({ ...campos, [clave]: e.target.value })} maxLength={max} autoComplete="off" {...extra} />
    </label>
  );

  const central = cuentas.carga.cargando ? undefined : cuentas.carga.datos?.central;
  const soloLectura = !!central && !puede(central.rol, "conectar_cuentas_propias");
  const gestiona = !!central && !soloLectura && puede(central.rol, "conectar_cuentas");
  const verUbicaciones = !soloLectura;

  /** El selector de ubicación de una cuenta (local, o central por cuenta y editable). */
  const selectorUbicacion = (c: Cuenta, alCambiar: (valor: string) => void) => (
    <label className="flex flex-col gap-1.5">
      <span className={ET}>{t("a.cue_ubi_de_cuenta", { usuario: c.usuario })}</span>
      <select data-ubicacion value={c.ubicacion_id ?? ""} onChange={(e) => alCambiar(e.target.value)} className="max-w-full">
        <option value="">{t("a.cue_ubi_usar_marca")}</option>
        {opciones}
      </select>
    </label>
  );

  const pestanaBoton = (p: Pestana, icono: React.ReactNode, texto: string) => (
    <button
      type="button"
      role="tab"
      id={`cue-pestana-${p}`}
      aria-selected={pestana === p}
      aria-controls={`cue-panel-${p}`}
      className={pestana === p ? "on" : undefined}
      onClick={() => setPestana(p)}
    >
      {icono}
      {texto}
    </button>
  );

  return (
    <section className="entra flex flex-col gap-4" aria-labelledby="titulo-pantalla">
      {/* El título se ve en la cabecera azul: aquí solo para lectores de pantalla. */}
      <h1 id="titulo-pantalla" className="sr-only">{t("a.cue_titulo")}</h1>

      <div className="vidrio tarjeta flex flex-wrap items-center gap-3">
        <span className="grid size-11 flex-none place-items-center rounded-[14px] bg-[var(--primario-suave)] text-[var(--primario)]" aria-hidden="true"><Link2 /></span>
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-base font-bold">{t("cue.tus_cuentas")}</h2>
          <p className="sub">{t(central ? "v2.f3a.sub" : "cue.tus_cuentas_sub")}</p>
        </div>
        {!soloLectura && (
          <button type="button" className="btn btn-primario min-h-12 px-5 text-[15px]" data-conectar onClick={() => setConectando(true)}>
            <Plus aria-hidden="true" />
            {t("cue.conectar")}
          </button>
        )}
      </div>

      {verUbicaciones && (
        <div className="fila">
          <div className="pestanas max-w-full flex-wrap" role="tablist" aria-label={t("a.cue_titulo")}>
            {pestanaBoton("cuentas", <Users className="i14" aria-hidden="true" />, t("cue.pestana_cuentas", { n: lista.length }))}
            {pestanaBoton("ubicaciones", <MapPin className="i14" aria-hidden="true" />, t("cue.pestana_ubicaciones"))}
          </div>
        </div>
      )}

      {/* Las dos pestañas quedan montadas (hidden): al volver no se pierde lo escrito. */}
      <div role={verUbicaciones ? "tabpanel" : undefined} id="cue-panel-cuentas" aria-labelledby={verUbicaciones ? "cue-pestana-cuentas" : undefined} hidden={pestana !== "cuentas"} className="flex flex-col gap-4">
        {cuentas.carga.cargando ? (
          <div className="vidrio tarjeta"><Esqueleto filas={2} /></div>
        ) : cuentas.carga.fallo ? (
          <div className="vidrio tarjeta"><AvisoFallo tipo={cuentas.carga.fallo} reintentar={cuentas.recargar} /></div>
        ) : central ? (
          <CuentasCentral
            cuentas={lista}
            central={central}
            cliente={marca.carga.cargando ? null : (marca.carga.datos?.nombre ?? null)}
            soloLectura={soloLectura}
            gestiona={gestiona}
            metas={(c, editable) => <MetasCuenta cuenta={c} alGuardar={editable ? (campo, v) => void guardarMeta(c, campo, v) : undefined} />}
            selectorUbicacion={selectorUbicacion}
            ubicaciones={ubis}
            alAvisar={avisar}
            recargar={cuentas.recargar}
          />
        ) : lista.length === 0 ? (
          <Vacio className="vidrio tarjeta" texto={t("cue.vacio")} boton={soloLectura ? undefined : t("cue.conectar")} onClick={() => setConectando(true)} />
        ) : (
          <div className="cuentas">
            {lista.map((c) => (
              <TarjetaCuenta
                key={c.id}
                cuenta={c}
                sub={c.zernio_cuenta_id ? <SeguidoresDe id={c.id} /> : null}
                falta={<FaltaLocal />}
                ajustes={
                  <>
                    <MetasCuenta cuenta={c} alGuardar={(campo, v) => void guardarMeta(c, campo, v)} />
                    {selectorUbicacion(c, (v) => void elegirDeCuenta(c.id, v))}
                  </>
                }
              />
            ))}
          </div>
        )}
        {central && <p className="sub">{t("v2.f3a.ubi_ayuda")}</p>}
      </div>

      {verUbicaciones && (
        <div role="tabpanel" id="cue-panel-ubicaciones" aria-labelledby="cue-pestana-ubicaciones" hidden={pestana !== "ubicaciones"} className="vidrio tarjeta">
          <h2 className="mb-1 flex items-center gap-2 text-base font-bold"><MapPin />{t("a.cue_ubi_titulo")}</h2>
          <p className="sub mb-3">{t("a.cue_ubi_sub")}</p>
          {!ubicaciones.carga.cargando && ubicaciones.carga.fallo ? (
            <AvisoFallo tipo={ubicaciones.carga.fallo} reintentar={ubicaciones.recargar} />
          ) : (
            <label className="mb-4 flex flex-col gap-1.5">
              <span className={ET}>{t("a.cue_ubi_marca")}</span>
              <select value={deMarca ?? ""} onChange={(e) => void elegirDeMarca(e.target.value)} className="max-w-full sm:max-w-md">
                <option value="">{t("a.cue_ubi_ninguna")}</option>
                {opciones}
              </select>
              {ubis.length === 0 && !ubicaciones.carga.cargando && <span className="sub">{t("a.cue_ubi_vacio")}</span>}
            </label>
          )}
          {ubis.length > 0 && (
            <div className="mb-4">
              <h3 className="titulo-seccion mb-2">{t("a.cue_ubi_lista")}</h3>
              <ul className="flex flex-col gap-2">
                {ubis.map((u) => (
                  <li key={u.id} className="fila flex-wrap">
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{textoUbicacion(u)}</span>
                    {quitando === u.id ? (
                      <>
                        <span className="sub w-full sm:w-auto">{t("a.cue_ubi_quitar_seguro", { nombre: textoUbicacion(u) })}</span>
                        <button type="button" className="btn btn-peligro btn-peq" onClick={() => void quitarUbicacion(u)}>{t("a.cue_ubi_quitar_si")}</button>
                        <button type="button" className="btn btn-borde btn-peq" onClick={() => setQuitando(null)}>{t("b.vid.cancelar")}</button>
                      </>
                    ) : (
                      <button type="button" className="btn btn-borde btn-peq" aria-label={`${t("a.cue_ubi_quitar")} ${textoUbicacion(u)}`} onClick={() => setQuitando(u.id)}>{t("a.cue_ubi_quitar")}</button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="border-t border-[var(--borde)] pt-4">
            <h3 className="titulo-seccion mb-3">{t("a.cue_ubi_anadir")}</h3>
            <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(e) => void crearUbicacion(e)}>
              {campo("ciudad", 80, { required: true })}
              {campo("estado", 80)}
              {campo("pais", 80, { required: true })}
              {campo("codigo", 20)}
              <p className="sub sm:col-span-2">{t("a.cue_ubi_metadatos")}</p>
              {/* Diseño 2026-12-19: las coordenadas son opcionales; sin ellas el vídeo sale sin GPS. */}
              <details className="sm:col-span-2">
                <summary className="cursor-pointer text-[13px] font-semibold">{t("a.cue_ubi_avanzado")}</summary>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {campo("latitud", 20, { inputMode: "decimal", placeholder: "20.6597" })}
                  {campo("longitud", 20, { inputMode: "decimal", placeholder: "-105.2253" })}
                  <p className="sub sm:col-span-2">{t("a.cue_ubi_ayuda")}</p>
                </div>
              </details>
              <div className="fila sm:col-span-2">
                <span className="sp" />
                <button type="submit" className="btn btn-primario" disabled={guardandoUbi || !campos.ciudad.trim() || !campos.pais.trim()}>
                  <MapPin />
                  {guardandoUbi ? t("a.cue_guardando") : t("a.cue_ubi_boton")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
      {hecha && <p role="status" className="aviso-caja info">{hecha}</p>}

      {conectando && (
        <VentanaF2 titulo={t("cue.conectar_titulo")} icono={Link2} alCerrar={() => setConectando(false)}>
          <FormConectar
            redes={central ? REDES : ["instagram"]}
            conZernio={!central || gestiona}
            clippers={gestiona ? central!.clippers : null}
            sub={central ? t(gestiona ? "v2.f3a.conectar_sub" : "v2.f3a.conectar_sub_clipper") : null}
            alHecho={(usuario) => {
              setConectando(false);
              avisar(null, t(central ? "v2.f3a.hecha" : "a.cue_hecha", { usuario }));
              setPestana("cuentas");
              cuentas.recargar();
            }}
            alCancelar={() => setConectando(false)}
          />
        </VentanaF2>
      )}
    </section>
  );
}

/**
 * El alta en 3 pasos (red, usuario, código de Zernio), sin ventana para poder pintarlo en pruebas. En local solo
 * Instagram (la API v1 no deja otra); en central las 4 redes, y el id de Zernio y el clipper solo para quien gestiona.
 */
export function FormConectar({
  redes,
  conZernio,
  clippers,
  sub,
  alHecho,
  alCancelar,
}: {
  redes: Red[];
  conZernio: boolean;
  clippers: { id: string; nombre: string }[] | null;
  sub: string | null;
  alHecho: (usuario: string) => void;
  alCancelar: () => void;
}) {
  const { t } = useIdioma();
  const [red, setRed] = useState<Red>(redes[0]);
  const [usuario, setUsuario] = useState("");
  const [zernio, setZernio] = useState("");
  const [clipper, setClipper] = useState("");
  const [ayuda, setAyuda] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const redTexto = (r: Red) => t(`v2.f3a.red_${r}` as ClaveTexto);

  const pasos: [string, boolean][] = [
    [t("cue.paso_red"), true],
    [t("cue.paso_usuario"), !!usuario.trim()],
    ...(conZernio ? ([[t("cue.paso_zernio"), !!zernio.trim()]] as [string, boolean][]) : []),
  ];
  const actual = pasos.findIndex(([, hecho]) => !hecho);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setError(null);
    const cuerpo = { ...cuerpoCuenta(usuario, conZernio ? zernio : ""), red, ...(clippers && clipper ? { clipper_id: clipper } : {}) };
    const r = await llamar<{ cuenta: { usuario: string } }>("/api/cuentas", { metodo: "POST", cuerpo });
    setGuardando(false);
    if (r.error) return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    alHecho(r.datos.cuenta.usuario);
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => void enviar(e)} data-form-conectar>
      {sub && <p className="sub">{sub}</p>}
      <ol className="conectar-pasos" aria-label={t("cue.conectar_titulo")}>
        {pasos.map(([texto, hecho], i) => (
          <li key={texto} className={`paso ${i === actual ? "va" : hecho ? "hecho" : ""}`} aria-current={i === actual ? "step" : undefined}>
            <i>{i + 1}</i>
            {texto}
          </li>
        ))}
      </ol>
      <fieldset className="flex flex-wrap gap-2">
        <legend className={`${ET} mb-1.5`}>{t("v2.f3a.red")}</legend>
        {redes.map((r) => (
          <label key={r} className={`chip min-h-9 cursor-pointer gap-2 ${red === r ? "" : "gris"}`}>
            <input type="radio" name="red" value={r} checked={red === r} onChange={() => setRed(r)} className="!w-auto" />
            <span className={`red ${SIGLA[r]} !h-5 !w-5 !text-[8px]`} aria-hidden="true">{SIGLA[r].toUpperCase()}</span>
            {redTexto(r)}
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1.5">
        <span className={ET}>{t("v2.f3a.usuario")}</span>
        <input value={usuario} onChange={(e) => setUsuario(e.target.value)} required maxLength={51} autoComplete="off" spellCheck={false} placeholder={t("a.cue_usuario_ejemplo")} aria-describedby="ayuda-usuario-conectar" />
        <span id="ayuda-usuario-conectar" className="sub">{t("a.cue_usuario_ayuda")}</span>
      </label>
      {conZernio && (
        <div className="flex flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-2">
            <label htmlFor="conectar-zernio" className={ET}>{t("cue.paso_zernio")}</label>
            <button type="button" className="text-[12px] font-semibold text-[var(--primario)] underline-offset-2 hover:underline" aria-expanded={ayuda} aria-controls="conectar-zernio-ayuda" onClick={() => setAyuda(!ayuda)}>
              {t("cue.donde")}
            </button>
          </span>
          <input id="conectar-zernio" value={zernio} onChange={(e) => setZernio(e.target.value)} maxLength={100} autoComplete="off" spellCheck={false} placeholder="acc_…" />
          <p id="conectar-zernio-ayuda" className="sub" hidden={!ayuda}>{t("cue.donde_ayuda")}</p>
        </div>
      )}
      {clippers && (
        <label className="flex flex-col gap-1.5">
          <span className={ET}>{t("v2.f3a.asignar")}</span>
          <select name="clipper" value={clipper} onChange={(e) => setClipper(e.target.value)}>
            <option value="">{t("v2.f3a.sin_asignar")}</option>
            {clippers.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </label>
      )}
      {error && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{error}</p>}
      <div className="fila mt-2">
        <span className="sp" />
        <button type="button" className="btn btn-borde" onClick={alCancelar}>{t("cue.cancelar")}</button>
        <button type="submit" className="btn btn-primario" disabled={guardando || !usuario.trim()}>
          <Plug aria-hidden="true" />
          {guardando ? t("a.cue_guardando") : t("cue.falta_boton")}
        </button>
      </div>
    </form>
  );
}

/** Tarjeta de una cuenta (maqueta v3 `.cuenta`): avatar con la red, @usuario, una línea debajo y el estado en un chip. */
function TarjetaCuenta({ cuenta: c, sub, falta, extra, ajustes }: { cuenta: Cuenta; sub: React.ReactNode; falta: React.ReactNode; extra?: React.ReactNode; ajustes: React.ReactNode }) {
  const { t } = useIdioma();
  const redTexto = t(`v2.f3a.red_${c.red}` as ClaveTexto);
  const lista = !!c.zernio_cuenta_id && c.estado === "activa";
  return (
    <article className="vidrio tarjeta cuenta" data-cuenta={c.id}>
      <div className="flex items-center gap-3">
        <span className="avatar">
          <span aria-hidden="true">{c.usuario.charAt(0)}</span>
          <span className={`red ${SIGLA[c.red]}`} role="img" aria-label={redTexto} title={redTexto}>{SIGLA[c.red].toUpperCase()}</span>
        </span>
        <div className="min-w-0 flex-1">
          <b className="block min-w-0 [overflow-wrap:break-word]">@<UsuarioPartible usuario={c.usuario} /></b>
          {sub && <div className="sub">{sub}</div>}
        </div>
        {!c.zernio_cuenta_id ? (
          <span className="chip aviso flex-none" data-estado>{t("cue.sin_conectar")}</span>
        ) : (
          <span className={`chip ${lista ? "ok" : "aviso"} flex-none`} data-estado>
            {lista && <CircleCheck className="i14" aria-hidden="true" />}
            {lista ? t("cue.lista") : t(`a.cue_estado_${c.estado}`)}
          </span>
        )}
      </div>
      {!c.zernio_cuenta_id && falta}
      {extra}
      <details>
        <summary><SlidersHorizontal className="i14" aria-hidden="true" />{t("cue.ajustes")}</summary>
        <div className="flex flex-col gap-3">{ajustes}</div>
      </details>
    </article>
  );
}

/** Los seguidores según Zernio (lectura gratis, GET /api/cuentas/:id/seguidores); nada si no se saben. */
function SeguidoresDe({ id }: { id: string }) {
  const { t, idioma } = useIdioma();
  const r = useCarga<{ seguidores: number | null }>(`/api/cuentas/${encodeURIComponent(id)}/seguidores`);
  const n = r.carga.cargando ? null : (r.carga.datos?.seguidores ?? null);
  return n === null ? null : <span data-seguidores>{t("cue.seguidores", { n: n.toLocaleString(idioma === "en" ? "en-GB" : "es-ES") })}</span>;
}

/**
 * Local: el id de Zernio solo se pone al dar de alta (la API v1 no deja cambiarlo luego), así que la línea explica
 * dónde encontrarlo. shortcut: sin PUT de zernio_cuenta_id en local; si el dueño lo aprueba, poner aquí el campo.
 */
function FaltaLocal() {
  const { t } = useIdioma();
  const [ayuda, setAyuda] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="falta">
        <Plug className="i14 flex-none" aria-hidden="true" />
        <span className="min-w-[9rem] flex-1">{t("cue.falta")}</span>
        <button type="button" className="btn btn-borde btn-peq" aria-expanded={ayuda} onClick={() => setAyuda(!ayuda)}>{t("cue.donde")}</button>
      </div>
      {ayuda && <p className="sub">{t("cue.donde_ayuda")}</p>}
    </div>
  );
}

/** Las dos metas diarias de una cuenta (enteros 0–50; vacío = sin meta). La `key` rehace los campos si la API cambia el valor. */
function MetasCuenta({ cuenta: c, alGuardar }: { cuenta: Cuenta; alGuardar?: (campo: "meta_reels_dia" | "meta_trials_dia", valor: string) => void }) {
  const { t } = useIdioma();
  const campo = (clave: "meta_reels_dia" | "meta_trials_dia", rotulo: ClaveTexto) => !alGuardar ? (
    <span className="flex items-center gap-2">
      <b className="w-16 text-center">{c[clave] ?? "—"}</b>
      <span className="sub">{t(rotulo)}</span>
    </span>
  ) : (
    <label className="flex items-center gap-2">
      <input
        key={`${c.id}-${clave}-${c[clave] ?? ""}`}
        type="number"
        min={0}
        max={50}
        step={1}
        inputMode="numeric"
        defaultValue={c[clave] ?? ""}
        onBlur={(e) => e.currentTarget.checkValidity() && alGuardar(clave, e.currentTarget.value)}
        aria-label={t("a.cue_meta_de", { meta: t(rotulo), usuario: c.usuario })}
        className="w-16 !py-1.5"
      />
      <span className="sub">{t(rotulo)}</span>
    </label>
  );
  return (
    <div className="flex flex-col gap-1.5" data-metas>
      {campo("meta_reels_dia", "a.cue_meta_reels")}
      {campo("meta_trials_dia", "a.cue_meta_trials")}
    </div>
  );
}

/** Modo central (F3a): las mismas tarjetas con filtro por red; asignar, compartir y Zernio dentro de cada tarjeta. */
function CuentasCentral({
  cuentas,
  central,
  cliente,
  soloLectura,
  gestiona,
  metas,
  selectorUbicacion,
  ubicaciones,
  alAvisar,
  recargar,
}: {
  cuentas: Cuenta[];
  central: DatosCentral;
  /** Nombre del cliente activo (su marca local se llama igual); null si no se sabe. */
  cliente: string | null;
  soloLectura: boolean;
  /** Quien conecta cuentas (puede «conectar_cuentas»): asigna, pone el id de Zernio y comparte cualquiera. */
  gestiona: boolean;
  /** Las metas al día de una cuenta (20261229000100): editables solo para la dirección del cliente. */
  metas: (c: Cuenta, editable: boolean) => React.ReactNode;
  selectorUbicacion: (c: Cuenta, alCambiar: (valor: string) => void) => React.ReactNode;
  ubicaciones: Ubicacion[];
  alAvisar: (fallo: string | null, hecha: string | null) => void;
  recargar: () => void;
}) {
  const { t } = useIdioma();
  const [filtro, setFiltro] = useState<Red | null>(null);
  const [zernioDe, setZernioDe] = useState<Record<string, string>>({});
  const nombres = new Map(central.clippers.map((c) => [c.id, c.nombre]));
  // Como cuenta_social_proteger del central: las metas las pone la dirección del cliente.
  const fijaMetas = !!central.rol && ["superadmin", "admin", "director"].includes(central.rol);
  const visibles = filtro ? cuentas.filter((c) => c.red === filtro) : cuentas;
  // Quien conecta cuentas cambia cualquiera; el clipper, solo las suyas (como la RLS del central).
  const editable = (c: Cuenta) => !soloLectura && (gestiona || (!!central.yo && c.clipper_id === central.yo));
  const mensaje = (r: { error: { codigo: string; mensaje: string } }) => (r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
  const redTexto = (r: Red) => t(`v2.f3a.red_${r}` as ClaveTexto);
  const textoDe = (id: string | null) => {
    const u = id ? ubicaciones.find((x) => x.id === id) : undefined;
    return u ? textoUbicacion(u) : null;
  };

  async function cambiar(c: Cuenta, cuerpo: Record<string, unknown>, hecha: string) {
    alAvisar(null, null);
    const r = await llamar(`/api/cuentas/${c.id}`, { metodo: "PUT", cuerpo });
    if (r.error) return alAvisar(mensaje(r), null);
    alAvisar(null, hecha);
    recargar();
  }

  /** S2-2: el id de Zernio lo pone quien conecta cuentas (el central no deja al clipper). */
  const falta = (c: Cuenta) => (
    <div className="falta flex-wrap">
      <Plug className="i14 flex-none" aria-hidden="true" />
      {gestiona ? (
        <form
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void cambiar(c, { zernio_cuenta_id: (zernioDe[c.id] ?? "").trim() }, t("v2.f3a.zernio_hecho"));
          }}
        >
          <span className="w-full">{t("cue.falta")}</span>
          <input
            aria-label={t("v2.f3a.zernio_de", { usuario: c.usuario })}
            placeholder="acc_…"
            value={zernioDe[c.id] ?? ""}
            onChange={(e) => setZernioDe({ ...zernioDe, [c.id]: e.target.value })}
            maxLength={100}
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 !py-1.5"
          />
          <button type="submit" className="btn btn-borde btn-peq" disabled={!(zernioDe[c.id] ?? "").trim()}>{t("cue.falta_boton")}</button>
        </form>
      ) : (
        <span className="flex-1">{t("v2.f3a.zernio_lo_pone")}</span>
      )}
    </div>
  );

  return (
    <>
      {soloLectura && (
        <div className="aviso-ro">
          <Eye />
          {t("v2.f3a.solo_lectura")}
        </div>
      )}
      <div className="fila">
        <div className="pestanas max-w-full flex-wrap" role="group" aria-label={t("v2.f3a.filtro")} data-filtro-red>
          {[null, ...REDES].map((r) => (
            <button key={r ?? "todas"} type="button" aria-pressed={filtro === r} className={filtro === r ? "on" : undefined} onClick={() => setFiltro(r)}>
              {r ? redTexto(r) : t("v2.f3a.todas")}
            </button>
          ))}
        </div>
      </div>

      {visibles.length === 0 ? (
        <p className="vidrio tarjeta vacio">{t(filtro ? "v2.f3a.vacio_red" : "v2.f3a.vacio")}</p>
      ) : (
        <div className="cuentas">
          {visibles.map((c) => (
            <TarjetaCuenta
              key={c.id}
              cuenta={c}
              sub={
                <>
                  <span data-cliente>{cliente || "—"}</span>
                  {/* Los seguidores no se guardan en la base local ni en el central (solo Zernio los sabe). */}
                  {" · "}
                  <span data-seguidores>—</span>
                  {c.compartida && <span className="chip gris ml-2">{t("v2.f3a.compartida")}</span>}
                </>
              }
              falta={falta(c)}
              extra={
                <div className="flex flex-wrap items-end gap-2">
                  {gestiona ? (
                    <label className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <span className={ET}>{t("cue.clipper")}</span>
                      <select
                        data-asignar
                        aria-label={t("v2.f3a.clipper_de", { usuario: c.usuario })}
                        value={c.clipper_id ?? ""}
                        onChange={(e) => void cambiar(c, { clipper_id: e.target.value || null }, t("v2.f3a.asignada_hecha"))}
                        className="max-w-full !py-2"
                      >
                        <option value="">{t("v2.f3a.sin_asignar")}</option>
                        {central.clippers.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                      </select>
                    </label>
                  ) : (
                    <p className="min-w-0 flex-1 text-[13px]" data-clipper>
                      <span className={ET}>{t("cue.clipper")}: </span>
                      {c.clipper_id ? (nombres.get(c.clipper_id) ?? "—") : t("v2.f3a.sin_asignar")}
                    </p>
                  )}
                  {editable(c) && (
                    <button
                      type="button"
                      data-compartir
                      className="btn btn-borde btn-peq whitespace-nowrap"
                      onClick={() => void cambiar(c, { compartida: !c.compartida }, t(c.compartida ? "v2.f3a.no_compartida_hecha" : "v2.f3a.compartida_hecha"))}
                    >
                      <Share2 />
                      {t(c.compartida ? "v2.f3a.dejar_compartir" : "v2.f3a.compartir")}
                    </button>
                  )}
                </div>
              }
              ajustes={
                <>
                  {metas(c, fijaMetas)}
                  {central.ubicacion_modo === "global" ? (
                    <p className="sub" data-ubicacion-global>{t("v2.f3a.ubi_global")}</p>
                  ) : editable(c) ? (
                    selectorUbicacion(c, (v) => void cambiar(c, { ubicacion_id: ubicacionElegida(v) }, t("a.cue_ubi_titulo")))
                  ) : (
                    <p className="sub">{textoDe(c.ubicacion_id) ?? t("a.cue_ubi_usar_marca")}</p>
                  )}
                </>
              }
            />
          ))}
        </div>
      )}
    </>
  );
}
