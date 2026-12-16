// E4 · /contrasena-nueva: aquí lleva el enlace del email de «Cambiar contraseña» (Ajustes → Mi perfil). Pública: quien abre
// el enlace puede no haber entrado. La app no tiene middleware de sesión: como /bienvenida, la página no pide nada con sesión.
import { ContrasenaNueva } from "@/componentes/ContrasenaNueva";

export default function PaginaContrasenaNueva() {
  return <ContrasenaNueva />;
}
