"use client";
// «Copiar el estilo de un Reel» en Estilos (diseño 2026-12-13 estilo-desde-enlace §1): enlace + nombre → vista previa con el
// gasto (la misma caja de confirmación que Competencia) → trabajo `estilo_enlace` con SeguirTrabajo → la lista se recarga.
// T1 (V2-FR-060): en modo central se elige la carpeta del menú (Viral por defecto o «+ Nueva carpeta»); va en la vista previa.
import { useState } from "react";
import { Link2, Search, X } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import { errorDeResultado } from "@/lib/pantallas-b";
import { traducirError, type ErrorApi } from "@/lib/errores-ui";
import { avisosIdioma } from "@/lib/publicar-ui";
import { pareceReelInstagram } from "@/lib/estilo-enlace-ui";
import { carpetaElegida, CARPETA_POR_DEFECTO } from "@/lib/estilos-carpetas";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { ElegirCarpeta, useCarpetasDeEstilos, type EleccionCarpeta } from "./EEstilosCarpetas";
import { useIdioma } from "./Idioma";
import { enfocarAlMontar } from "./useVentanaModal";

interface Previa {
  que_pasara: string;
  que_pasara_en?: string;
  coste_creditos: number;
  avisos: string[];
  avisos_en?: string[];
  token_confirmacion: string;
  requiere_confirmacion_extra: boolean;
}

interface EnMarcha {
  nombre: string;
  trabajo: string;
  fin?: TrabajoVisto;
}

