import { Inicio } from "@/componentes/Inicio";
import { InicioCentral } from "@/componentes/InicioCentral";
import { hayCentral } from "@/lib/central/config";

// Se decide en cada petición (MCLIPS_CENTRAL_URL puede cambiar sin recompilar).
export const dynamic = "force-dynamic";

// F6: con sesión, Inicio; sin sesión, Inicio manda a la entrada (/bienvenida).
// F5a (v2): en modo central, el Inicio por rol con los KPIs del central; en modo local, el de la v1 sin cambios.
// C2: en modo central, el clipper ve «Hoy» (HoyClipper) y los demás roles InicioEquipo; lo decide InicioCentral.
export default function PaginaInicio() {
  return hayCentral() ? <InicioCentral /> : <Inicio />;
}
