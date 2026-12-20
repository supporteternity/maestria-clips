import { Pantalla } from "@/componentes/Pantalla";
import { BrutosCliente } from "@/componentes/BVideos";

// Auditoría 18-dic: «Mis brutos» del usuario (cliente final): comparte el enlace de su bruto sin editar nada más.
export default function PaginaBrutos() {
  return (
    <Pantalla titulo="v2.nav.brutos">
      <BrutosCliente pantallaPropia />
    </Pantalla>
  );
}
