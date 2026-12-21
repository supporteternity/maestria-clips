"use client";
// Front fácil · Fase 4a, paso 1 de Editar (docs/maqueta-v3.html, V.editar): «Suelta aquí tu vídeo» (arrastrar o elegir) o
// pegar un enlace. Al subir se transcribe y se recorta solo (prepararBruto en lib/edicion-ui.ts, con las rutas de siempre).
// El archivo va tal cual en el cuerpo de POST /api/brutos (el servidor lo escribe a disco en flujo).
import { useRef, useState } from "react";
import { FileText, Loader, Upload, X } from "lucide-react";
import { useIdioma } from "./Idioma";
import { llamar } from "@/lib/llamar";
import { seguirTrabajo, type TrabajoVisto } from "@/lib/seguir-trabajo";
import { traducirError, type ErrorApi } from "@/lib/errores-ui";
import { errorDeResultado, type GuionDeSubida } from "@/lib/pantallas-b";
import { prepararBruto, type FaseSubida, type FinSubida } from "@/lib/edicion-ui";

const CINCO_GB = 5 * 1024 ** 3;

export function VSubir({ guion, alQuitarGuion, alAvance }: { guion: GuionDeSubida | null; alQuitarGuion: () => void; alAvance: () => void }) {
  const { t, idioma } = useIdioma();
  const elegir = useRef<HTMLInputElement>(null);
  const [fase, setFase] = useState<{ f: FaseSubida; nombre: string } | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const [grande, setGrande] = useState<File | null>(null);
  const [enlace, setEnlace] = useState("");
  const [encima, setEncima] = useState(false);
  const ocupado = fase !== null;

  const textoError = (e: ErrorApi) => (e.codigo === "error_red" ? t("app.error_red") : traducirError(e, idioma).mensaje);

  async function seguirCadena(inicio: { bruto_id: string } | { trabajo_id: string }, nombre: string) {
    const fin: FinSubida = await prepararBruto(
      inicio,
      {
        pedir: (ruta, cuerpo) => llamar<{ trabajo_id: string }>(ruta, { metodo: "POST", cuerpo }),
        seguir: (id) =>
          seguirTrabajo(id, { leer: (i) => llamar<TrabajoVisto>(`/api/trabajos/${encodeURIComponent(i)}`), espera: 1500 }).catch(
            (e: Error): TrabajoVisto => ({ id, tipo: "", estado: "fallido", resultado: { error: e.message } }),
          ),
      },
      (f) => {
        setFase({ f, nombre });
        alAvance(); // el bruto (y luego sus clips) ya cuentan en la galería
      },
    );
    setFase(null);
    alAvance();
    if (fin.ok) return setListo(true);
    setFallo("error" in fin ? textoError(fin.error) : (errorDeResultado(fin.fallido.resultado, idioma) ?? t("trabajo.fallido")));
  }

  function empezar() {
    setFallo(null);
    setListo(false);
    setGrande(null);
  }

  async function subirArchivo(archivo: File, aceptar = false) {
    empezar();
    if (archivo.size > CINCO_GB && !aceptar) return setGrande(archivo);
    setFase({ f: "subiendo", nombre: archivo.name });
    const q = new URLSearchParams({ nombre: archivo.name, ...(guion ? { guion_id: guion.id } : {}), ...(aceptar ? { aceptar_grande: "1" } : {}) });
    let r: Response;
    let j: { bruto?: { id: string }; error?: ErrorApi } | null;
    try {
      // El navegador manda el archivo en flujo; sin tipo (o con uno raro) va como binario, nunca como JSON.
      const tipo = archivo.type.startsWith("video/") ? archivo.type : "application/octet-stream";
      r = await fetch(`/api/brutos?${q}`, { method: "POST", headers: { "content-type": tipo }, body: archivo });
      j = await r.json().catch(() => null);
    } catch {
      setFase(null);
      return setFallo(t("app.error_red"));
    }
    if (!r.ok || !j?.bruto) {
      setFase(null);
      if (j?.error?.codigo === "archivo_grande" && !aceptar) return setGrande(archivo);
      return setFallo(j?.error ? textoError(j.error) : t("app.error_red"));
    }
    if (guion) alQuitarGuion();
    await seguirCadena({ bruto_id: j.bruto.id }, archivo.name);
  }

  async function usarEnlace(ev: React.FormEvent) {
    ev.preventDefault();
    empezar();
    const url = enlace.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) return setFallo(t("edi3.enlace_mal")); // el servidor lo vuelve a comprobar
    setFase({ f: "bajando", nombre: url });
    const r = await llamar<{ trabajo_id: string }>("/api/brutos", { metodo: "POST", cuerpo: { url, transcribir: false, ...(guion ? { guion_id: guion.id } : {}) } });
    if (r.error) {
      setFase(null);
      return setFallo(textoError(r.error));
    }
    setEnlace("");
    if (guion) alQuitarGuion();
    await seguirCadena({ trabajo_id: r.datos.trabajo_id }, url);
  }

  return (
    <div className="vidrio tarjeta">
      <button
        type="button"
        className={`edi3-soltar${encima ? " encima" : ""}`}
        disabled={ocupado}
        aria-label={t("edi3.soltar_aria")}
        aria-describedby="edi3-soltar-sub"
        onClick={() => elegir.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!ocupado) setEncima(true);
        }}
        onDragLeave={() => setEncima(false)}
        onDrop={(e) => {
          e.preventDefault();
          setEncima(false);
          const f = e.dataTransfer.files?.[0];
          if (f && !ocupado) void subirArchivo(f);
        }}
      >
        <span className="icono" aria-hidden="true">{ocupado ? <Loader className="animate-spin" /> : <Upload />}</span>
        <b className="text-[17px]">{t("edi3.soltar")}</b>
        <span id="edi3-soltar-sub" className="sub">{t("edi3.soltar_sub")}</span>
      </button>
      <input
        ref={elegir}
        type="file"
        accept="video/mp4,video/quicktime,video/x-m4v,video/x-matroska,video/webm,.mp4,.mov,.m4v,.mkv,.webm"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-edi3-archivo
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void subirArchivo(f);
        }}
      />
      <form onSubmit={usarEnlace} className="fila mt-3">
        <label htmlFor="edi3-enlace" className="sr-only">{t("edi3.enlace")}</label>
        <input id="edi3-enlace" className="min-w-0 flex-1 basis-56" value={enlace} onChange={(e) => setEnlace(e.target.value)} placeholder={t("edi3.enlace_ph")} autoComplete="off" disabled={ocupado} />
        <button className="btn btn-borde" disabled={ocupado || !enlace.trim()}>{t("edi3.usar_enlace")}</button>
      </form>

      {guion && (
        <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
          <span id="edi3-guion" className="chip min-w-0 !whitespace-normal [overflow-wrap:anywhere]"><FileText className="i14 flex-none" aria-hidden="true" />{t("fr016.grabacion_guion", { tema: guion.tema })}</span>
          <button type="button" className="btn btn-borde btn-peq" aria-describedby="edi3-guion" disabled={ocupado} onClick={alQuitarGuion}><X className="i14" />{t("fr016.quitar_guion")}</button>
        </div>
      )}

      {fase && (
        <div role="status" className="aviso-caja info mt-3 flex flex-col gap-1">
          <p className="font-semibold [overflow-wrap:anywhere]">{t(`edi3.fase_${fase.f}`, { nombre: fase.nombre })}</p>
          <p className="font-normal">{t("edi3.fase_aviso")}</p>
        </div>
      )}
      {listo && <p role="status" className="aviso-caja info mt-3">{t("edi3.listo")}</p>}
      {fallo && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{fallo}</p>}
      {grande && (
        <div role="alertdialog" aria-labelledby="edi3-grande" className="aviso-caja info mt-3 flex flex-col gap-2">
          <p id="edi3-grande" className="font-semibold [overflow-wrap:anywhere]">{t("edi3.grande", { nombre: grande.name })}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primario" onClick={() => void subirArchivo(grande, true)}>{t("edi3.grande_subir")}</button>
            <button type="button" className="btn btn-borde" onClick={() => setGrande(null)}>{t("cont5.grande_cancelar")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
