"use client";
// «Añadir estilo» en Estilos (B6 opción A, regla 26): formulario multipart a POST /api/estilos. Sin transcripción, la API la hace
// con la muestra (202 + trabajo) y aquí se sigue con SeguirTrabajo.
// U1 (plan v2 §6): en cuanto el estilo está listo (con transcripción: al crearlo; sin ella: al acabar de transcribir) la app
// lanza sola la validación (POST /api/estilos/:id/validar, render local: no gasta créditos) y dice en qué punto va y si pasó.
// T1 (V2-FR-060): en modo central se elige su carpeta del menú (Viral por defecto o «+ Nueva carpeta»).
import { useRef, useState } from "react";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import { errorDeResultado } from "@/lib/pantallas-b";
import { problemasEstilo, claveErrorCrearEstilo, formularioEstilo, medirVideo, type EstiloLista } from "@/lib/edicion-ui";
import { llamar } from "@/lib/llamar";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { useIdioma } from "./Idioma";
import { Palette, Plus, Upload } from "lucide-react";
import { traducirError, type ErrorApi } from "@/lib/errores-ui";
import { carpetaElegida, CARPETA_POR_DEFECTO } from "@/lib/estilos-carpetas";
import { ElegirCarpeta, useCarpetasDeEstilos, type EleccionCarpeta } from "./EEstilosCarpetas";

type Respuesta = { estilo: EstiloLista; trabajo_id?: string } | { error?: ErrorApi };

/** Lo último que pasó al añadir: lo creado, su transcripción (si la hace la app) y su validación automática. */
interface Hecho {
  id: string;
  nombre: string;
  trabajo?: string;
  fin?: TrabajoVisto;
  /** U1: la validación que lanza la app sola: su trabajo, cómo acabó o por qué no empezó. */
  validando?: boolean;
  prueba?: string;
  finPrueba?: TrabajoVisto;
  falloPrueba?: string;
}

