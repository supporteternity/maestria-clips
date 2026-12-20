// GET /api/cuentas/:id/seguidores: los seguidores de la cuenta según Zernio (lectura gratis), o null si no se saben.
// Publicar los usa para arrancar en «Post normal» cuando la cuenta no llega a 200 (Instagram rechaza el Trial Reel).
import { ok, conSesion } from "@/lib/api";
import { seguidoresDeCuenta } from "@/lib/publicaciones";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion<{ id: string }>("cuenta.listar", async (_req, ctx, { id }) => ok({ seguidores: await seguidoresDeCuenta(ctx.db, ctx.marca_id, id) }));
