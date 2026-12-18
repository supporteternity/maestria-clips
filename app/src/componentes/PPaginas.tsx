"use client";
// FR-043 (regla 46, fase C) · Páginas oficiales en Versiones, antes de «Editar con estilo»: buscarlas, ver cada captura
// (con un visor que la amplía), el aviso si lo dicho en el vídeo contradice la página y qué página va en cada hueco del estilo.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { llamar } from "@/lib/llamar";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import { errorDeResultado } from "@/lib/pantallas-b";
import { contradicciones, estadoPagina, urlCaptura, claveAvisoContradiccion, type EleccionHuecos, type PaginaVista } from "@/lib/paginas-ui";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { useIdioma } from "./Idioma";
import { AvisoFallo } from "./Estados";
import { ExternalLink, Globe, Maximize2, Minimize2, X, ZoomIn } from "lucide-react";

interface PropsLista {
  clipId: string;
  paginas: PaginaVista[];
  buscadoEn: string | null;
  huecos: string[];
  eleccion: EleccionHuecos;
  alElegir: (hueco: string, pid: string) => void;
  alAmpliar: (p: PaginaVista) => void;
  desactivado: boolean;
}

/** Las páginas encontradas y, si el estilo tiene huecos de captura, un selector por hueco. */
export function ListaPaginas({ clipId, paginas, buscadoEn, huecos, eleccion, alElegir, alAmpliar, desactivado }: PropsLista) {
  const { t } = useIdioma();
  if (paginas.length === 0) return <p className="aviso-caja info mt-3">{t("pag.ninguna")}</p>;
  const malas = contradicciones(paginas).length;
  const conCaptura = paginas.filter((p) => p.captura);
  return (
    <>
      {malas > 0 && <p className="aviso-caja mt-3">{t(claveAvisoContradiccion(malas), { n: malas })}</p>}
      <ul className="mt-3 flex flex-col gap-3">
        {paginas.map((p) => {
          const estado = estadoPagina(p);
          return (
            <li key={p.id} className="flex min-w-0 flex-col gap-3 rounded-[18px] border border-[var(--borde)] bg-[var(--solido)] p-3">
              {p.captura ? (
                <button type="button" onClick={() => alAmpliar(p)} aria-label={t("pag.ampliar", { nombre: p.nombre })} className="group relative block w-full flex-none overflow-hidden rounded-xl border border-[var(--borde)]">
                  <img src={urlCaptura(clipId, p.id, buscadoEn)} alt="" width={1920} height={1080} className="aspect-video h-auto w-full object-cover object-top" />
                  <span aria-hidden="true" className="absolute bottom-1.5 right-1.5 rounded-full bg-black/60 p-1 text-white"><ZoomIn size={16} /></span>
                </button>
              ) : (
                <div className="flex aspect-video w-full flex-none items-center justify-center rounded-xl border border-dashed border-[var(--borde)]">
                  <span className="chip gris">{t("pag.sin_captura")}</span>
                </div>
              )}
              <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="[overflow-wrap:anywhere]">{p.nombre}</b>
                  <span className={`chip ${estado.clase}`}>{t(estado.clave)}</span>
                </div>
                <p className="text-[13.5px] [overflow-wrap:anywhere]">
                  <span className="text-[var(--texto-2)]">{t("pag.en_video")}</span> «{p.frase}»
                </p>
                {p.explicacion && <p className={`text-[13.5px] [overflow-wrap:anywhere] ${p.contradice ? "font-medium text-[var(--mal)]" : "text-[var(--texto-2)]"}`}>{p.explicacion}</p>}
                <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 text-[13px] underline [overflow-wrap:anywhere]">
                  <ExternalLink aria-hidden="true" size={14} className="flex-none" />
                  {p.url}
                </a>
              </div>
            </li>
          );
        })}
      </ul>
      {huecos.length > 0 && conCaptura.length > 0 && (
        <fieldset className="mt-4" disabled={desactivado}>
          <legend className="et">{t("pag.huecos")}</legend>
          {huecos.map((h) => (
            <div key={h} className="mt-2">
              <label className="et !mt-0" htmlFor={`pag-hueco-${h}`}>{t("pag.hueco", { hueco: h })}</label>
              <select id={`pag-hueco-${h}`} value={eleccion[h] ?? ""} onChange={(e) => alElegir(h, e.target.value)}>
                <option value="">{t("pag.la_del_estilo")}</option>
                {conCaptura.map((p) => (
                  <option key={p.id} value={p.id}>{p.nombre}</option>
                ))}
              </select>
            </div>
          ))}
        </fieldset>
      )}
    </>
  );
}

