"use client";
// Contenido publicado (F5a, V.publicado de docs/maqueta-v2.html): todo lo publicado en las cuentas del cliente con su
// última lectura, y los que están pegando. Solo lectura: ningún botón de editar ni publicar (la RLS tampoco lo deja).
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { ErrorApi } from "@/lib/errores-ui";
import type { Rol } from "@/lib/central/tipos";
import type { Publicado } from "@/lib/central/panel";
import { numero } from "@/lib/formato-graficos";
import { useIdioma } from "@/componentes/Idioma";
import { BotonReintentar, useFalloRed } from "@/componentes/Conexion";
import { TablaPegando, useNombres } from "@/componentes/InicioEquipo";

export type DatosPublicado = Publicado & { rol: Rol | null };

export function PublicadoVista({ datos }: { datos: DatosPublicado }) {
  const { t, idioma } = useIdioma();
  const nombres = useNombres();
  const fecha = (iso: string | null) => {
    const ms = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(ms) ? new Date(ms).toLocaleDateString(idioma === "en" ? "en-GB" : "es-ES", { day: "numeric", month: "short" }) : "—";
  };
  return (
    <>
      <div className="aviso-ro" role="note">
        <Eye aria-hidden="true" className="size-4" />
        {t("v2.f5a.solo_lectura_publicado")}
      </div>
      <section className="tarjeta vidrio" aria-labelledby="publicado-todo">
        <h3 id="publicado-todo" className="mb-1.5">{t("v2.f5a.publicado_titulo")}</h3>
        {datos.publicaciones.length === 0 ? (
          <p className="vacio">{t("v2.f5a.publicado_vacio")}</p>
        ) : (
          // D1: en 375 px se desliza la tabla, no la página (como TablaPegando).
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t("v2.f5a.col_cuenta")}</th>
                  <th scope="col">{t("v2.f5a.col_tipo")}</th>
                  <th scope="col">{t("v2.f5a.col_publicado")}</th>
                  <th scope="col">{t("v2.f5a.col_vistas")}</th>
                  <th scope="col">{t("v2.f5a.col_likes")}</th>
                  <th scope="col">{t("v2.f5a.col_comentarios")}</th>
                  <th scope="col">{t("v2.f5a.col_compartidos")}</th>
                </tr>
              </thead>
              <tbody>
                {datos.publicaciones.map((f) => (
                  <tr key={f.clave}>
                    <td>
                      <b>@{f.nombre}</b> <span className="sub">{nombres.red(f.red)}</span>
                    </td>
                    <td><span className="chip">{nombres.tipo(f.tipo)}</span></td>
                    <td className="sub">{fecha(f.publicada_en)}</td>
                    <td>{numero(f.vistas, idioma)}</td>
                    <td>{numero(f.likes, idioma)}</td>
                    <td>{numero(f.comentarios, idioma)}</td>
                    <td>{numero(f.compartidos, idioma)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="tarjeta vidrio" aria-labelledby="publicado-pegando">
        <h3 id="publicado-pegando" className="mb-1.5">{t("v2.f5a.pegando_titulo")}</h3>
        <TablaPegando filas={datos.pegando} umbral={datos.umbral_pegando} />
      </section>
    </>
  );
}

/** Lee GET /api/central/publicado; sin sesión, a la entrada; si falla, aviso con Reintentar. */
export function ContenidoPublicado() {
  const { t } = useIdioma();
  const router = useRouter();
  const falloRed = useFalloRed();
  const [datos, setDatos] = useState<DatosPublicado | null>(null);
  const [error, setError] = useState<ErrorApi | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const reintentar = useCallback(() => {
    setError(null);
    setDatos(null);
    setVuelta((n) => n + 1);
  }, []);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const r = await llamar<DatosPublicado>("/api/central/publicado");
      if (!vivo) return;
      if (r.error) {
        if (r.estado === 401) return router.replace("/bienvenida");
        return setError(r.error);
      }
      setDatos(r.datos);
    })();
    return () => {
      vivo = false;
    };
  }, [router, vuelta]);

  if (error)
    return (
      <div role="alert" className="aviso-caja flex flex-wrap items-center gap-3">
        <span className="flex-1">{falloRed(error, error.mensaje || t("v2.f5a.error")).texto}</span>
        <BotonReintentar alPulsar={reintentar} />
      </div>
    );
  if (!datos) return <div aria-busy="true" aria-label={t("app.cargando")} className="esqueleto h-[260px]" />;
  return <PublicadoVista datos={datos} />;
}
