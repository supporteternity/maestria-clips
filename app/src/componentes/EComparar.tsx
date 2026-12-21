"use client";
// Front fácil, Fase 5 · paso 3 «Compara y guarda» (maqueta v3, comparar()): el reel original y tu vídeo con ese estilo lado a
// lado, el interruptor «Idéntico al reel / Con mi marca» (spec.modo, PUT /api/estilos/:id/ajustes) y la lista de lo que se
// copió (Igual / Parecido / No, de analisis.json). Lo usan el paso 3 de copiar y la ficha de un estilo copiado.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AudioLines, Check, Minus, Sparkles, Waves } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { traducirError } from "@/lib/errores-ui";
import { segundoLegible } from "@/lib/estilo-enlace-ui";
import type { EstiloLista } from "@/lib/edicion-ui";
import { filasCopiado } from "@/lib/estilos-pantalla";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import { errorDeResultado } from "@/lib/pantallas-b";
import { avisosIdioma } from "@/lib/publicar-ui";
import type { Aspecto } from "@/lib/parecido";
import { CConfirmarGasto } from "./CConfirmarGasto";
import { EElegirMuestra } from "./EOrigenEstilo";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { useIdioma } from "./Idioma";

type Modo = "identico" | "marca";
const ruta = (id: string, final: string) => `/api/estilos/${encodeURIComponent(id)}/${final}`;

/** El interruptor del estilo. No pinta nada si no se pueden leer sus ajustes (sin spec.json). */
export function EModoEstilo({ estiloId, alCambiar }: { estiloId: string; alCambiar?: (m: Modo) => void }) {
  const { t, idioma } = useIdioma();
  const [modo, setModo] = useState<Modo | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [hecho, setHecho] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  useEffect(() => {
    void llamar<{ ajustes: { modo?: Modo } }>(ruta(estiloId, "ajustes")).then((r) => {
      if (!r.error && r.datos.ajustes) setModo(r.datos.ajustes.modo ?? "marca");
    });
  }, [estiloId]);
  if (!modo) return null;

  async function poner(m: Modo) {
    if (m === modo || guardando) return;
    setGuardando(true);
    setFallo(null);
    const r = await llamar<{ ajustes: { modo: Modo } }>(ruta(estiloId, "ajustes"), { metodo: "PUT", cuerpo: { modo: m } });
    setGuardando(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : traducirError(r.error, idioma).mensaje);
    setModo(r.datos.ajustes.modo);
    setHecho(true);
    alCambiar?.(r.datos.ajustes.modo);
  }

  return (
    <div className="flex flex-col gap-2" data-modo-estilo={modo}>
      <div className="est3-conmutador self-start" role="radiogroup" aria-label={t("est3.modo_grupo")}>
        {(["identico", "marca"] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={modo === m} disabled={guardando} onClick={() => void poner(m)}>
            {t(m === "identico" ? "est3.modo_identico" : "est3.modo_marca")}
          </button>
        ))}
      </div>
      <p className="sub">{t(modo === "identico" ? "est3.modo_identico_ayuda" : "est3.modo_marca_ayuda")}</p>
      {hecho && <p role="status" className="sub">{t("est3.modo_guardado")}</p>}
      {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
    </div>
  );
}

/** El reel copiado: su vídeo si sigue guardado; si no, un fotograma; si tampoco, el marco de color con su nombre. */
function Original({ estiloId }: { estiloId: string }) {
  const { t } = useIdioma();
  const [que, setQue] = useState<"video" | "foto" | "nada">("video");
  return (
    <div className="est3-medio original" data-original={que}>
      {que === "video" && <video src={ruta(estiloId, "original")} poster={ruta(estiloId, "original/foto")} controls playsInline preload="metadata" aria-label={t("est3.original")} onError={() => setQue("foto")} />}
      {que === "foto" && <img src={ruta(estiloId, "original/foto")} alt={t("est3.original")} onError={() => setQue("nada")} />}
      {que === "nada" && <span className="vacio-medio">{t("est3.original")}</span>}
    </div>
  );
}

