// GET /api/central/equipo: personas del cliente activo con su rol (F2, pantalla Equipo y roles). ?cliente=todos (solo
// superadmin y admin): todas las que deja ver el central. Cada persona, con sus clientes y su último acceso (C4). Ver el equipo: quien puede invitar (permisos.ts).
import { ok } from "@/lib/api";
import { puede } from "@/lib/permisos";
import { conSesionCentral } from "@/lib/central/ruta";
import { clienteActivoDe } from "@/lib/central/clientes";
import { listarEquipo, ampliarEquipo, exigirRol, exigirCliente } from "@/lib/central/equipo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesionCentral(async (req, s) => {
  const rol = exigirRol(clienteActivoDe(s.db, s.tokenLocal)?.rol_activo ?? null, (r) => puede(r, "invitar"));
  const todos = new URL(req.url).searchParams.get("cliente") === "todos";
  if (todos) exigirRol(rol, (r) => r === "superadmin" || r === "admin");
  const cliente = todos ? null : exigirCliente(s.cliente_activo);
  return ok({ cliente_id: cliente, rol, yo: s.persona_id, personas: await ampliarEquipo(s.access, await listarEquipo(s.access, cliente)) });
});
