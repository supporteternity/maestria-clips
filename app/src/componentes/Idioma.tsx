"use client";
// Idioma de la interfaz (es/en). Se recuerda en este navegador.
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { traducir, type ClaveTexto, type IdiomaInterfaz } from "@/i18n/textos";
import { ATRIBUTO_IDIOMA_PENDIENTE } from "@/lib/idioma-head";

const CLAVE = "mclips_idioma";

interface ValorIdioma {
  idioma: IdiomaInterfaz;
  cambiar: (i: IdiomaInterfaz) => void;
  t: (clave: ClaveTexto, vars?: Record<string, string | number>) => string;
}

const Contexto = createContext<ValorIdioma | null>(null);

export function ProveedorIdioma({ children }: { children: React.ReactNode }) {
  const [idioma, setIdioma] = useState<IdiomaInterfaz>("es");

  useEffect(() => {
    const guardado = localStorage.getItem(CLAVE);
    if (guardado === "es" || guardado === "en") setIdioma(guardado);
  }, []);

  useEffect(() => {
    document.documentElement.lang = idioma;
    // U6-6: SCRIPT_IDIOMA tapa la página con inglés guardado; se destapa cuando ya se pinta en ese idioma, no antes.
    let guardado: string | null = null;
    try {
      guardado = localStorage.getItem(CLAVE);
    } catch {
      // sin almacenamiento: nada que esperar
    }
    if (guardado !== "en" || idioma === "en") document.documentElement.removeAttribute(ATRIBUTO_IDIOMA_PENDIENTE);
  }, [idioma]);

  const cambiar = useCallback((i: IdiomaInterfaz) => {
    setIdioma(i);
    localStorage.setItem(CLAVE, i);
  }, []);

  const t = useCallback((clave: ClaveTexto, vars?: Record<string, string | number>) => traducir(idioma, clave, vars), [idioma]);

  return <Contexto.Provider value={{ idioma, cambiar, t }}>{children}</Contexto.Provider>;
}

export function useIdioma(): ValorIdioma {
  const v = useContext(Contexto);
  if (!v) throw new Error("useIdioma fuera de ProveedorIdioma");
  return v;
}

/** `compacto` (F1, tarjeta de la barra lateral): sin la palabra «Idioma» a la vista (sigue para lectores de pantalla). */
export function SelectorIdioma({ compacto = false }: { compacto?: boolean }) {
  const { idioma, cambiar, t } = useIdioma();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className={compacto ? "sr-only" : "sub"}>{t("app.idioma")}</span>
      <select
        value={idioma}
        onChange={(e) => cambiar(e.target.value as IdiomaInterfaz)}
        className={compacto ? "!w-auto !rounded-lg !px-2 !py-0.5 text-xs" : "w-auto py-1.5"}
        aria-label={t("app.idioma")}
      >
        <option value="es">Español</option>
        <option value="en">English</option>
      </select>
    </label>
  );
}
