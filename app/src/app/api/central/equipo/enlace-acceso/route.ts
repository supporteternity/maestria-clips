// GET /api/central/equipo/enlace-acceso[?cliente_id=…]: el enlace para pedir acceso al cliente (por defecto, el activo)
// que comparte quien lo gestiona (DECISIONES 3.8). Lleva el servidor (URL y clave pública) y el código del cliente; vuelve
// a /bienvenida de esta app. La app solo deja pedirlo a quien puede invitar; el central lo vuelve a comprobar (42501 → 403).
import { ok } from "@/lib/api";
import { puede } from "@/lib/permisos";
import { conSesionCentral } from "@/lib/central/ruta";
import { clienteActivoDe } from "@/lib/central/clientes";
import { enlacePedirAcceso, exigirCliente, exigirRol, origenApp } from "@/lib/central/equipo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesionCentral(async (req, s) => {
  exigirRol(clienteActivoDe(s.db, s.tokenLocal)?.rol_activo ?? null, (r) => puede(r, "invitar"));
  const pedido = new URL(req.url).searchParams.get("cliente_id");
  const cliente = pedido ? pedido : exigirCliente(s.cliente_activo);
  return ok(await enlacePedirAcceso(s.access, cliente, origenApp(req)));
});
