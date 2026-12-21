"use client";
// B5 · «Otro gancho», «Acortar» y «Reforzar CTA» bajo el guion en Vídeos y clips (contrato, regla 25; FR-015).
// Cada acción crea un guion nuevo con la versión siguiente; quien lo usa lo pone en lugar del que se ve.
import { useState } from "react";
import Link from "next/link";
import { Megaphone, RefreshCw, Scissors, type LucideIcon } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { ACCIONES_REHACER_UI, claveErrorClaude, type AccionRehacerUI } from "@/lib/contenido-ui";
import { useIdioma } from "./Idioma";
import { BotonReintentar, useFalloRed } from "./Conexion";

/** `tema`: lo traen las respuestas de la API (FR-016 lo usa al subir el bruto de este guion). */
export interface GuionVisto { id: string; texto: string; version: number; tema?: string }

/** Iconos de la maqueta (pantalla «guiones») para cada acción. */
const ICONO: Record<AccionRehacerUI, LucideIcon> = { otro_gancho: RefreshCw, acortar: Scissors, reforzar_cta: Megaphone };

/** `enLinea`: va dentro de la fila del título (Guiones, maqueta v3), sin el margen de arriba. */
export function PRehacerGuion({ guion, alRehacer, enLinea = false }: { guion: GuionVisto; alRehacer: (g: GuionVisto) => void; enLinea?: boolean }) {
  const { t } = useIdioma();
  const [ocupado, setOcupado] = useState<AccionRehacerUI | null>(null);
  const falloRed = useFalloRed();
  // Regla 22: sin conexión, «Reintentar» repite la misma acción (una vez, al pulsarlo).
  const [fallo, setFallo] = useState<{ texto: string; claude: boolean; repetir: AccionRehacerUI | null } | null>(null);
  // El aviso de «guion nuevo» solo vale mientras se ve ese mismo guion.
  const [hecho, setHecho] = useState<string | null>(null);

  async function rehacer(accion: AccionRehacerUI) {
    setFallo(null);
    setHecho(null);
    setOcupado(accion);
    const r = await llamar<{ guion: GuionVisto }>(`/api/guiones/${encodeURIComponent(guion.id)}/rehacer`, { metodo: "POST", cuerpo: { accion } });
    setOcupado(null);
    if (r.error) {
      const clave = claveErrorClaude(r.error.codigo);
      const { texto, sinRed } = falloRed(r.error, r.error.codigo === "error_red" ? t("app.error_red") : clave ? t(clave) : r.error.mensaje);
      return setFallo({ texto, claude: r.error.codigo === "claude_no_conectado", repetir: sinRed ? accion : null });
    }
    setHecho(r.datos.guion.id);
    alRehacer(r.datos.guion);
  }

  // En la fila del título, el aviso y el error salen del grupo y ocupan su propia línea (si no, rompen la fila).
  const linea = enLinea ? "basis-full " : "";
  const avisos = (
    <>
      {hecho === guion.id && <p role="status" className={`${linea}aviso-caja info mt-2`}>{t("p.reh_hecho", { n: guion.version })}</p>}
      {fallo && (
        <div role="alert" className={`${linea}aviso-caja mt-2 flex flex-wrap items-center gap-3`}>
          <span className="flex-1 [overflow-wrap:anywhere]">{fallo.texto}</span>
          {fallo.claude && <Link className="btn btn-borde" href="/ajustes">{t("p.ia_ir_ajustes")}</Link>}
          {fallo.repetir && <BotonReintentar alPulsar={() => void rehacer(fallo.repetir!)} desactivado={ocupado !== null} />}
        </div>
      )}
    </>
  );
  const grupo = (
    <div className={enLinea ? "min-w-0" : "mt-3"} role="group" aria-label={t("p.reh_titulo")}>
      <div className="flex flex-wrap gap-2">
        {ACCIONES_REHACER_UI.map((a) => {
          const Icono = ICONO[a.accion];
          return (
            <button key={a.accion} className="btn btn-borde btn-peq" disabled={ocupado !== null} onClick={() => void rehacer(a.accion)}>
              <Icono className="i14" />
              {/* Front fácil: «Reforzar el final» (maqueta v3) en vez de «Reforzar CTA». */}
              {a.accion === "reforzar_cta" ? t(ocupado === a.accion ? "gui3.reforzar_final_ocupado" : "gui3.reforzar_final") : ocupado === a.accion ? t(a.claveOcupado) : t(a.clave)}
            </button>
          );
        })}
      </div>
      {!enLinea && avisos}
    </div>
  );
  return enLinea ? <>{grupo}{avisos}</> : grupo;
}
