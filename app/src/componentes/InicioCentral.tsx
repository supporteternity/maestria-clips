// C2 · Inicio en modo central (componente de servidor): el clipper ve «Hoy» (HoyClipper); los demás roles, InicioEquipo.
// El rol, como en GET /api/sesion: el de la sesión local en el cliente elegido (clienteActivoDe). Sin sesión o sin
// cliente elegido, InicioEquipo, que ya manda a la entrada o avisa.
import { cookies } from "next/headers";
import { obtenerBase } from "@/lib/base";
import { NOMBRE_COOKIE } from "@/lib/sesion";
import { clienteActivoDe } from "@/lib/central/clientes";
import { HoyClipper } from "./HoyClipper";
import { InicioEquipo } from "./InicioEquipo";

export async function InicioCentral() {
  const token = (await cookies()).get(NOMBRE_COOKIE)?.value;
  const rol = token ? (clienteActivoDe(obtenerBase(), token)?.rol_activo ?? null) : null;
  return rol === "clipper" ? <HoyClipper /> : <InicioEquipo />;
}
