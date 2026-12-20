// POST /api/central/servidor/preparar {confirmar: true}: «Preparar» / «Actualizar mi Supabase» (V2-FR-092/095).
// Aplica las migraciones que faltan, publica las funciones y guarda la URL y la `anon`. Sin confirmar, no hace nada.
import { ok, leerJson, ErrorApiLocal } from "@/lib/api";
import { leerServidorGuardado } from "@/lib/central/config";
import { carpetaPaquete, clienteGestionPara, guardarServidor, hayPersonas, leerPaquete, preparar } from "@/lib/central/servidor";
import { conSuperadminServidor } from "../guardia";
import { exigirToken } from "../token";
import { iniciarCentral } from "@/lib/central/fondo";
import { obtenerBase } from "@/lib/base";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSuperadminServidor("central.servidor.preparar", async (req) => {
  const { confirmar } = await leerJson(req);
  if (confirmar !== true) {
    throw new ErrorApiLocal("confirmacion_requerida", "Mira la vista previa y confirma antes de preparar tu Supabase.", 400, {
      mensaje_en: "Check the preview and confirm before preparing your Supabase.",
    });
  }
  const { token, ref } = exigirToken();
  const c = clienteGestionPara(token, ref);
  const r = await preparar(c, ref, leerPaquete(carpetaPaquete()));
  const antes = leerServidorGuardado();
  // Ya en uso (actualizar) o con personas dadas de alta: se usa tal cual. Si está vacío, falta la primera cuenta.
  const yaEnUso = !!antes?.activo || (await hayPersonas(c, ref));
  guardarServidor({ ref, url: r.url, anon: r.anon, activo: yaEnUso, primera_cuenta_pendiente: !yaEnUso });
  // Sin esperar al próximo reinicio: la bandeja y los encargos arrancan ya (no arranca dos veces).
  iniciarCentral({ db: obtenerBase });
  return ok({ migraciones: r.migraciones, funciones: r.funciones, url: r.url, lectura_horaria: r.lectura_horaria, activo: yaEnUso, primera_cuenta_pendiente: !yaEnUso });
});
