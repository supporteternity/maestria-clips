// «Sacar todo el jugo» (tanda 3 §16). POST /api/jugo { clip_id | bruto_id, partes? }: sin `confirmar`, la vista previa del
// gasto (0 llamadas) y un token; con { confirmar: true, token_confirmacion }, 202 { jugo_id, trabajo_id }. GET: la lista.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { emitirToken, consumirToken } from "@/lib/confirmacion";
import { crearJugo, exigirSinJugoEnMarcha, listarJugos, prepararJugo } from "@/lib/jugo";
import { colaDeLaApp } from "@/lib/trabajos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("jugo.listar", async (req, ctx) => ok({ jugos: listarJugos(ctx.db, ctx.marca_id, new URL(req.url).searchParams.get("clip_id")) }));

const sacar = (tipo: string) => conSesion(tipo, async (req, ctx) => {
  exigirEditar(ctx);
  const cuerpo = await leerJson(req);
  const p = await prepararJugo(ctx.db, ctx.marca_id, cuerpo);
  const clave = { clip_id: p.contenido.clip_id, bruto_id: p.contenido.bruto_id, partes: p.partes };
  if (cuerpo.confirmar !== true) {
    const { token, caduca_en } = emitirToken("jugo", ctx.marca_id, clave);
    const { contenido: _c, ...vista } = p;
    return ok({ ...vista, token_confirmacion: token, caduca_en });
  }
  if (typeof cuerpo.token_confirmacion !== "string") throw new ErrorApiLocal("falta_confirmacion", "Primero pide la vista previa y confirma con su token.", 400, { campo: "token_confirmacion", mensaje_en: "First ask for the preview and confirm with its token." });
  exigirSinJugoEnMarcha(ctx.db, ctx.marca_id, p.contenido); // antes de gastar el token: tras el 409 sigue valiendo (revisión: M2)
  const dado = consumirToken<typeof clave>("jugo", ctx.marca_id, cuerpo.token_confirmacion);
  if (JSON.stringify(dado) !== JSON.stringify(clave)) throw new ErrorApiLocal("confirmacion_distinta", "Lo que confirmas no es lo de la vista previa. Pide otra.", 409, { mensaje_en: "What you confirm is not what the preview showed. Ask for a new one." });
  const ids = { marca_id: ctx.marca_id, persona_id: ctx.persona_id };
  const r = crearJugo(ctx.db, ids, p, (entrada) => colaDeLaApp(ctx.db).encolar({ ...ids, tipo: "jugo", entrada }).id);
  return ok(r, 202);
});

// En Logs, la vista previa (que no gasta) no se apunta como si se hubiera sacado el jugo (revisión tanda 3, JF10).
const vistaPrevia = sacar("jugo.vista_previa");
const confirmar = sacar("jugo.sacar");
// El cuerpo se lee una sola vez (revisión: J4); el manejador lo vuelve a tener en una petición con el mismo texto.
export const POST = async (req: Request): Promise<Response> => {
  const texto = await req.text();
  let sacarYa = false;
  try {
    sacarYa = JSON.parse(texto)?.confirmar === true;
  } catch {
    /* JSON malo: la vista previa responde 400 */
  }
  return (sacarYa ? confirmar : vistaPrevia)(new Request(req, { body: texto }));
};
