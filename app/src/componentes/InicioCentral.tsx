// C2 · Inicio en modo central (componente de servidor): el clipper ve «Hoy» (HoyClipper); los demás roles, InicioEquipo.
// El rol, como en GET /api/sesion: el de la sesión local en el cliente elegido (clienteActivoDe). Sin sesión, a la
// entrada; sin cliente elegido, InicioEquipo, que avisa.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { obtenerBase } from "@/lib/base";
import { NOMBRE_COOKIE, leerSesion } from "@/lib/sesion";
import { clienteActivoDe } from "@/lib/central/clientes";
import { HoyClipper } from "./HoyClipper";
import { InicioEquipo } from "./InicioEquipo";

export async function InicioCentral() {
  const token = (await cookies()).get(NOMBRE_COOKIE)?.value;
  // Sin sesión, a la entrada desde el servidor: así no se pide el panel para recibir un 401.
  if (!leerSesion(token)) redirect("/bienvenida");
  const rol = clienteActivoDe(obtenerBase(), token!)?.rol_activo ?? null;
  return rol === "clipper" ? <HoyClipper /> : <InicioEquipo />;
}
