// Cambiar de marca fácil (14-dic): propone los colores sacados del logo de la marca (no guarda nada: la persona los ve en
// el formulario y pulsa «Guardar colores»). Desde el 18-dic solo colores exactos del logo: { sugerido (null en lo que el
// logo no da), paleta }; sin logo propio, nada sugerido y sin_logo (diseño 2026-12-18-colores-exactos-del-logo).
import fs from "node:fs";
import path from "node:path";
import { ok, conSesion } from "@/lib/api";
import { leerMarca } from "@/lib/marca";
import { rutaEnDatos } from "@/lib/brutos";
import { coloresDeLogo } from "@/lib/colores-logo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("marca.branding_desde_logo", async (_req, ctx) => {
  const { logo_ruta } = leerMarca(ctx.db, ctx.marca_id);
  const archivo = rutaEnDatos(logo_ruta);
  const valido = archivo && path.isAbsolute(archivo) && fs.existsSync(archivo) && fs.statSync(archivo).isFile();
  // logo_ruta: de qué logo sale la paleta (cada subida tiene ruta nueva); GColoresMarca la compara al oír EVENTO_LOGO.
  return ok(valido ? { ...(await coloresDeLogo(archivo)), logo_ruta } : { sugerido: { accent: null, good: null, bad: null, ink: null }, paleta: [], sin_logo: true, logo_ruta: null });
});
