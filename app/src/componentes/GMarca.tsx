"use client";
// Pantalla Mi marca (A5, FR-007): nombre, tono, cliente ideal, oferta y competencia (GET/PUT /api/marca) y subida de documentos
// PDF, DOCX, TXT o MD por tipo, también el tono (POST /api/marca/archivos, hasta 50 MB). De PDF todavía no se extrae el texto, y se dice.
// Debajo, la música de la marca (GMusicaMarca, regla 55).
import { LogoMaestria, LogoPropio } from "./Cabecera";
import { useEffect, useRef, useState } from "react";
import type { Marca } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import { traducirError, type ErrorApi } from "@/lib/errores-ui";
import {
  ACEPTA_ARCHIVO_MARCA,
  CAMPOS_TEXTO_MARCA,
  LIMITES_MARCA,
  MAXIMO_ARCHIVO_MARCA_BYTES,
  TIPOS_ARCHIVO_MARCA,
  cuerpoMarca,
  formularioArchivo,
  revisarArchivoMarca,
  type FormMarca,
  type TipoArchivoMarca,
} from "@/lib/configuracion-ui";
import { traducir, type ClaveTexto, type IdiomaInterfaz } from "@/i18n/textos";
import { numero } from "@/lib/formato-graficos";
import { FileCheck, FileWarning, Gift, Radar, RotateCcw, Save, Upload, Users, type LucideIcon } from "lucide-react";
import { AvisoFallo } from "./Estados";
import { Esqueleto } from "./Logs";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";
import { EVENTO_LOGO } from "./Cabecera";
import { GColoresMarca } from "./GColoresMarca";
import { GMusicaMarca } from "./GMusicaMarca";
import { GProgresoMarca } from "./GProgresoMarca";

const MAXIMO_LOGO_BYTES = 2 * 1024 * 1024;

/** Se lanza al subir un documento: el perfil vuelve a leer GET /api/marca/archivos y lo enseña en su tarjeta. */
export const EVENTO_ARCHIVOS_MARCA = "mclips:archivos-marca";
/** Un documento de GET /api/marca/archivos (sin su texto). `nombre` null = subido antes de la migración 0007. */
interface ArchivoMarcaLista { id: string; tipo: TipoArchivoMarca; nombre: string | null; con_texto: boolean; creado_en: string }

/** Etiqueta de campo como `label.et` de la maqueta (12 px, seminegrita, texto-2). */
const ET = "text-[12px] font-semibold text-[var(--texto-2)]";
/** Icono de cada bloque de texto, como en la maqueta (Cliente ideal, Oferta, Competencia). */
const ICONO_CAMPO: Partial<Record<(typeof CAMPOS_TEXTO_MARCA)[number], LucideIcon>> = { cliente_ideal: Users, oferta: Gift, competencia: Radar };

const VACIO: FormMarca = { nombre: "", tono: "", cliente_ideal: "", oferta: "", competencia: "" };

/** PUT /api/marca y, si sale bien, avisa a la cabecera (EVENTO_LOGO) para que enseñe el nombre nuevo sin cambiar de pantalla (FR-006). */
export async function guardarPerfilMarca(cuerpo: FormMarca) {
  const r = await llamar<Marca>("/api/marca", { metodo: "PUT", cuerpo });
  if (!r.error) window.dispatchEvent(new Event(EVENTO_LOGO));
  return r;
}

/** «1.200 de 50.000 caracteres» / «1,200 of 50,000 characters»: numero() pone el separador de miles también en 4 cifras. */
export function contadorCaracteres(n: number, idioma: IdiomaInterfaz): string {
  return traducir(idioma, "g.mar_caracteres", { n: numero(n, idioma), max: numero(LIMITES_MARCA.texto, idioma) });
}