/** Tu vídeo con el estilo (prueba.mp4) o, si aún no lo hay, el marco con lo que pasa. */
function TuVideo({ estilo, probando, alCambiar }: { estilo: EstiloLista; probando: boolean; alCambiar: () => void }) {
  const { t } = useIdioma();
  const [roto, setRoto] = useState(false);
  const conPrueba = estilo.estado === "validado" && !probando && !roto;
  return (
    <div className="flex flex-col gap-2">
      <div className="est3-medio" data-tu-video={conPrueba ? "video" : "nada"}>
        {conPrueba ? (
          <video src={ruta(estilo.id, "video")} poster={ruta(estilo.id, "poster")} controls playsInline preload="metadata" aria-label={t("est3.tu_video")} onError={() => setRoto(true)} />
        ) : (
          <span className="vacio-medio">{probando ? t("est3.probando") : t("est3.sin_prueba")}</span>
        )}
      </div>
      {!probando && estilo.estado !== "validado" && <EElegirMuestra estiloId={estilo.id} alPoner={alCambiar} />}
    </div>
  );
}

const ASPECTOS: readonly Aspecto[] = ["ritmo", "subtitulos", "color", "sonidos", "zooms"];
interface ParecidoVisto {
  nota: number;
  por_aspecto: Record<Aspecto, number | null>;
  afinable: Aspecto[];
  cuenta_color: boolean;
}
interface EstadoParecido {
  disponible: boolean;
  calculando: boolean;
  parecido: ParecidoVisto | null;
}
interface PreviaAfinar {
  que_pasara: string;
  que_pasara_en?: string;
  aspectos: Aspecto[];
  avisos: string[];
  avisos_en?: string[];
  token_confirmacion: string;
}

/**
 * Fase 7 · R8: «92 % parecido» con una barra por aspecto (GET /api/estilos/:id/parecido) y «Afinar» (vista previa con
 * token: 1 llamada a tu Claude · 0 créditos → POST /afinar → la prueba nueva). Sin nota: «Calculando el parecido…»,
 * mirando otra vez cada 3 s mientras la prueba o el parecido estén en marcha. No pinta nada si el estilo no viene de un enlace.
 */
