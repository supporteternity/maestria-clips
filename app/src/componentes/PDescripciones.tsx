"use client";
// B4 · «Escribir descripciones» en Versiones (contrato, regla 24; FR-024): Claude escribe el gancho y la descripción
// de cada versión del clip elegido, con los mismos 5 hashtags. Solo a petición; no se editan a mano en la v1.
// P7 · Al volver al clip enseña las ya guardadas (regla 28: GET /api/clips/:id/versiones trae gancho y descripcion).
import { useEffect, useState } from "react";
import Link from "next/link";
import { llamar } from "@/lib/llamar";
import { claveErrorClaude, partirDescripcion } from "@/lib/contenido-ui";
import { useIdioma } from "./Idioma";
import { AvisoFallo } from "./Estados";
import { BotonReintentar, useFalloRed } from "./Conexion";
import { MessageSquareText } from "lucide-react";

interface VersionDescrita { id: string; formato: string; gancho: string; descripcion: string }
/** Una versión descrita con su número en el clip (1, 2, …). */
type VersionNumerada = VersionDescrita & { n: number };
interface VersionLeida { id: string; formato: string; gancho: string | null; descripcion: string | null }

/** Las versiones con gancho y descripción ya guardados (regla 28), con su número en el clip; null si no hay ninguna. */
export function descripcionesGuardadas(versiones: VersionLeida[]): VersionNumerada[] | null {
  const lista: VersionNumerada[] = [];
  versiones.forEach((v, i) => {
    if (v.gancho !== null && v.descripcion !== null) lista.push({ id: v.id, formato: v.formato, gancho: v.gancho, descripcion: v.descripcion, n: i + 1 });
  });
  return lista.length > 0 ? lista : null;
}
/** N10 · El aviso «Descripciones guardadas en {n} versiones» con 1 va en singular. */
export function claveDescHecho(n: number): "n10.desc_hecho_una" | "p.desc_hecho" {
  return n === 1 ? "n10.desc_hecho_una" : "p.desc_hecho";
}
const FORMATOS_CONOCIDOS = ["base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"];

