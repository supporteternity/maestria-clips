// B5 · Medir aunque la app esté cerrada (LaunchAgent com.maestriaclips.medir, solo macOS).
// GET: si está puesto. POST: lo instala con la carpeta de datos actual. DELETE: lo quita. Las tres responden { disponible, activo, plist, log }.
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { carpetaDatos } from "@/lib/base";
import { simulando } from "@/lib/conexiones";
import { decidirArranque } from "@/lib/datos-de-prueba";
import { buscarRaiz, entornoMedicion, estadoMedicion, instalarMedicion, quitarMedicion } from "@/lib/medir-cerrada";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noDisponible = () =>
  new ErrorApiLocal("no_disponible", "Medir con la app cerrada solo está disponible en macOS.", 501, { mensaje_en: "Measuring with the app closed is only available on macOS." });

export const GET = conSesion("sistema.medir_cerrada", async () => ok(estadoMedicion()));

export const POST = conSesion("sistema.medir_cerrada", async () => {
  const e = entornoMedicion();
  if (e.plataforma !== "darwin") throw noDisponible();
  // Con datos de prueba o en simulación no se toca ~/Library: el LaunchAgent leería de verdad (no lleva MCLIPS_SIMULAR).
  if (simulando() || !decidirArranque(process.env).lector) {
    throw new ErrorApiLocal("no_en_pruebas", "Con datos de prueba o en simulación no se instala la medición con la app cerrada.", 409, {
      mensaje_en: "With test data or in simulation, measuring with the app closed is not installed.",
    });
  }
  const raiz = buscarRaiz(process.cwd());
  if (!raiz) throw noDisponible();
  try {
    return ok(instalarMedicion({ raiz, datos: carpetaDatos(), node: process.execPath, puerto: process.env.MCLIPS_PUERTO || undefined }, e));
  } catch (err) {
    throw new ErrorApiLocal("medir_cerrada_fallo", `No se pudo activar la medición con la app cerrada: ${(err as Error).message}`, 500, {
      mensaje_en: `Could not turn on measuring with the app closed: ${(err as Error).message}`,
    });
  }
});

export const DELETE = conSesion("sistema.medir_cerrada", async () => {
  const e = entornoMedicion();
  if (e.plataforma !== "darwin") throw noDisponible();
  return ok(quitarMedicion(e));
});
