"use client";
// Front fácil, Fase 5 (maqueta v3, V.estilos): «Copia el estilo de un reel viral» en 3 pasos visibles.
//  1. Pegar el enlace (y el nombre; en modo central, la carpeta del menú, T1) → vista previa con el gasto → CConfirmarGasto
//     (1 crédito de ScrapeCreators, la misma caja que Competencia) → trabajo `estilo_enlace`.
//  2. «Analizamos»: fases visibles sacadas del paso real del trabajo (lib/estilos-pantalla.ts) y, al terminar, la prueba
//     en un vídeo tuyo: el clip o bruto transcrito más reciente como muestra y su validación (sin créditos), como Competencia.
//  3. «Compara y guarda»: EComparar con el original y tu vídeo, el interruptor y lo que se copió.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Clapperboard, Save, Sparkles, WandSparkles } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { seguirTrabajo, ErrorSeguimiento, type TrabajoVisto } from "@/lib/seguir-trabajo";
import { errorDeResultado } from "@/lib/pantallas-b";
import { traducirError, type ErrorApi } from "@/lib/errores-ui";
import { avisosIdioma } from "@/lib/publicar-ui";
import { opcionesMuestra, pareceReelInstagram } from "@/lib/estilo-enlace-ui";
import { carpetaElegida, CARPETA_POR_DEFECTO } from "@/lib/estilos-carpetas";
import { FASES_ANALISIS, faseDelAnalisis } from "@/lib/estilos-pantalla";
import type { EstiloLista } from "@/lib/edicion-ui";
import { ElegirCarpeta, useCarpetasDeEstilos, type EleccionCarpeta } from "./EEstilosCarpetas";
import { CConfirmarGasto } from "./CConfirmarGasto";
import { EComparar } from "./EComparar";
import { enlaceUsar } from "./EDetalleEstilo";
import { useIdioma } from "./Idioma";

interface Previa {
  que_pasara: string;
  que_pasara_en?: string;
  coste_creditos: number;
  avisos: string[];
  avisos_en?: string[];
  token_confirmacion: string;
  requiere_confirmacion_extra: boolean;
}

interface Marcha {
  estilo_id: string;
  nombre: string;
  trabajo: string;
}

/** Sigue un trabajo de la cola (GET /api/trabajos/:id) y avisa de cada cambio y del final. */
function useSeguir(id: string | null, alCambiar: (t: TrabajoVisto) => void, alTerminar: (t: TrabajoVisto | null, error?: string) => void) {
  const avisos = useRef({ alCambiar, alTerminar });
  useEffect(() => {
    avisos.current = { alCambiar, alTerminar };
  });
  useEffect(() => {
    if (!id) return;
    const control = new AbortController();
    seguirTrabajo(id, { leer: (i) => llamar<TrabajoVisto>(`/api/trabajos/${encodeURIComponent(i)}`), alCambiar: (t) => avisos.current.alCambiar(t), senal: control.signal })
      .then((fin) => avisos.current.alTerminar(fin))
      .catch((e: unknown) => {
        if (!control.signal.aborted) avisos.current.alTerminar(null, e instanceof ErrorSeguimiento && e.codigo !== "error_red" ? e.message : undefined);
      });
    return () => control.abort();
  }, [id]);
}