function Perfil() {
  const { t, idioma } = useIdioma();
  const marca = useCarga<Marca>("/api/marca");
  const [f, setF] = useState<FormMarca>(VACIO);
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState(false);
  const docs = useCarga<{ archivos: ArchivoMarcaLista[] }>("/api/marca/archivos");
  const { refrescar: refrescarDocs } = docs;

  useEffect(() => {
    window.addEventListener(EVENTO_ARCHIVOS_MARCA, refrescarDocs);
    return () => window.removeEventListener(EVENTO_ARCHIVOS_MARCA, refrescarDocs);
  }, [refrescarDocs]);

  useEffect(() => {
    if (marca.carga.cargando || !marca.carga.datos) return;
    const m = marca.carga.datos;
    setF({ nombre: m.nombre, tono: m.tono ?? "", cliente_ideal: m.cliente_ideal ?? "", oferta: m.oferta ?? "", competencia: m.competencia ?? "" });
  }, [marca.carga]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setFallo(null);
    setHecho(false);
    const c = cuerpoMarca(f);
    if (!c.ok) {
      if (c.error === "texto_largo") return setFallo(t("g.mar_texto_largo", { campo: t(`g.mar_${c.campo}` as ClaveTexto) }));
      return setFallo(t(c.error === "nombre_vacio" ? "g.mar_nombre_vacio" : "g.mar_nombre_largo"));
    }
    setGuardando(true);
    const r = await guardarPerfilMarca(c.cuerpo);
    setGuardando(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    setF((x) => ({ ...x, nombre: r.datos.nombre }));
    setHecho(true);
  }

  // Los documentos subidos de cada tipo, como chips a la derecha del título (maqueta: «oferta.pdf» con file-check).
  const documentos = (campo: (typeof CAMPOS_TEXTO_MARCA)[number]) => {
    const lista = docs.carga.cargando || docs.carga.fallo ? [] : docs.carga.datos!.archivos.filter((a) => a.tipo === campo);
    return lista.map((a) => {
      const Icono = a.con_texto ? FileCheck : FileWarning;
      return (
        <span key={a.id} className={`chip ${a.con_texto ? "ok" : "aviso"} max-w-full [overflow-wrap:anywhere]`} title={a.con_texto ? undefined : t("g.mar_doc_sin_texto")}>
          <Icono className="i14" />{a.nombre ?? t("g.mar_doc_sin_nombre")}
        </span>
      );
    });
  };

  const campoTexto = (campo: (typeof CAMPOS_TEXTO_MARCA)[number]) => {
    const Icono = ICONO_CAMPO[campo];
    const chips = documentos(campo);
    return (
      <label className="flex flex-col gap-2">
        <span className="flex flex-wrap items-center gap-2">
          {Icono ? (
            <span className="flex items-center gap-2 text-base font-bold"><Icono />{t(`g.mar_${campo}` as ClaveTexto)}</span>
          ) : (
            <span className={ET}>{t(`g.mar_${campo}` as ClaveTexto)}</span>
          )}
          {chips.length > 0 && <span className="sp" />}
          {chips}
        </span>
        <textarea
          value={f[campo]}
          onChange={(e) => setF({ ...f, [campo]: e.target.value })}
          rows={campo === "tono" ? 2 : 4}
          maxLength={LIMITES_MARCA.texto}
          aria-describedby={`ayuda-${campo}`}
        />
        <span id={`ayuda-${campo}`} className="sub flex flex-wrap justify-between gap-2">
          <span>{t(`g.mar_${campo}_ayuda` as ClaveTexto)}</span>
          <span>{contadorCaracteres(f[campo].length, idioma)}</span>
        </span>
      </label>
    );
  };

  if (marca.carga.cargando || marca.carga.fallo) {
    return (
      <div className="vidrio tarjeta">
        <h2 className="mb-3 text-base font-bold">{t("g.mar_perfil")}</h2>
        {marca.carga.cargando ? <Esqueleto filas={4} /> : <AvisoFallo tipo={marca.carga.fallo!} reintentar={marca.recargar} />}
      </div>
    );
  }

  return (
    <form className="flex min-w-0 flex-col gap-4" onSubmit={(e) => void guardar(e)} aria-labelledby="titulo-perfil">
      <div id="marca-tono" className="vidrio tarjeta flex scroll-mt-4 flex-col gap-3">
        <h2 id="titulo-perfil" className="text-base font-bold">{t("g.mar_perfil")}</h2>
        <label className="flex flex-col gap-1.5">
          <span className={ET}>{t("g.mar_nombre")}</span>
          <input value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} required maxLength={LIMITES_MARCA.nombre} autoComplete="organization" />
        </label>
        {campoTexto("tono")}
      </div>
      {CAMPOS_TEXTO_MARCA.filter((c) => c !== "tono").map((campo) => (
        <div key={campo} id={`marca-${campo}`} className="vidrio tarjeta scroll-mt-4">{campoTexto(campo)}</div>
      ))}
      <div className="fila">
        <span className="sp" />
        <button type="submit" className="btn btn-primario" disabled={guardando}><Save />{guardando ? t("g.mar_guardando") : t("g.mar_guardar")}</button>
      </div>
      {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
      {hecho && <p role="status" className="aviso-caja info">{t("g.mar_guardado")}</p>}
    </form>
  );
}

function Archivos() {
  const { t, idioma } = useIdioma();
  const [tipo, setTipo] = useState<TipoArchivoMarca>("cliente_ideal");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  async function subir(e: React.FormEvent) {
    e.preventDefault();
    setFallo(null);
    setHecho(null);
    if (!archivo) return;
    const rev = revisarArchivoMarca(archivo.name);
    if (!rev.ok) return setFallo(t("g.mar_archivo_mal"));
    if (archivo.size > MAXIMO_ARCHIVO_MARCA_BYTES) return setFallo(t("g.mar_archivo_grande"));
    setSubiendo(true);
    let r: { error?: { codigo: string; mensaje: string; mensaje_en?: string }; datos?: { texto_extraido: string | null } };
    try {
      const res = await fetch("/api/marca/archivos", { method: "POST", body: formularioArchivo(tipo, archivo), credentials: "same-origin", cache: "no-store" });
      const json = await res.json().catch(() => null);
      r = res.ok ? { datos: json } : { error: json?.error ?? { codigo: "error_red", mensaje: "" } };
    } catch {
      r = { error: { codigo: "error_red", mensaje: "" } };
    }
    setSubiendo(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : (idioma === "en" && r.error.mensaje_en) || r.error.mensaje);
    setHecho(t(r.datos?.texto_extraido !== null ? "g.mar_subido_texto" : "g.mar_subido_sin_texto", { nombre: archivo.name }));
    setArchivo(null);
    if (entrada.current) entrada.current.value = "";
    window.dispatchEvent(new Event(EVENTO_ARCHIVOS_MARCA));
  }

  return (
    <div className="vidrio tarjeta">
      <h2 className="flex items-center gap-2 text-base font-bold"><Upload />{t("g.mar_archivos")}</h2>
      <p className="sub mt-1">{t("g.mar_archivos_sub")}</p>
      <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => void subir(e)}>
        <label className="flex flex-col gap-1.5">
          <span className={ET}>{t("g.mar_tipo")}</span>
          <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoArchivoMarca)}>
            {TIPOS_ARCHIVO_MARCA.map((x) => (
              <option key={x} value={x}>{t(`g.mar_${x}` as ClaveTexto)}</option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className={ET}>{t("g.mar_archivo")}</span>
          <input ref={entrada} type="file" accept={ACEPTA_ARCHIVO_MARCA} className="min-w-0 max-w-full" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
        </label>
        <div>
          <button type="submit" className="btn btn-primario" disabled={!archivo || subiendo}><Upload />{subiendo ? t("g.mar_subiendo") : t("g.mar_subir")}</button>
        </div>
        {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
        {hecho && <p role="status" className="aviso-caja info [overflow-wrap:anywhere]">{hecho}</p>}
      </form>
    </div>
  );
}

/**
 * Fila del logo en Mi marca: el logo, la frase y «Volver al de Maestria» si hay logo propio.
 * Logo y frase van juntos en un grupo con ancho mínimo (basis-56): si el botón no cabe al lado (375 px), baja a otra línea
 * en vez de apretar la frase en una columna estrecha.
 */
export function FilaLogo({ ruta, ocupado, alQuitar }: { ruta: string | null; ocupado: "subir" | "quitar" | null; alQuitar: () => void }) {
  const { t } = useIdioma();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
        {/* La ruta va en la URL para que el navegador no reutilice el logo anterior. */}
        {ruta ? (
          <LogoPropio src={`/api/marca/logo?r=${encodeURIComponent(ruta)}`} alt={t("g.mar_logo_alt")} className="h-16 w-16 !rounded-[18px]" />
        ) : (
          <LogoMaestria className="h-16 w-16 !rounded-[18px]" etiqueta={t("g.mar_logo_alt")} />
        )}
        <p className="min-w-0 flex-1">{t(ruta ? "g.mar_logo_propio" : "g.mar_logo_maestria")}</p>
      </div>
      {ruta && (
        <button type="button" className="btn btn-borde btn-peq" disabled={ocupado !== null} onClick={alQuitar}>
          <RotateCcw className="i14" />
          {ocupado === "quitar" ? t("g.mar_logo_quitando") : t("g.mar_logo_quitar")}
        </button>
      )}
    </div>
  );
}

/** Logo de la marca (regla 23, FR-006): subir PNG/JPEG/WebP (≤ 2 MB), verlo y «Volver al de Maestria». */
function Logo() {
  const { t, idioma } = useIdioma();
  const marca = useCarga<Marca>("/api/marca");
  const [ruta, setRuta] = useState<string | null>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [ocupado, setOcupado] = useState<"subir" | "quitar" | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!marca.carga.cargando && marca.carga.datos) setRuta(marca.carga.datos.logo_ruta);
  }, [marca.carga]);

  function cambiado(m: Marca, aviso: string) {
    setRuta(m.logo_ruta);
    setHecho(aviso);
    window.dispatchEvent(new Event(EVENTO_LOGO));
  }

  async function subir(e: React.FormEvent) {
    e.preventDefault();
    setFallo(null);
    setHecho(null);
    if (!archivo) return;
    if (archivo.size > MAXIMO_LOGO_BYTES) return setFallo(t("g.mar_logo_grande"));
    setOcupado("subir");
    const form = new FormData();
    form.set("archivo", archivo);
    let r: { error?: ErrorApi; datos?: Marca };
    try {
      const res = await fetch("/api/marca/logo", { method: "POST", body: form, credentials: "same-origin", cache: "no-store" });
      const json = await res.json().catch(() => null);
      r = res.ok ? { datos: json } : { error: json?.error ?? { codigo: "error_red", mensaje: "" } };
    } catch {
      r = { error: { codigo: "error_red", mensaje: "" } };
    }
    setOcupado(null);
    // U6-5: en el idioma de la interfaz (mensaje_en o el texto del código), como GMusicaMarca.
    if (r.error || !r.datos) return setFallo(r.error?.codigo === "error_red" || !r.error ? t("app.error_red") : traducirError(r.error, idioma).mensaje);
    setArchivo(null);
    if (entrada.current) entrada.current.value = "";
    cambiado(r.datos, t("g.mar_logo_subido"));
  }

  async function quitar() {
    setFallo(null);
    setHecho(null);
    setOcupado("quitar");
    const r = await llamar<Marca>("/api/marca/logo", { metodo: "DELETE" });
    setOcupado(null);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    cambiado(r.datos, t("g.mar_logo_quitado"));
  }

  return (
    <div id="marca-logo" className="vidrio tarjeta scroll-mt-4">
      <h2 className="titulo-seccion">{t("g.mar_logo")}</h2>
      <p className="sub mt-2">{t("g.mar_logo_sub")}</p>
      {marca.carga.cargando ? (
        <div className="mt-3"><Esqueleto filas={2} alto="h-16" /></div>
      ) : marca.carga.fallo ? (
        <AvisoFallo tipo={marca.carga.fallo} reintentar={marca.recargar} />
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          <FilaLogo ruta={ruta} ocupado={ocupado} alQuitar={() => void quitar()} />
          <form className="flex flex-col gap-3" onSubmit={(e) => void subir(e)}>
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className={ET}>{t("g.mar_logo_archivo")}</span>
              <input ref={entrada} type="file" accept="image/png,image/jpeg,image/webp" className="min-w-0 max-w-full" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
            </label>
            <div>
              <button type="submit" className="btn btn-primario" disabled={!archivo || ocupado !== null}>
                <Upload />
                {ocupado === "subir" ? t("g.mar_logo_subiendo") : t("g.mar_logo_subir")}
              </button>
            </div>
          </form>
          {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
          {hecho && <p role="status" className="aviso-caja info">{hecho}</p>}
        </div>
      )}
    </div>
  );
}

export function GMarca() {
  const { t } = useIdioma();
  return (
    <section className="entra flex flex-col gap-4" aria-labelledby="titulo-pantalla">
      <div>
        {/* El título se ve en la cabecera azul: aquí solo para lectores de pantalla. */}
        <h1 id="titulo-pantalla" className="sr-only">{t("g.mar_titulo")}</h1>
        <p className="sub">{t("g.mar_sub")}</p>
      </div>
      <GProgresoMarca />
      {/* Como la maqueta: a la izquierda el logo (Branding); a la derecha el perfil, sus textos y la subida de documentos. */}
      <div className="grid items-start gap-4 min-[1100px]:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4 min-[1100px]:sticky min-[1100px]:top-3"><Logo /><GColoresMarca /></div>
        <div className="flex min-w-0 flex-col gap-4">
          <Perfil />
          <Archivos />
          <GMusicaMarca />
        </div>
      </div>
    </section>
  );
}