/** Visor de una captura a pantalla completa: Esc o «Cerrar» lo cierran y el foco vuelve a donde estaba. */
export function VisorCaptura({ src, nombre, url, alCerrar }: { src: string; nombre: string; url: string; alCerrar: () => void }) {
  const { t } = useIdioma();
  const caja = useRef<HTMLDivElement>(null);
  const cerrar = useRef<HTMLButtonElement>(null);
  // Empieza ajustada a la pantalla; «Tamaño real» la pone a 1920 px (con desplazamiento) para leer el dato.
  const [real, setReal] = useState(false);
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    const desbordeAntes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    cerrar.current?.focus();
    return () => {
      document.body.style.overflow = desbordeAntes;
      antes?.focus?.();
    };
  }, []);

  function alPulsar(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      alCerrar();
      return;
    }
    // El foco no sale del visor: Tab da la vuelta entre sus botones.
    if (e.key !== "Tab" || !caja.current) return;
    const focos = [...caja.current.querySelectorAll<HTMLElement>("a[href], button")];
    if (focos.length === 0) return;
    const primero = focos[0], ultimo = focos[focos.length - 1];
    if (e.shiftKey && document.activeElement === primero) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primero.focus();
    }
  }

  return (
    <div ref={caja} role="dialog" aria-modal="true" aria-labelledby="visor-captura-titulo" onKeyDown={alPulsar} className="fixed inset-0 z-50 flex flex-col gap-3 bg-[#05070d] p-3 text-white sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="visor-captura-titulo" className="w-full min-w-0 font-bold [overflow-wrap:anywhere] sm:w-auto sm:flex-1">{t("pag.captura_de", { nombre })}</h2>
        <button type="button" aria-pressed={real} onClick={() => setReal((r) => !r)} className="btn btn-borde btn-peq !bg-white/10 !text-white">
          {real ? <Minimize2 aria-hidden="true" size={16} /> : <Maximize2 aria-hidden="true" size={16} />}
          {real ? t("pag.ajustar") : t("pag.tamano_real")}
        </button>
        <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-borde btn-peq !bg-white/10 !text-white">
          <Globe aria-hidden="true" size={16} />
          {t("pag.abrir")}
        </a>
        <button ref={cerrar} type="button" onClick={alCerrar} className="btn btn-borde btn-peq !bg-white/10 !text-white">
          <X aria-hidden="true" size={16} />
          {t("pag.cerrar")}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-xl">
        <img src={src} alt={t("pag.captura_de", { nombre })} width={1920} height={1080} className={`h-auto max-w-none bg-white ${real ? "w-[1920px]" : "w-full"}`} />
      </div>
    </div>
  );
}

