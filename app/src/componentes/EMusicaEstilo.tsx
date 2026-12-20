"use client";
// Mejoras 19-dic (música, decisión 5 del dueño): en la tarjeta del estilo, la canción del reel original (solo su nombre) y
// el selector «Música de este estilo» (pistas de Mi marca → Música y «Sin música»), que guarda con PUT /api/estilos/:id/musica.
import { useId, useState } from "react";
import Link from "next/link";
import { Music } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { traducirError } from "@/lib/errores-ui";
import { useIdioma } from "./Idioma";

export function EMusicaEstilo({ estiloId, pistaId, cancion, pistas }: { estiloId: string; pistaId: string | null; cancion: string | null; pistas: readonly { id: string; nombre: string }[] }) {
  const { t, idioma } = useIdioma();
  const id = useId();
  const [elegida, setElegida] = useState(pistaId ?? "");
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ fallo: boolean; texto: string } | null>(null);

  async function elegir(valor: string) {
    const antes = elegida;
    setElegida(valor);
    setOcupado(true);
    setAviso(null);
    const r = await llamar<{ pista_id: string | null }>(`/api/estilos/${estiloId}/musica`, { metodo: "PUT", cuerpo: { pista_id: valor || null } });
    setOcupado(false);
    if (r.error) {
      setElegida(antes);
      return setAviso({ fallo: true, texto: r.error.codigo === "error_red" ? t("app.error_red") : traducirError(r.error, idioma).mensaje });
    }
    setAviso({ fallo: false, texto: t("e.mus_guardada") });
  }

  return (
    <div className="flex flex-col gap-1.5 text-[13px]" data-musica-estilo>
      {cancion && (
        <span className="sub inline-flex items-center gap-1 [overflow-wrap:anywhere]">
          <Music className="i14" aria-hidden="true" />
          {t("e.mus_original", { cancion })}
        </span>
      )}
      <label className="text-[12px] font-semibold text-[var(--texto-2)]" htmlFor={id}>{t("e.mus_et")}</label>
      <select id={id} value={elegida} disabled={ocupado} aria-describedby={`${id}-ayuda`} onChange={(e) => void elegir(e.target.value)} className="max-w-full">
        <option value="">{t("e.mus_sin")}</option>
        {pistas.map((p) => (
          <option key={p.id} value={p.id}>{p.nombre}</option>
        ))}
      </select>
      <p id={`${id}-ayuda`} className="sub !text-[12px]">
        {t("e.mus_ayuda")} <Link className="font-semibold underline underline-offset-2" href="/marca#marca-musica">{t("e.mus_ir")}</Link>
      </p>
      {aviso && <p role={aviso.fallo ? "alert" : "status"} className={`aviso-caja ${aviso.fallo ? "" : "info"} [overflow-wrap:anywhere]`}>{aviso.texto}</p>}
    </div>
  );
}
