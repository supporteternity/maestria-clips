// GET /api/estilos/carpetas (F7, V2-FR-060): el menú de estilos en carpetas y subcarpetas. Solo los validados cuya
// carpeta pasa el validador; los que no, en `rotos` (no salen en el menú). En modo central añade «Clientes/<cliente>» y
// dice qué puede publicar el rol (puede(); la barrera de verdad es la RLS del central). Como GET /api/estilos, crea antes
// los estilos que vienen con la app que la marca nunca tuvo (regla 48 y fase 5 del plan v2).
import { ok, conSesion } from "@/lib/api";
import { hayCentral } from "@/lib/central/config";
import { puede } from "@/lib/permisos";
import { arbolDeEstilos } from "@/lib/estilos-carpetas";
import { estilosDelMenu, estilosRotos } from "@/lib/estilos-menu";
import { asegurarEstiloDeSerie } from "@/lib/estilos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("estilo.carpetas", async (_req, ctx) => {
  asegurarEstiloDeSerie(ctx.db, ctx);
  const central = hayCentral();
  const cliente = central ? ((ctx.db.prepare("SELECT nombre FROM marca WHERE id = ?").get(ctx.marca_id) as { nombre: string } | undefined)?.nombre ?? null) : null;
  return ok({
    central,
    carpetas: arbolDeEstilos(estilosDelMenu(ctx.db, ctx.marca_id), { cliente }),
    rotos: estilosRotos(ctx.db, ctx.marca_id),
    puede: {
      publicar_cliente: central && puede(ctx.rol_central, "crear_estilos"),
      publicar_global: central && puede(ctx.rol_central, "crear_estilos_globales"),
    },
  });
});
