// GET/POST /api/cuentas: cuentas propias que publican por Zernio. Modo local (v1): solo Instagram, en la SQLite.
// Modo central (v2, F3a): las 4 redes; se crean en el central primero y bajan con el mismo id (cuentas-central.ts).
import { ok, conSesion, leerJson } from "@/lib/api";
import { listarCuentas, crearCuenta, versionesListasPorCuenta } from "@/lib/cuentas";
import { hayCentral } from "@/lib/central/config";
import { clippersDe, crearCuentaCentral, exigirTokenCentral, modoUbicacion, sincronizarSiToca, tokenCentralDePeticion } from "@/lib/central/cuentas-central";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("cuenta.listar", async (req, ctx) => {
  const token = ctx.quien === "persona" ? await tokenCentralDePeticion(req) : null;
  if (!token) return ok({ cuentas: listarCuentas(ctx.db, ctx.marca_id), versiones_listas: versionesListasPorCuenta(ctx.db, ctx.marca_id) });
  // Baja las cuentas como mucho cada 5 min; sin red, enseña las que ya bajaron.
  await sincronizarSiToca(ctx.db, token, ctx.marca_id);
  let extra: { ubicacion_modo: string; clippers: { id: string; nombre: string }[] } | null;
  try {
    extra = { ubicacion_modo: await modoUbicacion(token), clippers: await clippersDe(token, ctx.marca_id) };
  } catch {
    extra = null;
  }
  return ok({ cuentas: listarCuentas(ctx.db, ctx.marca_id), central: { rol: ctx.rol_central, yo: ctx.persona_id, ubicacion_modo: extra?.ubicacion_modo ?? "por_cuenta", clippers: extra?.clippers ?? [] } });
});

export const POST = conSesion("cuenta.crear", async (req, ctx) => {
  const datos = await leerJson(req);
  if (!hayCentral()) return ok({ cuenta: crearCuenta(ctx.db, ctx, datos) }, 201);
  const token = await exigirTokenCentral(req);
  return ok({ cuenta: await crearCuentaCentral(ctx.db, token, ctx.marca_id, datos, { rol: ctx.rol_central }) }, 201);
});
