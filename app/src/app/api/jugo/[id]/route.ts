// GET /api/jugo/:id: el paquete con sus partes, textos por red y guiones (tanda 3 §16).
import { ok, conSesion } from "@/lib/api";
import { leerJugo } from "@/lib/jugo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion<{ id: string }>("jugo.ver", async (_req, ctx, { id }) => ok({ jugo: leerJugo(ctx.db, ctx.marca_id, id) }));
