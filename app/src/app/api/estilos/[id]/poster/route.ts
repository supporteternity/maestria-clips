// GET /api/estilos/:id/poster (front fácil, «la foto del gancho siempre visible»): JPG de 360 px de su vídeo de prueba
// (prueba.mp4, el estilo puesto; si aún no la hay, muestra.mp4). Con ?gancho=1 (solo la galería, 22-dic: así cada estilo se
// distingue), antes la foto del gancho del reel original; sin él no, que es también el poster de «tu vídeo» (auditoría C4). Como /api/clips/:id/poster, se
// saca con ffmpeg la primera vez; el nombre lleva la fecha del vídeo, así una prueba nueva da foto nueva.
import fs from "node:fs";
import path from "node:path";
import { fallo, conSesion } from "@/lib/api";
import { archivoQueExiste } from "@/lib/servir-video";
import { carpetaDeEstilo, fotoGanchoOriginal } from "@/lib/estilos";
import { posterDe, responderPoster } from "@/lib/posteres";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion<{ id: string }>("estilo.video", async (req, ctx, { id }) => {
  const carpeta = carpetaDeEstilo(ctx.db, ctx.marca_id, id);
  const gancho = new URL(req.url).searchParams.get("gancho") === "1" ? fotoGanchoOriginal(carpeta) : null;
  if (gancho) return responderPoster(gancho);
  const video = carpeta ? (archivoQueExiste(path.join(carpeta, "prueba.mp4")) ?? archivoQueExiste(path.join(carpeta, "muestra.mp4"))) : null;
  const jpg = video ? await posterDe("estilo", `${id}${path.basename(video, ".mp4")}${Math.floor(fs.statSync(video).mtimeMs)}`, video) : null;
  if (!jpg) return fallo("archivo_falta", "Este estilo todavía no tiene vídeo de prueba.", 404, {}, { mensaje_en: "This style has no test video yet." });
  return responderPoster(jpg);
});
