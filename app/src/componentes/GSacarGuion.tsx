"use client";
// Guiones · paso 2 (front fácil, Fase 3): un solo botón «Sacar el guion» que encadena transcribir (ScrapeCreators,
// 1 crédito con CConfirmarGasto) → extraer la estructura → escribir el guion, con las fases a la vista. Sale de
// `FilaCompetencia` de BVideos (antes tres botones): misma confirmación de gasto, mismo foco tras «Sí», mismo
// «Reintentar» sin red (regla 22) y el mismo aviso del reel largo que solo trae el pie.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, WandSparkles } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { VideoCompetencia } from "@/lib/competencia";
import { claveErrorClaude } from "@/lib/contenido-ui";
import { FASES_GUION, sacarGuion, temaDelGuion, type FaseGuion } from "@/lib/guiones-ui";
import { reelTranscrito, type VistaTexto } from "@/lib/pantallas-b";
import { avisosIdioma } from "@/lib/publicar-ui";
import { CConfirmarGasto } from "./CConfirmarGasto";
import { BotonReintentar, useFalloRed } from "./Conexion";
import { useIdioma } from "./Idioma";
import { FotoGancho } from "./PBiblioteca";
import type { GuionVisto } from "./PRehacerGuion";

export function GSacarGuion({ v, alListo, alTranscrito }: { v: VideoCompetencia; alListo: (g: GuionVisto & { tema: string }) => void; alTranscrito: () => void }) {
  const { t, idioma } = useIdioma();
  const falloRed = useFalloRed();
  const [tema, setTema] = useState("");
  const [fase, setFase] = useState<FaseGuion | null>(null);
  /** La transcripción ya está hecha aunque la lista de la competencia aún no lo diga. */
  const [transcritoAqui, setTranscritoAqui] = useState(false);
  const transcrito = transcritoAqui || reelTranscrito(v, null);
  const [gasto, setGasto] = useState<VistaTexto | null>(null);
  const responderGasto = useRef<((si: { confirmarTope: boolean } | null) => void) | null>(null);
  const [fallo, setFallo] = useState<{ texto: string; claude: boolean; reintentar: boolean } | null>(null);
  const [soloPie, setSoloPie] = useState(false);
  /** ui-3: tras «Sí» el botón queda desactivado; el foco va a las fases. */
  const boton = useRef<HTMLButtonElement>(null);
  const estado = useRef<HTMLOListElement>(null);
  const trasSi = useRef(false);
  const fasesVisibles = fase !== null && !gasto;
  useEffect(() => {
    if (fasesVisibles && trasSi.current) estado.current?.focus();
    trasSi.current = false;
  }, [fasesVisibles]);

  async function sacar(ev?: React.FormEvent) {
    ev?.preventDefault();
    setFallo(null);
    setSoloPie(false);
    const r = await sacarGuion({ id: v.id, transcrito }, tema, {
      llamar,
      confirmar: (vista) => new Promise((resolver) => { responderGasto.current = resolver; setGasto(vista); }),
      alFase: (f) => {
        if (f !== "transcribir" && !transcrito) {
          setTranscritoAqui(true);
          alTranscrito();
        }
        setFase(f);
      },
    });
    setFase(null);
    if (r.ok) return alListo({ ...r.guion, tema: r.guion.tema ?? temaDelGuion(tema, r.estructura) });
    if ("cancelado" in r) return;
    if ("pie" in r) return setSoloPie(true);
    const clave = claveErrorClaude(r.error.codigo);
    const f = falloRed(r.error, r.error.codigo === "error_red" ? t("app.error_red") : clave ? t(clave) : r.error.mensaje || t("cont5.transcribir_fallo"));
    setFallo({ texto: f.texto, claude: r.error.codigo === "claude_no_conectado", reintentar: f.sinRed });
  }
  function responder(si: { confirmarTope: boolean } | null) {
    trasSi.current = !!si;
    setGasto(null);
    responderGasto.current?.(si);
    responderGasto.current = null;
  }

  const actual = fase ? FASES_GUION.indexOf(fase) : -1;
  return (
    <div className="vidrio tarjeta">
      <div className="gui3-estudio sacar">
        <div className="mx-auto w-full max-w-[200px]">
          <FotoGancho src={v.fotograma_url} alt={t("b.comp2.alt_gancho", { usuario: v.usuario })} texto={`@${v.usuario}`} />
        </div>
        <form onSubmit={sacar} className="min-w-0">
          <h2 className="text-[20px] font-semibold">{t("gui3.sacar_titulo")}</h2>
          <p className="sub mt-1">{t("gui3.sacar_sub")}</p>
          <label className="et" htmlFor="gui3-tema">{t("gui3.tema")}</label>
          <input id="gui3-tema" value={tema} onChange={(e) => setTema(e.target.value)} placeholder={t("gui3.tema_ej")} disabled={fase !== null} autoComplete="off" />
          {fasesVisibles && (
            <ol ref={estado} tabIndex={-1} role="status" aria-label={t("gui3.sacando")} className="pasos mt-4">
              {FASES_GUION.map((f, i) => {
                const hecho = i < actual || (f === "transcribir" && transcrito);
                return (
                  <li key={f} className={`paso ${hecho ? "hecho" : i === actual ? "va" : ""}`}>
                    <i aria-hidden="true">{hecho ? <Check className="i14" /> : i + 1}</i>
                    {t(`gui3.fase_${f}`)}
                  </li>
                );
              })}
            </ol>
          )}
          <div className="fila mt-4">
            <button ref={boton} className="btn btn-primario btn-grande" disabled={fase !== null}>
              <WandSparkles />
              {fase !== null ? t("gui3.sacando") : t("gui3.sacar")}
            </button>
            <span className="sub">{t(transcrito ? "gui3.sacar_gratis" : "gui3.sacar_coste")}</span>
          </div>
          {gasto && (
            <div className="mt-3">
              <CConfirmarGasto
                titulo={t("b.comp2.v_titulo")}
                coste={gasto.coste_creditos}
                queHara={idioma === "en" ? gasto.que_pasara_en ?? gasto.que_pasara : gasto.que_pasara}
                avisos={avisosIdioma(gasto.avisos, gasto.avisos_en, idioma)}
                requiereExtra={gasto.requiere_confirmacion_extra}
                quedan={gasto.quedan}
                etiquetaConfirmar={t("b.comp2.v_si")}
                alConfirmar={(confirmarTope) => responder({ confirmarTope })}
                alCancelar={() => responder(null)}
                volverA={() => (boton.current && !boton.current.disabled ? boton.current : estado.current)}
              />
            </div>
          )}
          {soloPie && (
            <p role="status" className="aviso-caja mt-3">
              {t("b.comp2.v_pie")} <Link className="font-semibold underline underline-offset-2" href="/competencia">{t("b.comp2.v_ir_competencia")}</Link>
            </p>
          )}
          {fallo && (
            <div role="alert" className="aviso-caja mt-3 flex flex-wrap items-center gap-3">
              <span className="flex-1 [overflow-wrap:anywhere]">{fallo.texto}</span>
              {fallo.claude && <Link className="btn btn-borde" href="/ajustes">{t("p.ia_ir_ajustes")}</Link>}
              {fallo.reintentar && <BotonReintentar alPulsar={() => void sacar()} desactivado={fase !== null} />}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