export function EAnadirEstilo({ alCambiar }: { alCambiar: () => void }) {
  const { t, idioma } = useIdioma();
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState("");
  const [spec, setSpec] = useState<File | null>(null);
  const [muestra, setMuestra] = useState<File | null>(null);
  // R3-11: la duración de la muestra se mide al elegirla, para avisar de los 15 s sin subirla.
  const [duracionMuestra, setDuracionMuestra] = useState<number | null>(null);
  const [transcripcion, setTranscripcion] = useState<File | null>(null);
  const [capturas, setCapturas] = useState<File[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hechos, setHechos] = useState<Hecho[]>([]);
  const formulario = useRef<HTMLFormElement>(null);
  const carpetas = useCarpetasDeEstilos();
  const [carpeta, setCarpeta] = useState<EleccionCarpeta>({ seleccion: CARPETA_POR_DEFECTO, nueva: "" });
  const conCarpeta = carpetas?.central === true;
  const carpetaLista = conCarpeta ? carpetaElegida(carpeta.seleccion, carpeta.nueva) : null;
  const muestraElegida = useRef<File | null>(null);

  const datos = { nombre, spec, muestra, transcripcion, capturas, duracionMuestra, carpeta: carpetaLista };
  const problemas = problemasEstilo(datos);
  // Los avisos de nombre y archivos que faltan solo se enseñan si se intenta enviar; los de tamaño, en cuanto se eligen.
  const [intentado, setIntentado] = useState(false);
  const visibles = intentado ? problemas : problemas.filter((p) => p !== "e.add_err_nombre" && p !== "e.add_err_spec" && p !== "e.add_err_muestra");

  function elegirMuestra(f: File | null) {
    setMuestra(f);
    setDuracionMuestra(null);
    muestraElegida.current = f;
    // Solo cuenta la medida del último archivo elegido.
    if (f) void medirVideo(f).then((d) => muestraElegida.current === f && setDuracionMuestra(d));
  }

  function limpiar() {
    setNombre("");
    setSpec(null);
    setMuestra(null);
    setDuracionMuestra(null);
    muestraElegida.current = null;
    setTranscripcion(null);
    setCapturas([]);
    setCarpeta({ seleccion: CARPETA_POR_DEFECTO, nueva: "" });
    setIntentado(false);
    formulario.current?.reset();
  }

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    setIntentado(true);
    setFallo(null);
    if (problemas.length) return;
    if (conCarpeta && !carpetaLista) return setFallo(t("v2.f7.nueva_mal"));
    setEnviando(true);
    let estado = 0;
    let json: Respuesta | null = null;
    try {
      const r = await fetch("/api/estilos", { method: "POST", body: formularioEstilo(datos), credentials: "same-origin", cache: "no-store" });
      estado = r.status;
      json = (await r.json().catch(() => null)) as Respuesta | null;
    } catch {
      /* sin red: se dice abajo */
    }
    setEnviando(false);
    if (json && "estilo" in json) {
      const { id, nombre: creado } = json.estilo;
      setHechos((h) => [{ id, nombre: creado, trabajo: json.trabajo_id }, ...h]);
      limpiar();
      setAbierto(false);
      alCambiar();
      // Con transcripción ya está listo: se valida ahora. Sin ella, al acabar de transcribir (terminado).
      if (!json.trabajo_id) void validar(id);
      return;
    }
    const error: ErrorApi = (json && "error" in json && json.error) || { codigo: estado === 401 ? "sin_sesion" : "error_red", mensaje: "" };
    const clave = claveErrorCrearEstilo(error.codigo);
    // Regla 41: con la interfaz en inglés, el mensaje en inglés del servidor (más preciso) si lo trae; lo elige traducirError.
    if (idioma === "en" && error.mensaje_en) return setFallo(traducirError(error, idioma).mensaje);
    setFallo(clave ? t(clave) : error.mensaje || t("app.error_red"));
  }

  const cambiar = (id: string, cambio: Partial<Hecho>) => setHechos((h) => h.map((x) => (x.id === id ? { ...x, ...cambio } : x)));

  async function validar(id: string) {
    cambiar(id, { validando: true });
    const r = await llamar<{ trabajo_id: string }>(`/api/estilos/${encodeURIComponent(id)}/validar`, { metodo: "POST" });
    if (!r.error) return cambiar(id, { validando: false, prueba: r.datos.trabajo_id });
    const motivo = r.error.codigo === "error_red" ? t("app.error_red") : idioma === "en" && r.error.mensaje_en ? traducirError(r.error, idioma).mensaje : r.error.mensaje;
    cambiar(id, { validando: false, falloPrueba: motivo });
  }

  function terminado(trabajo: string, fin: TrabajoVisto) {
    const h = hechos.find((x) => x.trabajo === trabajo);
    setHechos((lista) => lista.map((x) => (x.trabajo === trabajo ? { ...x, fin } : x)));
    alCambiar();
    if (h && fin.estado === "hecho") void validar(h.id);
  }

  function probado(id: string, finPrueba: TrabajoVisto) {
    cambiar(id, { finPrueba });
    alCambiar();
  }

  const campoArchivo = (id: string, etiqueta: Parameters<typeof t>[0], ayuda: Parameters<typeof t>[0], accept: string, alElegir: (f: FileList | null) => void, multiple = false) => (
    <div className="min-w-0">
      <label className="et" htmlFor={id}>{t(etiqueta)}</label>
      <input id={id} type="file" accept={accept} multiple={multiple} className="min-w-0 max-w-full" aria-describedby={`${id}-ayuda`} onChange={(e) => alElegir(e.target.files)} />
      <p id={`${id}-ayuda`} className="sub mt-1">{t(ayuda)}</p>
    </div>
  );

  return (
    <div className="vidrio tarjeta">
      <div className="fila">
        <h2 className="flex items-center gap-2.5 text-lg font-semibold">
          <Palette className="text-[var(--primario)]" aria-hidden="true" />
          {t("e.add_titulo")}
        </h2>
        <span className="sp" />
        {!abierto && (
          <button type="button" data-anadir-estilo className="btn btn-primario" onClick={() => setAbierto(true)}>
            <Plus aria-hidden="true" />
            {t("e.add_abrir")}
          </button>
        )}
      </div>
      <p className="sub mt-2">{t("v2.f7.add_sub")}</p>

      {abierto && (
        <form ref={formulario} onSubmit={enviar} className="mt-2 flex flex-col" noValidate>
          <label className="et" htmlFor="estilo-nombre">{t("e.add_nombre")}</label>
          <input id="estilo-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} autoComplete="off" />
          {conCarpeta && (
            <>
              <ElegirCarpeta id="estilo-carpeta" rutas={carpetas.rutas} valor={carpeta} alCambiar={setCarpeta} disabled={enviando} />
              <p className="sub mt-1">{t("v2.f7.carpeta_ayuda")}</p>
            </>
          )}
          <div className="grid gap-x-3 sm:grid-cols-2">
            {campoArchivo("estilo-spec", "e.add_spec", "e.add_spec_ayuda", "application/json,.json", (f) => setSpec(f?.[0] ?? null))}
            {campoArchivo("estilo-muestra", "e.add_muestra", "e.add_muestra_ayuda", "video/mp4,.mp4", (f) => elegirMuestra(f?.[0] ?? null))}
            {campoArchivo("estilo-transcripcion", "e.add_transcripcion", "e.add_transcripcion_ayuda", "application/json,.json", (f) => setTranscripcion(f?.[0] ?? null))}
            {campoArchivo("estilo-capturas", "e.add_capturas", "e.add_capturas_ayuda", "image/png,image/jpeg,image/webp", (f) => setCapturas(f ? Array.from(f) : []), true)}
          </div>
          {visibles.length > 0 && (
            <ul role="alert" className="aviso-caja mt-3 flex flex-col gap-1">
              {visibles.map((p) => <li key={p}>{t(p)}</li>)}
            </ul>
          )}
          {fallo && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{fallo}</p>}
          <div className="fila mt-[18px]">
            <span className="sp" />
            <button
              type="button"
              className="btn btn-borde"
              disabled={enviando}
              onClick={() => {
                limpiar();
                setFallo(null);
                setAbierto(false);
              }}
            >
              {t("e.add_cerrar")}
            </button>
            <button className="btn btn-primario" disabled={enviando}>
              <Upload aria-hidden="true" />
              {enviando ? t("e.add_enviando") : t("e.add_boton")}
            </button>
          </div>
        </form>
      )}

      {hechos.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2">
          {hechos.map((h, i) => (
            <li key={`${h.id}-${i}`} className="flex flex-col gap-2" data-estilo-creado={h.id}>
              {h.trabajo && !h.fin && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium [overflow-wrap:anywhere]">{t("v2.f7.auto_transcribiendo", { nombre: h.nombre })}</span>
                  <SeguirTrabajo id={h.trabajo} alTerminar={(fin) => terminado(h.trabajo as string, fin)} />
                </div>
              )}
              {h.fin?.estado === "fallido" && (
                <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("e.add_tr_fallida", { nombre: h.nombre, error: errorDeResultado(h.fin.resultado, idioma) ?? t("trabajo.fallido") })}</p>
              )}
              {(h.validando || (h.prueba && !h.finPrueba)) && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium [overflow-wrap:anywhere]">{t("v2.f7.auto_validando", { nombre: h.nombre })}</span>
                  {h.prueba && <SeguirTrabajo id={h.prueba} alTerminar={(fin) => probado(h.id, fin)} />}
                </div>
              )}
              {h.finPrueba?.estado === "hecho" && <p role="status" className="aviso-caja info [overflow-wrap:anywhere]">{t("v2.f7.auto_validado", { nombre: h.nombre })}</p>}
              {h.finPrueba?.estado === "fallido" && (
                <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("v2.f7.auto_no_pasa", { nombre: h.nombre, error: errorDeResultado(h.finPrueba.resultado, idioma) ?? t("trabajo.fallido") })}</p>
              )}
              {h.falloPrueba && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("v2.f7.auto_no_lanzada", { nombre: h.nombre, error: h.falloPrueba })}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
