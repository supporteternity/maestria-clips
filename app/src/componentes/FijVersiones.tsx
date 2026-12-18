// F8 · Tarjeta «Versiones» de Fijados (maqueta v2, V.fijados): una imagen por frase, su estado, la cuenta y «Publicar».
// Sin estado propio: lo lleva FijPantalla. Tras publicar enseña cómo fijarlo a mano (no sabemos si Instagram deja por API).
import { Send } from "lucide-react";
import type { ClaveTexto } from "@/i18n/textos";
import type { FijadoPublico } from "@/app/api/fijados/fijados";

const CHIP: Record<FijadoPublico["estado"], string> = { generado: "chip gris", en_zernio: "chip morado", dudoso: "chip aviso", publicada: "chip ok", fallida: "chip mal" };

/** P4-3: lo que «Publicar» envía. Lo publicado y lo que ya está en Zernio no se reenvía; lo dudoso se comprueba antes. */
export const porEnviar = (f: Pick<FijadoPublico, "estado">) => f.estado === "generado" || f.estado === "fallida" || f.estado === "dudoso";

export function FijVersiones({
  fijados,
  cuentas,
  cuenta,
  elegirCuenta,
  alPublicar,
  ocupado,
  aviso,
  t,
}: {
  fijados: FijadoPublico[];
  cuentas: { id: string; usuario: string }[];
  cuenta: string;
  elegirCuenta: (id: string) => void;
  alPublicar: () => void;
  ocupado: boolean;
  aviso: "fijar_a_mano" | null;
  t: (k: ClaveTexto, v?: Record<string, string | number>) => string;
}) {
  const pendientes = fijados.filter(porEnviar).length;
  return (
    <div className="tarjeta vidrio">
      <h2 className="text-base font-semibold">{t("v2.f8.versiones")}</h2>
      {fijados.length === 0 ? (
        <p className="sub" style={{ marginTop: 10 }}>
          {t("v2.f8.vacio")}
        </p>
      ) : (
        <ul className="grid gap-3" style={{ marginTop: 14, gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
          {fijados.map((f) => (
            <li key={f.id} className="flex flex-col gap-1.5">
              <img src={f.url} alt={f.frase} loading="lazy" style={{ width: "100%", aspectRatio: "4 / 5", objectFit: "cover", borderRadius: 14, background: "#0f0f0f" }} />
              <span className={CHIP[f.estado]} title={f.error ?? undefined} style={{ alignSelf: "flex-start" }}>
                {t(`v2.f8.estado.${f.estado}` as ClaveTexto)}
              </span>
              {(f.estado === "en_zernio" || f.estado === "dudoso") && <span className="sub text-xs">{t(`v2.f8.ayuda.${f.estado}` as ClaveTexto)}</span>}
            </li>
          ))}
        </ul>
      )}
      {fijados.length > 0 && (
        <div className="fila" style={{ marginTop: 16 }}>
          {cuentas.length ? (
            <label className="flex items-center gap-2 text-sm">
              <span className="sub">{t("v2.f8.cuenta_publicar")}</span>
              <select value={cuenta} onChange={(e) => elegirCuenta(e.target.value)} style={{ width: "auto" }}>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    @{c.usuario}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="sub">{t("v2.f8.sin_cuentas")}</p>
          )}
          <span className="flex-1" />
          <button type="button" className="btn btn-primario" disabled={ocupado || !cuenta || !cuentas.length || pendientes === 0} onClick={alPublicar}>
            <Send size={16} aria-hidden="true" />
            {ocupado ? t("v2.f8.publicando") : t("v2.f8.publicar")}
          </button>
        </div>
      )}
      {fijados.length > 0 && pendientes === 0 && !aviso && (
        <p className="sub" style={{ marginTop: 8 }}>
          {t("v2.f8.nada_que_publicar")}
        </p>
      )}
      {aviso === "fijar_a_mano" && (
        <p role="status" className="aviso-caja info" style={{ marginTop: 12 }}>
          {t("v2.f8.aviso_fijar")}
        </p>
      )}
    </div>
  );
}