/** M7: `recarga` cambia cuando terminan unas versiones nuevas del clip; entonces se vuelven a leer (las de antes ya no valen). */
export function PDescripciones({ clipId, recarga = 0 }: { clipId: string; recarga?: number }) {
  const { t } = useIdioma();
  const [tema, setTema] = useState("");
  const [enviando, setEnviando] = useState(false);
  const falloRed = useFalloRed();
  // Regla 22: sin conexión sale «Reintentar», que vuelve a pedirlas una vez al pulsarlo.
  const [fallo, setFallo] = useState<{ texto: string; claude: boolean; sinRed: boolean } | null>(null);
  const [hechas, setHechas] = useState<{ lista: VersionNumerada[]; origen: "nuevas" | "guardadas" } | null>(null);

  // U6-3: si la lectura de las guardadas falla se dice, con Reintentar (antes parecía que no había ninguna).
  const [falloLectura, setFalloLectura] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  // Otro clip (o versiones nuevas, M7): lo escrito para las anteriores deja de valer; se leen las que ya tiene guardadas.
  useEffect(() => {
    setHechas(null);
    setFallo(null);
    setFalloLectura(false);
    if (!clipId) return;
    let vivo = true;
    void llamar<{ versiones: VersionLeida[] }>(`/api/clips/${encodeURIComponent(clipId)}/versiones`).then((r) => {
      if (!vivo) return;
      if (r.error) return setFalloLectura(true);
      const guardadas = descripcionesGuardadas(r.datos.versiones);
      // Si mientras tanto se han escrito otras, mandan las nuevas.
      if (guardadas) setHechas((h) => h ?? { lista: guardadas, origen: "guardadas" });
    });
    return () => {
      vivo = false;
    };
  }, [clipId, recarga, vuelta]);

  async function escribir(ev?: React.FormEvent) {
    ev?.preventDefault();
    if (!clipId) return;
    setFallo(null);
    // Las guardadas siguen valiendo hasta que lleguen las nuevas (si Claude falla, no se guarda nada).
    setHechas((h) => (h?.origen === "guardadas" ? h : null));
    setEnviando(true);
    const r = await llamar<{ versiones: VersionDescrita[]; hashtags: string[] }>(`/api/clips/${encodeURIComponent(clipId)}/descripciones`, {
      metodo: "POST",
      cuerpo: tema.trim() ? { tema: tema.trim() } : {},
    });
    setEnviando(false);
    if (r.error) {
      const clave = claveErrorClaude(r.error.codigo);
      const { texto, sinRed } = falloRed(r.error, r.error.codigo === "error_red" ? t("app.error_red") : clave ? t(clave) : r.error.mensaje);
      return setFallo({ texto, claude: r.error.codigo === "claude_no_conectado", sinRed });
    }
    setHechas({ lista: r.datos.versiones.map((v, i) => ({ ...v, n: i + 1 })), origen: "nuevas" });
  }

  const etiquetaFormato = (f: string) => (FORMATOS_CONOCIDOS.includes(f) ? t(`b.ver.formato_${f}` as "b.ver.formato_base") : f || "—");

  return (
    <section className="vidrio tarjeta" aria-labelledby="desc-titulo">
      <h2 id="desc-titulo" className="titulo-seccion">{t("p.desc_titulo")}</h2>
      <p className="sub mt-2">{t("p.desc_sub")}</p>
      <form onSubmit={escribir} className="mt-3 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <label className="et !mt-0" htmlFor="desc-tema">{t("p.desc_tema")}</label>
          <input id="desc-tema" value={tema} onChange={(e) => setTema(e.target.value)} disabled={enviando} />
        </div>
        <button className="btn btn-borde" disabled={enviando || !clipId}>
          <MessageSquareText aria-hidden="true" />
          {enviando ? t("p.desc_escribiendo") : t("p.desc_boton")}
        </button>
      </form>
      {!clipId && <p className="sub mt-2">{t("p.desc_elige_clip")}</p>}
      {falloLectura && <div className="mt-3"><AvisoFallo tipo="red" reintentar={() => setVuelta((n) => n + 1)} /></div>}

      {fallo && (
        <div role="alert" className="aviso-caja mt-3 flex flex-wrap items-center gap-3">
          <span className="flex-1 [overflow-wrap:anywhere]">{fallo.texto}</span>
          {fallo.claude && <Link className="btn btn-borde" href="/ajustes">{t("p.ia_ir_ajustes")}</Link>}
          {fallo.sinRed && <BotonReintentar alPulsar={() => void escribir()} desactivado={enviando} />}
        </div>
      )}

      {hechas && (
        <>
          <p role="status" className="aviso-caja info mt-3">
            {hechas.origen === "nuevas" ? t(claveDescHecho(hechas.lista.length), { n: hechas.lista.length }) : t("bib7.desc_guardadas")}
          </p>
          {/* Como «ver versión» de la maqueta: la ficha 9:16 de la versión a la izquierda y su texto a la derecha. */}
          <ol className="mt-3 flex flex-col gap-3">
            {hechas.lista.map((v) => {
              const d = partirDescripcion(v.descripcion);
              return (
                <li key={v.id} className="flex min-w-0 items-start gap-3 rounded-2xl border border-[var(--borde)] bg-[var(--solido)] p-3">
                  <div className="flex aspect-[9/16] w-[72px] flex-none items-start justify-center overflow-hidden rounded-xl bg-[linear-gradient(170deg,#c9d7fb,#7d9ff0_55%,#2b59d1)] px-1 pt-3 sm:w-[96px]">
                    <span className="rounded-md bg-white px-1 py-[3px] text-center text-[9.5px] font-extrabold leading-tight text-[#0f1a33] [overflow-wrap:anywhere] sm:text-[10.5px]">{etiquetaFormato(v.formato)}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <b className="block">{t("b.ver.version", { n: v.n })}</b>
                    <p className="mt-2"><span className="sub">{t("p.desc_gancho")}: </span><strong className="[overflow-wrap:anywhere]">{v.gancho}</strong></p>
                    <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{d.texto}</p>
                    {d.hashtags && <p className="mt-1 font-medium text-[var(--primario)] [overflow-wrap:anywhere] [.dark_&]:text-[#a9c1ff]" aria-label={t("p.desc_hashtags")}>{d.hashtags}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}
