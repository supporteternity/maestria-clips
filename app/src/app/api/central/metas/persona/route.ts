// Meta por persona (diseño 2026-12-19) · GET/POST /api/central/metas/persona: lee y fija la meta diaria propia de una
// persona, que pisa a la global. Quién puede (superadmin, admin/director del cliente, admin de clippers con sus clippers)
// lo decide el central. Modo central.
import { ok, leerJson } from "@/lib/api";
import { registrarActividad } from "@/lib/registro";
import { conSesionCentral } from "@/lib/central/ruta";
import { clienteActivoDe } from "@/lib/central/clientes";
import { fijarMetaPersona, leerMetaPersona } from "@/lib/central/pagos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesionCentral(async (req, s) =>
  ok(await leerMetaPersona(s.access, new URL(req.url).searchParams.get("persona_id"))),
);

export const POST = conSesionCentral(async (req, s) => {
  const b = await leerJson(req);
  await fijarMetaPersona(s.access, b.persona_id, b.meta_clips_dia, b.meta_trials_dia);
  const cliente = clienteActivoDe(s.db, s.tokenLocal)?.cliente_activo;
  if (cliente) {
    registrarActividad(s.db, { marca_id: cliente, persona_id: s.persona_id, quien: "persona", tipo: "metas.fijar_persona", donde: "POST /api/central/metas/persona", resultado: "ok" });
  }
  return ok({ ok: true });
});