export function EEstiloEnlace({ alCambiar }: { alCambiar: () => void }) {
  const { t, idioma } = useIdioma();
  const [url, setUrl] = useState("");
  const [nombre, setNombre] = useState("");
  const [preparando, setPreparando] = useState(false);
  const [previa, setPrevia] = useState<(Previa & { nombre: string }) | null>(null);
  const [extra, setExtra] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [marcha, setMarcha] = useState<EnMarcha[]>([]);
  const carpetas = useCarpetasDeEstilos();
  const [carpeta, setCarpeta] = useState<EleccionCarpeta>({ seleccion: CARPETA_POR_DEFECTO, nueva: "" });
  const conCarpeta = carpetas?.central === true;
  const carpetaLista = conCarpeta ? carpetaElegida(carpeta.seleccion, carpeta.nueva) : null;

  const texto = (e: ErrorApi) => (e.codigo === "error_red" ? t("app.error_red") : traducirError(e, idioma).mensaje);
  const urlMal = url.trim() !== "" && !pareceReelInstagram(url);

  async function verCoste(ev: React.FormEvent) {
    ev.preventDefault();
    setFallo(null);
    if (!pareceReelInstagram(url)) return setFallo(t("enl.url_mal"));
    if (conCarpeta && !carpetaLista) return setFallo(t("v2.f7.nueva_mal"));
    setPreparando(true);
    const r = await llamar<Previa>("/api/estilos/enlace/vista-previa", { metodo: "POST", cuerpo: { url: url.trim(), nombre: nombre.trim(), ...(carpetaLista ? { carpeta: carpetaLista } : {}) } });
    setPreparando(false);
    if (r.error) return setFallo(texto(r.error));
    setExtra(false);
    setPrevia({ ...r.datos, nombre: nombre.trim() });
  }

  async function confirmar() {
    if (!previa) return;
    setEnviando(true);
    const r = await llamar<{ trabajo_id: string; estilo_id: string }>("/api/estilos/enlace", {
      metodo: "POST",
      cuerpo: { confirmar: true, token_confirmacion: previa.token_confirmacion, ...(previa.requiere_confirmacion_extra ? { confirmar_tope: extra } : {}) },
    });
    setEnviando(false);
    const n = previa.nombre;
    setPrevia(null);
    if (r.error) return setFallo(texto(r.error));
    setUrl("");
    setNombre("");
    setCarpeta({ seleccion: CARPETA_POR_DEFECTO, nueva: "" });
    setMarcha((m) => [{ nombre: n, trabajo: r.datos.trabajo_id }, ...m]);
  }

  function terminado(trabajo: string, fin: TrabajoVisto) {
    setMarcha((m) => m.map((x) => (x.trabajo === trabajo ? { ...x, fin } : x)));
    alCambiar();
  }

  return (
    <div className="vidrio tarjeta" data-estilo-enlace>
      <h2 className="flex items-center gap-2.5 text-lg font-semibold">
        <Link2 className="text-[var(--primario)]" aria-hidden="true" />
        {t("enl.titulo")}
      </h2>
      <p className="sub mt-2">{t("enl.sub")}</p>

      <form onSubmit={verCoste} className="mt-2 flex flex-col" noValidate>
        <div className="grid gap-x-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="et" htmlFor="enlace-url">{t("enl.url")}</label>
            <input id="enlace-url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" autoCapitalize="none" aria-describedby="enlace-url-ayuda" aria-invalid={urlMal || undefined} placeholder="https://www.instagram.com/reel/…" />
            <p id="enlace-url-ayuda" className="sub mt-1">{urlMal ? t("enl.url_mal") : t("enl.url_ayuda")}</p>
          </div>
          <div className="min-w-0">
            <label className="et" htmlFor="enlace-nombre">{t("enl.nombre")}</label>
            <input id="enlace-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} autoComplete="off" />
          </div>
          {conCarpeta && (
            <div className="min-w-0">
              <ElegirCarpeta id="enlace-carpeta" rutas={carpetas.rutas} valor={carpeta} alCambiar={setCarpeta} disabled={preparando || enviando || !!previa} />
              <p className="sub mt-1">{t("v2.f7.carpeta_ayuda")}</p>
            </div>
          )}
        </div>
        <div className="fila mt-[18px]">
          <span className="sp" />
          <button className="btn btn-primario" data-enlace-coste disabled={preparando || enviando || !!previa || !url.trim() || urlMal || !nombre.trim() || (conCarpeta && !carpetaLista)}>
            <Search aria-hidden="true" />
            {preparando ? t("enl.preparando") : t("enl.ver_coste")}
          </button>
        </div>
      </form>

      {fallo && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{fallo}</p>}

      {previa && (
        <div role="dialog" aria-label={t("enl.confirmar_titulo")} className="aviso-caja info mt-4 flex flex-col gap-2">
          <p ref={enfocarAlMontar} tabIndex={-1} className="flex min-w-0 items-center gap-2 font-semibold [overflow-wrap:anywhere] outline-none"><Link2 className="i14 flex-none" aria-hidden="true" />{t("enl.confirmar_titulo")}</p>
          <p className="font-normal [overflow-wrap:anywhere]">{idioma === "en" && previa.que_pasara_en ? previa.que_pasara_en : previa.que_pasara}</p>
          <p className="font-semibold">{t("enl.coste", { n: previa.coste_creditos })}</p>
          {avisosIdioma(previa.avisos, previa.avisos_en, idioma).map((a) => (
            <p key={a} className="font-normal">⚠ {a}</p>
          ))}
          {previa.requiere_confirmacion_extra && (
            <label className="flex items-start gap-2 font-normal">
              <input type="checkbox" className="mt-1" checked={extra} onChange={(e) => setExtra(e.target.checked)} />
              <span>{t("b.comp.confirmar_tope")} <strong>{t("b.comp.confirmar_tope_marca")}</strong></span>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primario" data-enlace-confirmar disabled={enviando || (previa.requiere_confirmacion_extra && !extra)} onClick={() => void confirmar()}>
              <Link2 aria-hidden="true" />
              {enviando ? t("enl.enviando") : t("enl.confirmar")}
            </button>
            <button className="btn btn-borde" disabled={enviando} onClick={() => setPrevia(null)}>
              <X aria-hidden="true" />
              {t("enl.cancelar")}
            </button>
          </div>
        </div>
      )}

      {marcha.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2">
          {marcha.map((m) => (
            <li key={m.trabajo} className="flex flex-col gap-2">
              {!m.fin && (
                <div className="flex flex-col gap-2">
                  <span className="font-medium [overflow-wrap:anywhere]">{t("enl.analizando", { nombre: m.nombre })}</span>
                  <SeguirTrabajo id={m.trabajo} alTerminar={(fin) => terminado(m.trabajo, fin)} />
                </div>
              )}
              {m.fin?.estado === "hecho" && <p role="status" className="aviso-caja info [overflow-wrap:anywhere]">{t("enl.hecho", { nombre: m.nombre })}</p>}
              {m.fin?.estado === "fallido" && (
                <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("enl.fallido", { error: errorDeResultado(m.fin.resultado, idioma) ?? t("trabajo.fallido") })}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