export function EParecido({ estiloId, probando, alCambiar }: { estiloId: string; probando: boolean; alCambiar: () => void }) {
  const { t, idioma } = useIdioma();
  const [estado, setEstado] = useState<EstadoParecido | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const [previa, setPrevia] = useState<PreviaAfinar | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [trabajo, setTrabajo] = useState<string | null>(null);
  const [cambios, setCambios] = useState<number | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let vivo = true;
    void llamar<EstadoParecido>(ruta(estiloId, "parecido")).then((r) => {
      if (vivo && !r.error && typeof r.datos?.disponible === "boolean") setEstado(r.datos);
    });
    return () => {
      vivo = false;
    };
  }, [estiloId, vuelta, probando]);
  const calculando = !!estado && (estado.calculando || probando || !!trabajo);
  useEffect(() => {
    if (!calculando || trabajo) return; // con un trabajo propio, SeguirTrabajo avisa al acabar
    const espera = setTimeout(() => setVuelta((v) => v + 1), 3000);
    return () => clearTimeout(espera);
  }, [calculando, trabajo, vuelta]);

  if (!estado?.disponible) return null;
  const p = estado.parecido;
  const mensaje = (e: Parameters<typeof traducirError>[0]) => (e.codigo === "error_red" ? t("app.error_red") : traducirError(e, idioma).mensaje);

  async function pedirPrevia() {
    setFallo(null);
    const r = await llamar<PreviaAfinar>(ruta(estiloId, "afinar/vista-previa"), { metodo: "POST" });
    if (r.error) return setFallo(mensaje(r.error));
    setPrevia(r.datos);
  }

  async function confirmar() {
    if (!previa) return;
    setEnviando(true);
    setFallo(null);
    const r = await llamar<{ trabajo_id: string }>(ruta(estiloId, "afinar"), { metodo: "POST", cuerpo: { confirmar: true, token_confirmacion: previa.token_confirmacion } });
    setEnviando(false);
    setPrevia(null);
    if (r.error) return setFallo(mensaje(r.error));
    setCambios(null);
    setTrabajo(r.datos.trabajo_id);
  }

  /** El trabajo de Afinar acabó: con sus cambios ya se está probando otra vez (la nota vuelve a «Calculando…»). */
  function afinado(f: TrabajoVisto) {
    setTrabajo(null);
    if (f.estado === "fallido") setFallo(errorDeResultado(f.resultado, idioma) ?? t("trabajo.fallido"));
    else setCambios(((f.resultado as { datos?: { cambiados?: unknown[] } } | null)?.datos?.cambiados ?? []).length);
    setVuelta((v) => v + 1);
    alCambiar();
  }

  return (
    <section className="flex flex-col gap-2" data-parecido aria-labelledby={`parecido-${estiloId}`}>
      <h3 id={`parecido-${estiloId}`} className="titulo-seccion">{t("parecido.titulo")}</h3>
      {!p ? (
        <p className="sub" role="status">{calculando ? t("parecido.calculando") : t("parecido.sin_nota")}</p>
      ) : (
        <>
          <p className="parecido-nota tabular-nums" data-nota={p.nota}>{t("parecido.nota", { n: p.nota })}</p>
          <ul className="parecido-barras">
            {ASPECTOS.map((a) => {
              const n = p.por_aspecto[a];
              const cuenta = a !== "color" || p.cuenta_color;
              return (
                <li key={a} data-aspecto={a} data-afinable={p.afinable.includes(a) || undefined} data-cuenta={cuenta ? undefined : "no"}>
                  <span className="truncate">{t(`parecido.${a}`)}</span>
                  <span className="parecido-barra" aria-hidden="true">
                    <span style={{ width: `${n ?? 0}%` }} />
                  </span>
                  <span className="sub tabular-nums">{n === null ? t("parecido.sin_medir") : cuenta ? t("parecido.valor", { n }) : t("parecido.no_cuenta")}</span>
                </li>
              );
            })}
          </ul>
          {!p.cuenta_color && <p className="sub">{t("parecido.color_marca")}</p>}
          {p.por_aspecto.sonidos === null && <p className="sub">{t("parecido.sonidos_sin_original")}</p>}
        </>
      )}
      {(enviando || trabajo) && <p role="status" className="sub">{t("parecido.afinando")}</p>}
      {trabajo && <SeguirTrabajo id={trabajo} alTerminar={afinado} />}
      {cambios !== null && <p role="status" className="sub">{t("parecido.afinado", { n: cambios })}</p>}
      {p && p.afinable.length > 0 && !trabajo && !previa && !calculando && (
        <div className="flex flex-col gap-1">
          <button ref={boton} type="button" className="btn btn-borde btn-peq self-start" onClick={() => void pedirPrevia()}>
            <Sparkles aria-hidden="true" />
            {t("parecido.afinar")}
          </button>
          <p className="sub">{t("parecido.afinar_ayuda")}</p>
        </div>
      )}
      {previa && (
        <CConfirmarGasto
          titulo={t("parecido.afinar_titulo", { aspectos: previa.aspectos.map((a) => t(`parecido.${a}`)).join(", ") })}
          coste={0}
          estimacion={t("parecido.una_llamada")}
          queHara={idioma === "en" && previa.que_pasara_en ? previa.que_pasara_en : previa.que_pasara}
          avisos={avisosIdioma(previa.avisos, previa.avisos_en, idioma)}
          requiereExtra={false}
          etiquetaConfirmar={t("parecido.afinar_si")}
          enviando={enviando}
          alConfirmar={() => void confirmar()}
          alCancelar={() => setPrevia(null)}
          volverA={() => boton.current}
        />
      )}
      {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
    </section>
  );
}

