// POST /api/central/servidor/primera-cuenta {email, contrasena, nombre}: tras preparar un proyecto vacío, crea la
// primera cuenta (el central la deja superadmin y activa, V2-FR-094) y la app pasa a usar ese servidor.
// La contraseña va directa a Supabase Auth: nunca se guarda ni se apunta.
import { ok, leerJson, ErrorApiLocal } from "@/lib/api";
import { leerServidorGuardado } from "@/lib/central/config";
import { guardarServidor, registrarPrimeraCuenta } from "@/lib/central/servidor";
import { iniciarCentral } from "@/lib/central/fondo";
import { obtenerBase } from "@/lib/base";
import { conSuperadminServidor } from "../guardia";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const POST = conSuperadminServidor("central.servidor.primera_cuenta", async (req) => {
  const g = leerServidorGuardado();
  if (!g?.primera_cuenta_pendiente || !g.url || !g.anon) {
    throw new ErrorApiLocal("servidor_sin_preparar", "Primero prepara tu Supabase.", 409, { mensaje_en: "Prepare your Supabase first." });
  }
  const cuerpo = await leerJson(req);
  const email = typeof cuerpo.email === "string" ? cuerpo.email.trim().toLowerCase() : "";
  const contrasena = typeof cuerpo.contrasena === "string" ? cuerpo.contrasena : "";
  const nombre = typeof cuerpo.nombre === "string" && cuerpo.nombre.trim() ? cuerpo.nombre.trim() : email.split("@")[0];
  if (!EMAIL.test(email)) {
    throw new ErrorApiLocal("datos_invalidos", "Escribe un email válido.", 400, { mensaje_en: "Enter a valid email.", campo: "email" });
  }
  if (contrasena.length < 10) {
    throw new ErrorApiLocal("datos_invalidos", "La contraseña necesita al menos 10 caracteres.", 400, {
      mensaje_en: "The password needs at least 10 characters.",
      campo: "contrasena",
    });
  }
  const deVerdad = await registrarPrimeraCuenta({ url: g.url, anon: g.anon, email, contrasena, nombre });
  if (deVerdad) guardarServidor({ activo: true, primera_cuenta_pendiente: false });
  // Sin esperar al próximo reinicio: la bandeja y los encargos arrancan ya (no arranca dos veces).
  iniciarCentral({ db: obtenerBase });
  return ok({ activo: deVerdad, simulado: !deVerdad });
});
