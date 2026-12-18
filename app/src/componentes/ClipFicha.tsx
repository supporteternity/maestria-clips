"use client";
// F3b · ficha de un clipper (verClipper de la maqueta v2): estado, metas de hoy, a cobrar y sus cuentas.
// Las cuentas vienen de GET /api/central/clippers/:id (la RLS de cuenta_social decide qué se ve).
// «Dar el check» es de Revisión (F4a). Aquí solo «Quitar el check» (auditoría 18-dic), para quien puede revisar.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Scissors, X } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { puede } from "@/lib/permisos";
import type { ErrorApi } from "@/lib/errores-ui";
import type { CuentaFicha, FilaClipper, ResumenClippers } from "@/app/api/central/clippers/datos";
import { aCobrar, dinero } from "./ClipLista";
import { Esqueleto } from "./Logs";
import { useIdioma } from "./Idioma";
import { useVentanaModal } from "./useVentanaModal";

const RED: Record<CuentaFicha["red"], [string, string]> = { instagram: ["ig", "IG"], tiktok: ["tt", "TT"], youtube: ["yt", "YT"], facebook: ["fb", "FB"] };

export function ClipFichaCuerpo({
  clipper,
  cliente,
  metas,
  tarifa,
  cuentas,
  alQuitarCheck,
}: {
  clipper: FilaClipper;
  cliente: string;
  metas: ResumenClippers["metas"];
  tarifa: number;
  cuentas: CuentaFicha[] | null;
  /** Solo si quien mira puede revisar: con él sale «Quitar el check» al clipper que lo tiene. */
  alQuitarCheck?: () => void;
}) {
  const { t, idioma } = useIdioma();
  const kpis: [string, string][] = [
    [t("v2.f3b.ficha_clips"), `${clipper.clips_hoy}/${metas.clips}`],
    [t("v2.f3b.ficha_trials"), `${clipper.trials_hoy}/${metas.trials}`],
    [t("v2.f3b.ficha_cobrar"), dinero(aCobrar(clipper.vistas_mes, tarifa), idioma)],
  ];
  return (
    <>
      <p className="sub" style={{ margin: "4px 0 14px" }}>
        {t("v2.f3b.ficha_sub", { cliente, n: clipper.cuentas, estado: t(clipper.en_prueba ? "v2.f3b.en_prueba" : "v2.f3b.con_check") })}
      </p>
      {alQuitarCheck && !clipper.en_prueba && (
        <button type="button" className="btn btn-borde btn-peq mb-3" onClick={alQuitarCheck}>{t("v2.f3b.quitar_check")}</button>
      )}
      <div className="rejilla g3">
        {kpis.map(([rotulo, valor]) => (
          <div key={rotulo} className="tarjeta kpi" style={{ background: "var(--panel-2)", padding: 14 }}>
            <div className="titulo-seccion">{rotulo}</div>
            <b style={{ fontSize: 22 }}>{valor}</b>
          </div>
        ))}
      </div>
      <h3 style={{ margin: "16px 0 6px", fontSize: 14 }}>{t("v2.f3b.ficha_cuentas")}</h3>
      {cuentas === null ? (
        <Esqueleto filas={2} />
      ) : cuentas.length === 0 ? (
        <p className="sub">{t("v2.f3b.sin_cuentas")}</p>
      ) : (
        <table>
          <tbody>
            {cuentas.map((c) => (
              <tr key={c.id}>
                <td>
                  <span className="fila" style={{ gap: 8, flexWrap: "nowrap" }}>
                    <span className={`red ${RED[c.red][0]}`} aria-hidden="true">{RED[c.red][1]}</span>
                    <span className="sr-only">{c.red}</span>
                    <span className="[overflow-wrap:anywhere]">{c.usuario}</span>
                  </span>
                </td>
                <td>{c.compartida && <span className="chip gris">{t("v2.f3b.compartida")}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export function ClipFicha({ clipper, datos, alCerrar }: { clipper: FilaClipper; datos: ResumenClippers; alCerrar: () => void }) {
  const { t } = useIdioma();
  const modal = useVentanaModal<HTMLDivElement>(alCerrar);
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const [cuentas, setCuentas] = useState<CuentaFicha[] | null>(null);
  const [error, setError] = useState<ErrorApi | null>(null);
  const [enPrueba, setEnPrueba] = useState(clipper.en_prueba);
  const [quitado, setQuitado] = useState(false);

  async function quitarCheck() {
    setError(null);
    const r = await llamar(`/api/central/clippers/${encodeURIComponent(clipper.persona_id)}/quitar-check`, { metodo: "POST", cuerpo: {} });
    if (r.error) return setError(r.error);
    setEnPrueba(true);
    setQuitado(true);
  }

  useEffect(() => cerrarRef.current?.focus(), []);
  useEffect(() => {
    let vigente = true;
    void llamar<{ cuentas: CuentaFicha[] }>(`/api/central/clippers/${encodeURIComponent(clipper.persona_id)}`).then((r) => {
      if (!vigente) return;
      if (r.error) setError(r.error);
      else setCuentas(r.datos.cuentas);
    });
    return () => {
      vigente = false;
    };
  }, [clipper.persona_id]);

  // En un portal: el vidrio (backdrop-filter) de la tarjeta encerraría la capa «fixed» dentro de ella.
  return createPortal(
    <div className="capa" onClick={(e) => e.target === e.currentTarget && alCerrar()}>
      <div ref={modal} className="ventana" role="dialog" aria-modal="true" aria-labelledby="clip-ficha-titulo">
        <h2 id="clip-ficha-titulo">
          <Scissors aria-hidden="true" />
          {clipper.nombre}
          <button ref={cerrarRef} type="button" className="ml-auto grid h-[34px] w-[34px] place-items-center rounded-full border border-[var(--borde-fuerte)]" aria-label={t("v2.f3b.cerrar")} onClick={alCerrar}>
            <X aria-hidden="true" className="!h-3.5 !w-3.5" />
          </button>
        </h2>
        <ClipFichaCuerpo
          clipper={{ ...clipper, en_prueba: enPrueba }}
          cliente={datos.cliente.nombre}
          metas={datos.metas}
          tarifa={datos.tarifa_por_mil}
          cuentas={error ? [] : cuentas}
          alQuitarCheck={puede(datos.rol, "revisar") ? () => void quitarCheck() : undefined}
        />
        {quitado && <p role="status" className="sub mt-2">{t("v2.f3b.check_quitado")}</p>}
        {error && <p role="alert" className="aviso-caja mt-3">{error.codigo === "error_red" ? t("app.error_red") : error.mensaje}</p>}
        <div className="fila mt-[18px]">
          <span className="sp" />
          <button type="button" className="btn btn-borde" onClick={alCerrar}>{t("v2.f3b.cerrar")}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
