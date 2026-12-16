// Pantalla Clientes (F2). GET: tarjetas de cada cliente (superadmin y admin). POST { nombre, email_usuario?,
// email_director? }: «Nuevo cliente», solo superadmin (la app lo comprueba y crear_cliente del central también).
import { ok, leerJson } from "@/lib/api";
import { registrarActividad } from "@/lib/registro";
import { conSesionCentral } from "@/lib/central/ruta";
import { clienteActivoDe } from "@/lib/central/clientes";
import { resumenClientes, crearCliente, exigirRol, origenApp } from "@/lib/central/equipo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesionCentral(async (_req, s) => {
  const rol = exigirRol(clienteActivoDe(s.db, s.tokenLocal)?.rol_activo ?? null, (r) => r === "superadmin" || r === "admin");
  return ok({ rol, clientes: await resumenClientes(s.access) });
});

export const POST = conSesionCentral(async (req, s) => {
  exigirRol(clienteActivoDe(s.db, s.tokenLocal)?.rol_activo ?? null, (r) => r === "superadmin");
  const cuerpo = await leerJson(req);
  const creado = await crearCliente(s.access, { nombre: cuerpo.nombre, email_usuario: cuerpo.email_usuario, email_director: cuerpo.email_director }, { app: origenApp(req) });
  if (s.cliente_activo) {
    registrarActividad(s.db, { marca_id: s.cliente_activo, persona_id: s.persona_id, quien: "persona", tipo: "clientes.crear", donde: "POST /api/central/clientes-admin", resultado: `ok: ${creado.id}` });
  }
  return ok(creado, 201);
});
