"use client";
// Pantalla Cuentas (A1): las cuentas propias de Instagram que publican por Zernio. Lista y alta (GET/POST /api/cuentas).
// B2 (regla 20): ubicación de la marca, ubicación propia de cada cuenta y alta de ubicaciones.
// v2 · F3a (modo central, maqueta V.cuentas): las 4 redes con pestañas, clipper asignado, compartir y ubicación por
// cuenta o global. Lo que enseña cada rol sale de puede(); la barrera de verdad es la RLS del central.
import { useState } from "react";
import type { ClaveTexto } from "@/i18n/textos";
import { puede } from "@/lib/permisos";
import type { Rol } from "@/lib/central/tipos";
import { llamar } from "@/lib/llamar";
import { cuerpoCuenta, cuerpoUbicacion, textoUbicacion, ubicacionElegida, type CamposUbicacion } from "@/lib/cuentas-ui";
import { UsuarioPartible } from "@/lib/cortes-usuario";
import { Eye, MapPin, Plug, Plus, Share2 } from "lucide-react";
import { AvisoFallo } from "./Estados";
import { Esqueleto } from "./Logs";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";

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

export function ACuentas() {
  const { t } = useIdioma();
  const cuentas = useCarga<{ cuentas: Cuenta[]; central?: DatosCentral }>("/api/cuentas");
  const [usuario, setUsuario] = useState("");
  const [zernio, setZernio] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecha, setHecha] = useState<string | null>(null);
  const ubicaciones = useCarga<{ ubicaciones: Ubicacion[] }>("/api/ubicaciones");
  const marca = useCarga<{ ubicacion_defecto_id: string | null; nombre?: string }>("/api/marca");
  const [campos, setCampos] = useState<CamposUbicacion>(CAMPOS_VACIOS);
  const [guardandoUbi, setGuardandoUbi] = useState(false);
  /** La ubicación que se va a quitar: se pide confirmar en la propia fila. */
  const [quitando, setQuitando] = useState<string | null>(null);

  const mensaje = (r: { error: { codigo: string; mensaje: string } }) => (r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);

  async function crearUbicacion(e: React.FormEvent) {
    e.preventDefault();
    setFallo(null);
    setHecha(null);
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
    setFallo(null);
    setHecha(null);
    setQuitando(null);
    const r = await llamar(`/api/ubicaciones/${encodeURIComponent(u.id)}`, { metodo: "DELETE" });
    if (r.error) return setFallo(mensaje(r));
    setHecha(t("a.cue_ubi_quitada", { nombre: textoUbicacion(u) }));
    ubicaciones.recargar();
    marca.recargar();
    cuentas.refrescar();
  }

  async function elegirDeMarca(valor: string) {
    setFallo(null);
    setHecha(null);
    const r = await llamar("/api/marca", { metodo: "PUT", cuerpo: { ubicacion_defecto_id: ubicacionElegida(valor) } });
    if (r.error) return setFallo(mensaje(r));
    marca.recargar();
  }

  async function elegirDeCuenta(id: string, valor: string) {
    setFallo(null);
    setHecha(null);
    const r = await llamar(`/api/cuentas/${id}`, { metodo: "PUT", cuerpo: { ubicacion_id: ubicacionElegida(valor) } });
    if (r.error) return setFallo(mensaje(r));
    cuentas.refrescar(); // sin desmontar la tabla: no se pierde lo que se escribe en otra fila
  }

  /** Metas diarias (0037): se guardan al salir del campo si cambiaron; vacío = sin meta. */
  async function guardarMeta(c: Cuenta, campo: "meta_reels_dia" | "meta_trials_dia", valor: string) {
    const nuevo = valor.trim() === "" ? null : Number(valor);
    if (nuevo === (c[campo] ?? null)) return;
    setFallo(null);
    setHecha(null);
    const r = await llamar(`/api/cuentas/${c.id}`, { metodo: "PUT", cuerpo: { [campo]: nuevo } });
    if (r.error) return setFallo(mensaje(r));
    setHecha(t("a.cue_meta_hecha", { usuario: c.usuario }));
    cuentas.refrescar(); // sin desmontar la tabla: no se pierde la meta que se escribe en otra fila
  }
  const metas = (c: Cuenta) => <MetasCuenta cuenta={c} alGuardar={(campo, v) => void guardarMeta(c, campo, v)} />;

  async function anadir(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setFallo(null);
    setHecha(null);
    const r = await llamar<{ cuenta: Cuenta }>("/api/cuentas", { metodo: "POST", cuerpo: cuerpoCuenta(usuario, zernio) });
    setGuardando(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    setHecha(t("a.cue_hecha", { usuario: r.datos.cuenta.usuario }));
    setUsuario("");
    setZernio("");
    cuentas.recargar();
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

  return (
    <section className="entra flex flex-col gap-4" aria-labelledby="titulo-pantalla">
      <div>
        {/* El título se ve en la cabecera azul: aquí solo para lectores de pantalla. */}
        <h1 id="titulo-pantalla" className="sr-only">{t("a.cue_titulo")}</h1>
        <p className="sub">{t(central ? "v2.f3a.sub" : "a.cue_sub")}</p>
      </div>

      {central ? (
        <CuentasCentral
          cuentas={lista}
          central={central}
          cliente={marca.carga.cargando ? null : (marca.carga.datos?.nombre ?? null)}
          soloLectura={soloLectura}
          metas={(c, editable) => <MetasCuenta cuenta={c} alGuardar={editable ? (campo, v) => void guardarMeta(c, campo, v) : undefined} />}
          opciones={opciones}
          ubicaciones={ubis}
          alAvisar={(f, h) => {
            setFallo(f);
            setHecha(h);
          }}
          recargar={cuentas.recargar}
        />
      ) : (
      <>

      <div className="vidrio tarjeta">
        <h2 className="mb-2 text-base font-bold">{t("a.cue_lista")}</h2>
        {cuentas.carga.cargando ? (
          <Esqueleto filas={2} />
        ) : cuentas.carga.fallo ? (
          <AvisoFallo tipo={cuentas.carga.fallo} reintentar={cuentas.recargar} />
        ) : lista.length === 0 ? (
          <p className="vacio">{t("a.cue_vacio")}</p>
        ) : (
          <>
          {/* Móvil (375 px): una fila por cuenta, apilada, en lugar de la tabla. */}
          <ul className="flex flex-col sm:hidden">
            {lista.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 border-b border-[var(--borde)] py-3 last:border-b-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="red ig flex-none" role="img" aria-label="Instagram" title="Instagram">IG</span>
                  <b className="min-w-0 flex-1 [overflow-wrap:break-word]">@<UsuarioPartible usuario={c.usuario} /></b>
                  <span className={`chip ${c.estado === "activa" ? "ok" : "aviso"}`}>{t(`a.cue_estado_${c.estado}`)}</span>
                </div>
                {c.zernio_cuenta_id ? (
                  <span className="sub [overflow-wrap:anywhere]">Zernio: <span className="clave">{c.zernio_cuenta_id}</span></span>
                ) : (
                  <span><span className="chip aviso !whitespace-normal">{t("a.cue_sin_zernio")}</span></span>
                )}
                <label className="flex flex-col gap-1.5">
                  <span className={ET}>{t("a.cue_ubi_de_cuenta", { usuario: c.usuario })}</span>
                  <select value={c.ubicacion_id ?? ""} onChange={(e) => void elegirDeCuenta(c.id, e.target.value)} className="max-w-full">
                    <option value="">{t("a.cue_ubi_usar_marca")}</option>
                    {opciones}
                  </select>
                </label>
                {metas(c)}
              </li>
            ))}
          </ul>
          <div className="relative hidden overflow-x-auto sm:block">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t("f5.cue_col_cuenta")}</th>
                  <th scope="col">Zernio</th>
                  <th scope="col">{t("f5.cue_col_ubicacion")}</th>
                  <th scope="col">{t("a.cue_col_metas")}</th>
                  <th scope="col">{t("f5.cue_col_estado")}</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((c) => (
                  <tr key={c.id}>
                    {/* Entre 640 y 1024 px la caja mide 574–702 px: el usuario (hasta 30 letras; baja tras «.» y «_») y el aviso sin Zernio se
                        parten en vez de empujar la ubicación y el estado fuera de la vista. */}
                    <td>
                      <span className="flex items-center gap-2">
                        <span className="red ig flex-none" role="img" aria-label="Instagram" title="Instagram">IG</span>
                        <b className="min-w-0 [overflow-wrap:break-word]">@<UsuarioPartible usuario={c.usuario} /></b>
                      </span>
                    </td>
                    <td>
                      {c.zernio_cuenta_id ? (
                        <span className="clave [overflow-wrap:anywhere]">{c.zernio_cuenta_id}</span>
                      ) : (
                        <span className="chip aviso !whitespace-normal">{t("a.cue_sin_zernio")}</span>
                      )}
                    </td>
                    <td className="min-w-[200px]">
                      <label className="block">
                        <span className="sr-only">{t("a.cue_ubi_de_cuenta", { usuario: c.usuario })}</span>
                        <select value={c.ubicacion_id ?? ""} onChange={(e) => void elegirDeCuenta(c.id, e.target.value)} className="max-w-full !py-2">
                          <option value="">{t("a.cue_ubi_usar_marca")}</option>
                          {opciones}
                        </select>
                      </label>
                    </td>
                    <td>{metas(c)}</td>
                    <td><span className={`chip ${c.estado === "activa" ? "ok" : "aviso"}`}>{t(`a.cue_estado_${c.estado}`)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      <div className="vidrio tarjeta">
        <h2 className="mb-1 flex items-center gap-2 text-base font-bold"><Plug />{t("a.cue_anadir")}</h2>
        <form className="flex flex-col gap-3" onSubmit={(e) => void anadir(e)}>
          <div className="rejilla g2 !gap-3">
            <label className="flex flex-col gap-1.5">
              <span className={ET}>{t("a.cue_usuario")}</span>
              <input value={usuario} onChange={(e) => setUsuario(e.target.value)} required maxLength={31} autoComplete="off" spellCheck={false} placeholder={t("a.cue_usuario_ejemplo")} aria-describedby="ayuda-usuario" />
              <span id="ayuda-usuario" className="sub">{t("a.cue_usuario_ayuda")}</span>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={ET}>{t("a.cue_zernio")}</span>
              <input value={zernio} onChange={(e) => setZernio(e.target.value)} maxLength={100} autoComplete="off" spellCheck={false} aria-describedby="ayuda-zernio" />
              <span id="ayuda-zernio" className="sub">{t("a.cue_zernio_ayuda")}</span>
            </label>
          </div>
          <div className="fila">
            <span className="sp" />
            <button type="submit" className="btn btn-primario" disabled={guardando || !usuario.trim()}><Plus />{guardando ? t("a.cue_guardando") : t("a.cue_boton")}</button>
          </div>
        </form>
      </div>
      </>
      )}

      {!soloLectura && (

      <div className="vidrio tarjeta">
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
    </section>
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

/** Modo central (F3a): tabla con pestañas por red, asignar, compartir, ubicación por cuenta o global, y alta de las 4 redes. */
function CuentasCentral({
  cuentas,
  central,
  cliente,
  soloLectura,
  metas,
  opciones,
  ubicaciones,
  alAvisar,
  recargar,
}: {
  cuentas: Cuenta[];
  central: DatosCentral;
  /** Nombre del cliente activo (su marca local se llama igual); null si no se sabe. */
  cliente: string | null;
  soloLectura: boolean;
  /** Las metas al día de una cuenta (20261229000100): editables solo para la dirección del cliente. */
  metas: (c: Cuenta, editable: boolean) => React.ReactNode;
  opciones: React.ReactNode;
  ubicaciones: Ubicacion[];
  alAvisar: (fallo: string | null, hecha: string | null) => void;
  recargar: () => void;
}) {
  const { t } = useIdioma();
  const [filtro, setFiltro] = useState<Red | null>(null);
  const [red, setRed] = useState<Red>("instagram");
  const [usuario, setUsuario] = useState("");
  const [zernio, setZernio] = useState("");
  const [clipper, setClipper] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [zernioDe, setZernioDe] = useState<Record<string, string>>({});
  const gestiona = !soloLectura && puede(central.rol, "conectar_cuentas");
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

  async function conectar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    alAvisar(null, null);
    const cuerpo: Record<string, unknown> = { red, usuario: usuario.trim() };
    if (gestiona && zernio.trim()) cuerpo.zernio_cuenta_id = zernio.trim();
    if (gestiona && clipper) cuerpo.clipper_id = clipper;
    const r = await llamar<{ cuenta: Cuenta }>("/api/cuentas", { metodo: "POST", cuerpo });
    setGuardando(false);
    if (r.error) return alAvisar(mensaje(r), null);
    alAvisar(null, t("v2.f3a.hecha", { usuario: r.datos.cuenta.usuario }));
    setUsuario("");
    setZernio("");
    recargar();
  }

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

      <div className="vidrio tarjeta">
        {visibles.length === 0 ? (
          <p className="vacio">{t(filtro ? "v2.f3a.vacio_red" : "v2.f3a.vacio")}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="min-w-[900px]">
              <thead>
                <tr>
                  <th scope="col">{t("v2.f3a.col_cuenta")}</th>
                  <th scope="col">{t("v2.f3a.col_cliente")}</th>
                  <th scope="col">{t("v2.f3a.col_clipper")}</th>
                  <th scope="col">{t("v2.f3a.col_seguidores")}</th>
                  <th scope="col">{t("v2.f3a.col_ubicacion")}</th>
                  <th scope="col">{t("v2.f3a.col_estado")}</th>
                  {/* Después de las columnas de la maqueta v2 (20261229000100). */}
                  <th scope="col">{t("a.cue_col_metas")}</th>
                  {!soloLectura && <th scope="col"><span className="sr-only">{t("v2.f3a.col_acciones")}</span></th>}
                </tr>
              </thead>
              <tbody>
                {visibles.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <span className="flex items-center gap-2">
                        <span className={`red ${SIGLA[c.red]} flex-none`} role="img" aria-label={redTexto(c.red)} title={redTexto(c.red)}>{SIGLA[c.red].toUpperCase()}</span>
                        <b className="min-w-0 [overflow-wrap:break-word]">@<UsuarioPartible usuario={c.usuario} /></b>
                        {c.compartida && <span className="chip gris">{t("v2.f3a.compartida")}</span>}
                      </span>
                      {/* S2-2: el id de Zernio lo pone quien conecta cuentas (el central no deja al clipper). */}
                      {!c.zernio_cuenta_id &&
                        (gestiona ? (
                          <form
                            className="mt-2 flex gap-2"
                            onSubmit={(e) => {
                              e.preventDefault();
                              void cambiar(c, { zernio_cuenta_id: (zernioDe[c.id] ?? "").trim() }, t("v2.f3a.zernio_hecho"));
                            }}
                          >
                            <input
                              aria-label={t("v2.f3a.zernio_de", { usuario: c.usuario })}
                              placeholder={t("a.cue_sin_zernio")}
                              value={zernioDe[c.id] ?? ""}
                              onChange={(e) => setZernioDe({ ...zernioDe, [c.id]: e.target.value })}
                              maxLength={100}
                              autoComplete="off"
                              spellCheck={false}
                              className="min-w-[180px] !py-1.5"
                            />
                            <button type="submit" className="btn btn-borde btn-peq" disabled={!(zernioDe[c.id] ?? "").trim()}>{t("v2.f3a.zernio_guardar")}</button>
                          </form>
                        ) : (
                          <span className="mt-1 block"><span className="chip aviso !whitespace-normal">{t("v2.f3a.zernio_lo_pone")}</span></span>
                        ))}
                    </td>
                    <td data-cliente>{cliente || "—"}</td>
                    <td>
                      {gestiona ? (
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
                      ) : (
                        <span>{c.clipper_id ? (nombres.get(c.clipper_id) ?? "—") : t("v2.f3a.sin_asignar")}</span>
                      )}
                    </td>
                    {/* Los seguidores no se guardan en la base local ni en el central (solo Zernio los sabe). */}
                    <td className="sub" data-seguidores>—</td>
                    {central.ubicacion_modo === "global" ? (
                      <td className="sub" data-ubicacion-global>{t("v2.f3a.ubi_global")}</td>
                    ) : (
                      <td className="min-w-[180px]">
                        {editable(c) ? (
                          <select
                            data-ubicacion
                            aria-label={t("a.cue_ubi_de_cuenta", { usuario: c.usuario })}
                            value={c.ubicacion_id ?? ""}
                            onChange={(e) => void cambiar(c, { ubicacion_id: ubicacionElegida(e.target.value) }, t("a.cue_ubi_titulo"))}
                            className="max-w-full !py-2"
                          >
                            <option value="">{t("a.cue_ubi_usar_marca")}</option>
                            {opciones}
                          </select>
                        ) : (
                          <span className="sub">{textoDe(c.ubicacion_id) ?? t("a.cue_ubi_usar_marca")}</span>
                        )}
                      </td>
                    )}
                    <td><span className={`chip ${c.estado === "activa" ? "ok" : "aviso"}`}>{t(`a.cue_estado_${c.estado}`)}</span></td>
                    <td>{metas(c, fijaMetas)}</td>
                    {!soloLectura && (
                      <td>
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
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="sub mt-3">{t("v2.f3a.ubi_ayuda")}</p>
      </div>

      {!soloLectura && (
        <div className="vidrio tarjeta">
          <h2 className="mb-1 flex items-center gap-2 text-base font-bold"><Plug />{t("v2.f3a.conectar")}</h2>
          <p className="sub mb-3">{t(gestiona ? "v2.f3a.conectar_sub" : "v2.f3a.conectar_sub_clipper")}</p>
          <form className="flex flex-col gap-3" onSubmit={(e) => void conectar(e)}>
            <div className="rejilla g2 !gap-3">
              <label className="flex flex-col gap-1.5">
                <span className={ET}>{t("v2.f3a.red")}</span>
                <select name="red" value={red} onChange={(e) => setRed(e.target.value as Red)}>
                  {REDES.map((r) => <option key={r} value={r}>{redTexto(r)}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={ET}>{t("v2.f3a.usuario")}</span>
                <input value={usuario} onChange={(e) => setUsuario(e.target.value)} required maxLength={51} autoComplete="off" spellCheck={false} aria-describedby="ayuda-usuario-v2" />
                <span id="ayuda-usuario-v2" className="sub">{t("v2.f3a.usuario_ayuda")}</span>
              </label>
              {gestiona && (
                <label className="flex flex-col gap-1.5">
                  <span className={ET}>{t("a.cue_zernio")}</span>
                  <input value={zernio} onChange={(e) => setZernio(e.target.value)} maxLength={100} autoComplete="off" spellCheck={false} />
                </label>
              )}
              {gestiona && (
                <label className="flex flex-col gap-1.5">
                  <span className={ET}>{t("v2.f3a.asignar")}</span>
                  <select name="clipper" value={clipper} onChange={(e) => setClipper(e.target.value)}>
                    <option value="">{t("v2.f3a.sin_asignar")}</option>
                    {central.clippers.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                  </select>
                </label>
              )}
            </div>
            <div className="fila">
              <span className="sp" />
              <button type="submit" className="btn btn-primario" disabled={guardando || !usuario.trim()}><Plug />{guardando ? t("a.cue_guardando") : t("v2.f3a.conectar")}</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