const ICONO = { igual: Check, parecido: Waves, no: Minus } as const;
const CHIP = { igual: "ok", parecido: "aviso", no: "gris" } as const;
const TEXTO = { igual: "est3.igual", parecido: "est3.parecido", no: "est3.no" } as const;

/** `alProbar`: se lanza otra prueba, así quien pinta el fallo de la anterior lo quita (EC-2). */
export function EComparar({ estilo, probando = false, alCambiar, acciones, alCambiarModo, alProbar }: { estilo: EstiloLista; probando?: boolean; alCambiar: () => void; acciones?: ReactNode; alCambiarModo?: () => void; alProbar?: () => void }) {
  const { t, idioma } = useIdioma();
  const filas = estilo.origen ? filasCopiado(estilo.origen) : [];
  // Tras cambiar el interruptor, la prueba ya no enseña el estilo como queda: se ofrece probar otra vez (sin créditos).
  const [cambiado, setCambiado] = useState(false);
  const [trabajo, setTrabajo] = useState<string | null>(null);
  const [fin, setFin] = useState<TrabajoVisto | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const reprobando = !!trabajo && !fin;

  async function probarOtra() {
    setFallo(null);
    alProbar?.();
    const r = await llamar<{ trabajo_id: string }>(ruta(estilo.id, "validar"), { metodo: "POST" });
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : traducirError(r.error, idioma).mensaje);
    setCambiado(false);
    setFin(null);
    setTrabajo(r.datos.trabajo_id);
  }

  return (
    <div className="est3-comparar" data-comparar={estilo.id}>
      <div className="min-w-0">
        <p className="sub mb-1.5 truncate">{t("est3.original")}</p>
        <Original estiloId={estilo.id} />
      </div>
      <div className="min-w-0">
        <p className="sub mb-1.5 truncate">{t("est3.tu_video")}</p>
        <TuVideo key={fin ? `fin-${trabajo}` : "antes"} estilo={estilo} probando={probando || reprobando} alCambiar={alCambiar} />
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <EModoEstilo estiloId={estilo.id} alCambiar={() => { setCambiado(true); alCambiarModo?.(); }} />
        {cambiado && (estilo as { tiene_muestra?: boolean }).tiene_muestra !== false && !reprobando && (
          <button type="button" className="btn btn-borde btn-peq self-start" onClick={() => void probarOtra()}>
            <AudioLines aria-hidden="true" />
            {t("est3.probar_otra")}
          </button>
        )}
        {reprobando && <SeguirTrabajo id={trabajo} alTerminar={(f) => { setFin(f); alCambiar(); }} />}
        {fin?.estado === "fallido" && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("est3.prueba_fallida", { error: errorDeResultado(fin.resultado, idioma) ?? t("trabajo.fallido") })}</p>}
        {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
        {estilo.origen && <EParecido estiloId={estilo.id} probando={probando || reprobando} alCambiar={alCambiar} />}
        {estilo.origen && (
          <div>
            <h3 className="titulo-seccion">{t("est3.que_copio")}</h3>
            <p className="sub mb-1.5" data-limite-copia>{t("enl.limite_copia")}</p>
            {filas.length === 0 ? (
              <p className="sub">{t("est3.nada_copiado")}</p>
            ) : (
              <ul className="est3-copiado" data-copiado>
                {filas.map((f, i) => {
                  const Icono = ICONO[f.estado];
                  return (
                    <li key={i}>
                      <Icono className="i14 flex-none text-[var(--texto-3)]" aria-hidden="true" />
                      <div className="min-w-0 [overflow-wrap:anywhere]">
                        <b className="font-semibold">{f.que}</b>
                        {(f.detalle || f.tiempo_s !== null) && (
                          <div className="sub">
                            {f.tiempo_s !== null && <span className="tabular-nums">{segundoLegible(f.tiempo_s)}</span>}
                            {f.tiempo_s !== null && f.detalle && " · "}
                            {f.detalle}
                          </div>
                        )}
                      </div>
                      <span className={`chip ${CHIP[f.estado]}`}>{t(TEXTO[f.estado])}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        {acciones}
      </div>
    </div>
  );
}
