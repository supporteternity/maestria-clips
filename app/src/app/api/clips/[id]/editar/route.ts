// POST /api/clips/:id/editar { estilo_id, spec?, paginas?, palabra? } (contrato, reglas 14, 46 y 48): edita el clip con reelkit y un estilo validado.
import { ok, fallo, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { exigirEditar } from "@/lib/central/rol-edicion";
import { leerClip } from "@/lib/brutos";
import { editarConEstilo, enCursoDelClip } from "@/lib/editar-con-estilo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function respuestaEnCurso(trabajo_id: string): Response {
  // Como fallo(), más `trabajo_id`: la pantalla y el CLI pueden seguir la edición que ya va.
  return ok(
    {
      error: {
        codigo: "edicion_en_curso",
        mensaje: "Este clip ya se está editando. Espera a que acabe.",
        mensaje_en: "This clip is already being edited. Wait for it to finish.",
        trabajo_id,
      },
    },
    409,
  );
}

/** Mejoras 19-dic: como mucho tantas ediciones a la vez (una por estilo marcado). */
const MAX_ESTILOS = 10;

export const POST = conSesion<{ id: string }>("clip.editar", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const { estilo_id, spec: specPedido, paginas, palabra, estilos } = await leerJson(req);
  // Mejoras 19-dic: { estilos: [id…] } lanza una edición con cada estilo (en cola, una tras otra) y devuelve { ediciones }.
  if (estilos !== undefined) {
    if (!Array.isArray(estilos) || !estilos.length || estilos.length > MAX_ESTILOS || !estilos.every((e) => typeof e === "string" && e.trim()) || new Set(estilos).size !== estilos.length) {
      throw new ErrorApiLocal("datos_invalidos", `Marca de 1 a ${MAX_ESTILOS} estilos distintos.`, 400, { mensaje_en: `Tick 1 to ${MAX_ESTILOS} different styles.`, campo: "estilos" });
    }
    const clip = leerClip(ctx.db, ctx.marca_id, id);
    if (!clip) return fallo("no_encontrado", "No existe ese clip.", 404);
    const yaVa = enCursoDelClip(ctx.db, ctx.marca_id, clip.id);
    if (yaVa) return respuestaEnCurso(yaVa);
    const ediciones: { estilo_id: string; trabajo_id: string; edicion_id: string }[] = [];
    let aviso: string | null = null;
    for (const e of estilos as string[]) {
      try {
        const r = editarConEstilo({ db: ctx.db, marca_id: ctx.marca_id, persona_id: ctx.persona_id, clip, estilo_id: e.trim(), paginas, palabra, enLote: true });
        if ("trabajo_id" in r) ediciones.push({ estilo_id: e.trim(), trabajo_id: r.trabajo_id, edicion_id: r.edicion_id });
      } catch (err) {
        if (!ediciones.length) throw err; // la primera falla: nada encolado, el error tal cual
        aviso = (err as Error).message; // las que ya van siguen; las demás no se lanzan y se dice por qué
        break;
      }
    }
    return ok({ ediciones, ...(aviso ? { aviso } : {}) }, 202);
  }
  if (typeof estilo_id !== "string" || !estilo_id.trim()) throw new ErrorApiLocal("datos_invalidos", "Indica el estilo (estilo_id).", 400, { mensaje_en: "Choose the style (estilo_id).", campo: "estilo_id" });
  if (specPedido !== undefined && (!specPedido || typeof specPedido !== "object" || Array.isArray(specPedido))) throw new ErrorApiLocal("datos_invalidos", "El spec debe ser un objeto JSON.", 400, { mensaje_en: "The spec must be a JSON object.", campo: "spec" });
  const clip = leerClip(ctx.db, ctx.marca_id, id);
  if (!clip) return fallo("no_encontrado", "No existe ese clip.", 404);
  // H45: se mira antes (para no leer ni escribir nada en balde) y otra vez dentro de la transacción que encola.
  const yaVa = enCursoDelClip(ctx.db, ctx.marca_id, clip.id);
  if (yaVa) return respuestaEnCurso(yaVa);
  const resultado = editarConEstilo({ db: ctx.db, marca_id: ctx.marca_id, persona_id: ctx.persona_id, clip, estilo_id: estilo_id.trim(), spec: specPedido, paginas, palabra });
  if ("en_curso" in resultado) return respuestaEnCurso(resultado.en_curso);
  return ok({ trabajo_id: resultado.trabajo_id, edicion_id: resultado.edicion_id }, 202);
});
