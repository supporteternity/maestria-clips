"use client";
// Avisos comunes de carga y de fallo para las pantallas (mismo aspecto que Logs).
import Link from "next/link";
import { useIdioma } from "./Idioma";

export type Fallo = "sin_sesion" | "red";

/**
 * Mejoras 19-dic (fallos silenciosos): un GET opcional que falla con 403, 404 o 409 dice «esto no va contigo» (sin
 * central, sin permiso, sin cliente elegido) y se oculta; cualquier otro fallo se avisa con AvisoFallo.
 */
export function falloAvisable(estado: number): Fallo | null {
  if (estado === 403 || estado === 404 || estado === 409) return null;
  return estado === 401 ? "sin_sesion" : "red";
}

export function Cargando() {
  const { t } = useIdioma();
  return <p className="sub" role="status">{t("app.cargando")}</p>;
}

export function AvisoFallo({ tipo, reintentar }: { tipo: Fallo; reintentar: () => void }) {
  const { t } = useIdioma();
  return (
    <div role="alert" className="aviso-caja flex flex-wrap items-center gap-3">
      <span className="flex-1">{tipo === "sin_sesion" ? t("app.sin_sesion") : t("app.error_red")}</span>
      {tipo === "sin_sesion" ? (
        <Link href="/bienvenida" className="btn btn-borde">{t("app.ir_entrar")}</Link>
      ) : (
        <button className="btn btn-borde" onClick={reintentar}>{t("app.reintentar")}</button>
      )}
    </div>
  );
}

/** Tanda 3: pantalla vacía común. Texto y, si hay un siguiente paso, un botón (enlace con href, o acción con onClick). */
export function Vacio({ texto, icono, boton, href, onClick, className = "" }: { texto: React.ReactNode; icono?: React.ReactNode; boton?: string; href?: string; onClick?: () => void; className?: string }) {
  return (
    <div className={`vacio flex flex-col items-center gap-3 ${className}`}>
      {icono}
      <p>{texto}</p>
      {boton && href ? (
        <Link href={href} className="btn btn-borde">{boton}</Link>
      ) : boton && onClick ? (
        <button type="button" className="btn btn-borde" onClick={onClick}>{boton}</button>
      ) : null}
    </div>
  );
}