export function EEstiloEnlace({ lista, alCambiar, alGuardar }: { lista: EstiloLista[] | null; alCambiar: () => void; alGuardar?: (id: string, nombre: string) => void }) {
  const { t, idioma } = useIdioma();
  const [url, setUrl] = useState("");
  const [nombre, setNombre] = useState("");
  const [preparando, setPreparando] = useState(false);
  const [previa, setPrevia] = useState<(Previa & { nombre: string }) | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const carpetas = useCarpetasDeEstilos();
  const [carpeta, setCarpeta] = useState<EleccionCarpeta>({ seleccion: CARPETA_POR_DEFECTO, nueva: "" });
  const conCarpeta = carpetas?.central === true;
  const carpetaLista = conCarpeta ? carpetaElegida(carpeta.seleccion, carpeta.nueva) : null;
  const botonCopiar = useRef<HTMLButtonElement>(null);

  // Pasos 2 y 3.
  const [marcha, setMarcha] = useState<Marcha | null>(null);
  const [visto, setVisto] = useState<TrabajoVisto | null>(null);
  const [prueba, setPrueba] = useState<string | null>(null);
  const [probandoBusca, setProbandoBusca] = useState(false);
  const [comparar, setComparar] = useState(false);
  const [aviso, setAviso] = useState<{ fallo: boolean; texto: string } | null>(null);

  const texto = (e: ErrorApi) => (e.codigo === "error_red" ? t("app.error_red") : traducirError(e, idioma).mensaje);
  const urlMal = url.trim() !== "" && !pareceReelInstagram(url);
  const paso = comparar ? 3 : marcha ? 2 : 1;

  async function verCoste(ev: React.FormEvent) {
    ev.preventDefault();
    setFallo(null);
    if (!pareceReelInstagram(url)) return setFallo(t("enl.url_mal"));
    if (conCarpeta && !carpetaLista) return setFallo(t("v2.f7.nueva_mal"));
    setPreparando(true);
    const r = await llamar<Previa>("/api/estilos/enlace/vista-previa", { metodo: "POST", cuerpo: { url: url.trim(), nombre: nombre.trim(), ...(carpetaLista ? { carpeta: carpetaLista } : {}) } });
    setPreparando(false);
    if (r.error) return setFallo(texto(r.error));
    setPrevia({ ...r.datos, nombre: nombre.trim() });
  }

  async function confirmar(confirmarTope: boolean) {
    if (!previa) return;
    setEnviando(true);
    const r = await llamar<{ trabajo_id: string; estilo_id: string }>("/api/estilos/enlace", {
      metodo: "POST",
      cuerpo: { confirmar: true, token_confirmacion: previa.token_confirmacion, ...(previa.requiere_confirmacion_extra ? { confirmar_tope: confirmarTope } : {}) },
    });
    setEnviando(false);
    const n = previa.nombre;
    setPrevia(null);
    if (r.error) return setFallo(texto(r.error));
    setUrl("");
    setNombre("");
    setCarpeta({ seleccion: CARPETA_POR_DEFECTO, nueva: "" });
    setAviso(null);
    setVisto(null);
    setMarcha({ estilo_id: r.datos.estilo_id, nombre: n, trabajo: r.datos.trabajo_id });
  }

  // Paso 2a: el análisis.
  useSeguir(marcha?.trabajo ?? null, setVisto, (fin, error) => {
    if (fin?.estado === "hecho") {
      setVisto(fin);
      alCambiar();
      void probar();
      return;
    }
    setFallo(t("est3.fallido", { error: (fin && errorDeResultado(fin.resultado, idioma)) ?? error ?? t("trabajo.fallido") }));
    setMarcha(null);
    alCambiar();
  });

  // Paso 2b: probarlo en tu vídeo más reciente (muestra + validar, sin créditos).
  async function probar() {
    if (!marcha) return;
    setProbandoBusca(true);
    const id = encodeURIComponent(marcha.estilo_id);
    const [c, b] = await Promise.all([llamar<{ clips: Parameters<typeof opcionesMuestra>[0] }>("/api/clips"), llamar<{ brutos: Parameters<typeof opcionesMuestra>[1] }>("/api/brutos")]);
    const primera = !c.error && !b.error ? opcionesMuestra(c.datos.clips, b.datos.brutos)[0] : undefined;
    if (!primera) {
      setProbandoBusca(false);
      setAviso({ fallo: false, texto: t("est3.sin_videos") });
      return setComparar(true);
    }
    const [tipo, vid] = primera.valor.split(":");
    const m = await llamar(`/api/estilos/${id}/muestra`, { metodo: "POST", cuerpo: tipo === "clip" ? { clip_id: vid } : { bruto_id: vid } });
    const v = m.error ? null : await llamar<{ trabajo_id: string }>(`/api/estilos/${id}/validar`, { metodo: "POST" });
    setProbandoBusca(false);
    const error = m.error ?? v?.error;
    if (error || !v || v.error) {
      setAviso({ fallo: true, texto: t("est3.prueba_fallida", { error: error ? texto(error) : t("trabajo.fallido") }) });
      alCambiar();
      return setComparar(true);
    }
    setPrueba(v.datos.trabajo_id);
  }

  useSeguir(prueba, () => {}, (fin, error) => {
    if (fin?.estado !== "hecho") setAviso({ fallo: true, texto: t("est3.prueba_fallida", { error: (fin && errorDeResultado(fin.resultado, idioma)) ?? error ?? t("trabajo.fallido") }) });
    setPrueba(null);
    alCambiar();
    setComparar(true);
  });

  function guardar() {
    if (marcha) alGuardar?.(marcha.estilo_id, marcha.nombre);
    setMarcha(null);
    setComparar(false);
    setAviso(null);
    setVisto(null);
  }

  const fase = prueba || probandoBusca || visto?.estado === "hecho" ? 4 : faseDelAnalisis(visto);
  const estilo = marcha ? lista?.find((e) => e.id === marcha.estilo_id) : undefined;
  const pasos = [t("est3.paso1"), t("est3.paso2"), t("est3.paso3")];

  return (
    <section className="vidrio tarjeta" data-estilo-enlace aria-labelledby="est3-accion">
      <div className="est3-accion">
        <span className="icono"><WandSparkles aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h2 id="est3-accion">{t("est3.accion_titulo")}</h2>
          <p className="sub mt-0.5">{t("est3.accion_sub")}</p>
        </div>
      </div>
      <ol className="est3-recorrido" aria-label={t("est3.recorrido")}>
        {pasos.map((p, i) => (
          <li key={p} aria-current={paso === i + 1 ? "step" : undefined} className={paso > i + 1 ? "hecho" : ""}>
            <i aria-hidden="true">{paso > i + 1 ? <Check className="i14" /> : i + 1}</i>
            {p}
            {i < 2 && <ChevronRight className="i14 text-[var(--texto-3)]" aria-hidden="true" />}
          </li>
        ))}
      </ol>

      {paso === 1 && (
        <form onSubmit={verCoste} className="flex flex-col" noValidate>
          <div className="grid gap-x-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="min-w-0">
              <label className="et !mt-0" htmlFor="enlace-url">{t("enl.url")}</label>
              <input id="enlace-url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" autoCapitalize="none" aria-describedby="enlace-url-ayuda" aria-invalid={urlMal || undefined} placeholder="https://www.instagram.com/reel/…" />
              <p id="enlace-url-ayuda" className="sub mt-1">{urlMal ? t("enl.url_mal") : t("enl.url_ayuda")}</p>
            </div>
            <div className="min-w-0">
              <label className="et !mt-0" htmlFor="enlace-nombre">{t("enl.nombre")}</label>
              <input id="enlace-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} autoComplete="off" />
            </div>
            {conCarpeta && (
              <div className="min-w-0">
                <ElegirCarpeta id="enlace-carpeta" rutas={carpetas.rutas} valor={carpeta} alCambiar={setCarpeta} disabled={preparando || enviando || !!previa} />
                <p className="sub mt-1">{t("v2.f7.carpeta_ayuda")}</p>
              </div>
            )}
          </div>
          <div className="fila mt-3">
            <p className="sub">{t("est3.coste_nota")}</p>
            <span className="sp" />
            <button ref={botonCopiar} className="btn btn-primario" data-enlace-coste disabled={preparando || enviando || !!previa || !url.trim() || urlMal || !nombre.trim() || (conCarpeta && !carpetaLista)}>
              <Sparkles aria-hidden="true" />
              {preparando ? t("enl.preparando") : t("est3.copiar")}
            </button>
          </div>
        </form>
      )}

      {fallo && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{fallo}</p>}

      {previa && (
        <div className="mt-4">
          <CConfirmarGasto
            titulo={t("est3.confirmar_titulo")}
            coste={previa.coste_creditos}
            queHara={idioma === "en" && previa.que_pasara_en ? previa.que_pasara_en : previa.que_pasara}
            avisos={avisosIdioma(previa.avisos, previa.avisos_en, idioma)}
            requiereExtra={previa.requiere_confirmacion_extra}
            etiquetaConfirmar={t("est3.confirmar_si")}
            enviando={enviando}
            alConfirmar={(tope) => void confirmar(tope)}
            alCancelar={() => setPrevia(null)}
            volverA={() => botonCopiar.current}
          />
        </div>
      )}

      {paso === 2 && marcha && (
        <div className="flex flex-col gap-3" data-analizando>
          <p className="font-medium [overflow-wrap:anywhere]">{t("est3.analizando", { nombre: marcha.nombre })}</p>
          <ol className="pasos" aria-live="polite">
            {FASES_ANALISIS.map((f, i) => (
              <li key={f} className={`paso ${i < fase ? "hecho" : i === fase ? "va" : ""}`} aria-current={i === fase ? "step" : undefined}>
                <i aria-hidden="true">{i < fase ? <Check className="i14" /> : i + 1}</i>
                {t(f)}
              </li>
            ))}
          </ol>
        </div>
      )}

      {paso === 3 && marcha && (
        <div className="flex flex-col gap-3">
          {aviso && !(aviso.fallo && estilo?.estado === "validado") && <p role={aviso.fallo ? "alert" : "status"} className={`aviso-caja ${aviso.fallo ? "" : "info"} [overflow-wrap:anywhere]`}>{aviso.texto}</p>}
          {estilo ? (
            <EComparar
              estilo={estilo}
              alCambiar={alCambiar}
              alProbar={() => setAviso(null)}
              acciones={
                <div className="fila !gap-2">
                  <button type="button" className="btn btn-primario" data-guardar-estilo onClick={guardar}>
                    <Save aria-hidden="true" />
                    {t("est3.guardar")}
                  </button>
                  {estilo.estado === "validado" && (
                    <Link className="btn btn-borde" href={enlaceUsar(estilo.id)} data-usar={estilo.id}>
                      <Clapperboard aria-hidden="true" />
                      {t("est3.usar")}
                    </Link>
                  )}
                </div>
              }
            />
          ) : (
            <p role="status" className="sub">{t("v2.c5.cargando")}</p>
          )}
        </div>
      )}
    </section>
  );
}
