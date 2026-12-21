// GET /api/estilos/:id/parecido (Fase 7, R8): la nota de parecido entre el reel copiado y tu vídeo con el estilo
// (analisis.json → parecido, lib/parecido.ts). { disponible, calculando, parecido }: disponible = el estilo viene de un
// enlace (tiene analisis.json); calculando = su prueba o su parecido están en cola o en curso. La misma protección que
// /video y /original: sesión, marca y estilo vivo (404 si no).
import fs from "node:fs";
import path from "node:path";
import { ok, fallo, conSesion } from "@/lib/api";
import { carpetaDeEstilo } from "@/lib/estilos";
import { calculandoParecido, leerParecido } from "@/lib/parecido";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion<{ id: string }>("estilo.parecido", async (_req, ctx, { id }) => {
  const carpeta = carpetaDeEstilo(ctx.db, ctx.marca_id, id);
  if (!carpeta) return fallo("no_encontrado", "No existe ese estilo.", 404, {}, { mensaje_en: "That style doesn't exist." });
  const disponible = fs.existsSync(path.join(carpeta, "analisis.json"));
  return ok({ disponible, calculando: disponible && calculandoParecido(ctx.db, ctx.marca_id, id), parecido: disponible ? leerParecido(carpeta) : null });
});