/** Antes de montar con páginas que contradicen lo dicho: avisa, no bloquea. El foco va a «No montar». */
export function ConfirmarMontaje({ paginas, alMontar, alCancelar }: { paginas: PaginaVista[]; alMontar: () => void; alCancelar: () => void }) {
  const { t } = useIdioma();
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => no.current?.focus(), []);
  return (
    <div role="alertdialog" aria-labelledby="pag-confirmar" aria-describedby="pag-confirmar-lista" className="aviso-caja mt-3 flex flex-col gap-2" onKeyDown={(e) => e.key === "Escape" && alCancelar()}>
      <p id="pag-confirmar" className="font-medium">{t("pag.confirmar")}</p>
      <ul id="pag-confirmar-lista" className="list-disc pl-5 text-[13.5px]">
        {paginas.map((p) => (
          <li key={p.id} className="[overflow-wrap:anywhere]">
            <b>{p.nombre}</b>
            {p.explicacion ? `: ${p.explicacion}` : ""}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primario btn-peq" onClick={alMontar}>{t("pag.montar_igual")}</button>
        <button ref={no} type="button" className="btn btn-borde btn-peq" onClick={alCancelar}>{t("pag.no_montar")}</button>
      </div>
    </div>
  );
}

interface Props {
  clipId: string;
  huecos: string[];
  eleccion: EleccionHuecos;
  alElegir: (hueco: string, pid: string) => void;
  /** Las páginas del clip cada vez que cambian (para avisar antes de montar si alguna contradice lo dicho). */
  alCambiarPaginas: (paginas: PaginaVista[]) => void;
  /** Mientras se monta el clip no se cambia la elección. */
  desactivado: boolean;
}

/** La sección «Páginas oficiales» del clip elegido. */
export function PPaginas({ clipId, huecos, eleccion, alElegir, alCambiarPaginas, desactivado }: Props) {
  const { t, idioma } = useIdioma();
  const [datos, setDatos] = useState<{ paginas: PaginaVista[]; buscado_en: string | null } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [trabajo, setTrabajo] = useState<string | null>(null);
  const [fin, setFin] = useState<TrabajoVisto | null>(null);
  const [ampliada, setAmpliada] = useState<PaginaVista | null>(null);
  const avisar = useRef(alCambiarPaginas);
  avisar.current = alCambiarPaginas;

  // U6-3: si la lectura falla se dice, con Reintentar; antes salía «Buscar páginas oficiales» e invitaba a repetir una
  // búsqueda con Claude ya hecha.
  const [falloLectura, setFalloLectura] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  // Otro clip (o una búsqueda terminada): se leen sus páginas guardadas.
  useEffect(() => {
    setDatos(null);
    setFalloLectura(false);
    avisar.current([]);
    if (!clipId) return;
    let vivo = true;
    void llamar<{ paginas: PaginaVista[]; buscado_en: string | null }>(`/api/clips/${encodeURIComponent(clipId)}/paginas`).then((r) => {
      if (!vivo) return;
      if (r.error) return setFalloLectura(true);
      setDatos(r.datos);
      avisar.current(r.datos.paginas);
    });
    return () => {
      vivo = false;
    };
  }, [clipId, fin, vuelta]);

  // Otro clip: la búsqueda en curso o terminada era del anterior.
  useEffect(() => {
    setTrabajo(null);
    setFin(null);
    setFallo(null);
  }, [clipId]);

  const ocupado = enviando || (trabajo !== null && fin === null);

  async function buscar() {
    if (!clipId) return;
    setFallo(null);
    setFin(null);
    setTrabajo(null);
    setEnviando(true);
    const r = await llamar<{ trabajo_id: string }>(`/api/clips/${encodeURIComponent(clipId)}/paginas`, { metodo: "POST" });
    setEnviando(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    setTrabajo(r.datos.trabajo_id);
  }

  const yaBuscado = Boolean(datos?.buscado_en);
  return (
    <section className="vidrio tarjeta" aria-labelledby="pag-titulo">
      <h2 id="pag-titulo" className="titulo-seccion">{t("pag.titulo")}</h2>
      <p className="sub mt-2">{t("pag.sub")}</p>
      {!clipId ? (
        <p className="sub mt-3">{t("pag.elige_clip")}</p>
      ) : falloLectura ? (
        <div className="mt-3"><AvisoFallo tipo="red" reintentar={() => setVuelta((n) => n + 1)} /></div>
      ) : (
        <>
          <button type="button" className="btn btn-borde mt-3 w-full" onClick={() => void buscar()} disabled={ocupado || desactivado}>
            <Globe aria-hidden="true" />
            {enviando ? t("pag.buscando") : yaBuscado ? t("pag.buscar_otra_vez") : t("pag.buscar")}
          </button>
          {fallo && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{fallo}</p>}
          {trabajo && (
            <div className="mt-3">
              <p className="et !mt-0">{t("pag.trabajo")}</p>
              <SeguirTrabajo id={trabajo} alTerminar={setFin} />
              {fin?.estado === "fallido" && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{errorDeResultado(fin.resultado, idioma) ?? t("trabajo.fallido")}</p>}
            </div>
          )}
          {datos && yaBuscado && (
            <ListaPaginas clipId={clipId} paginas={datos.paginas} buscadoEn={datos.buscado_en} huecos={huecos} eleccion={eleccion} alElegir={alElegir} alAmpliar={setAmpliada} desactivado={desactivado || ocupado} />
          )}
        </>
      )}
      {/* En <body>: la tarjeta (.vidrio) usa backdrop-filter, que encerraría un `fixed` dentro de ella. */}
      {ampliada &&
        createPortal(
          <VisorCaptura src={urlCaptura(clipId, ampliada.id, datos?.buscado_en ?? null)} nombre={ampliada.nombre} url={ampliada.url} alCerrar={() => setAmpliada(null)} />,
          document.body,
        )}
    </section>
  );
}
