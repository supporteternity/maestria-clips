// Next.js llama a register() una vez al arrancar el servidor. Aquí se enciende la lectura horaria de métricas (solo en Node,
// no en el runtime edge).
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Servidores de prueba con datos en una carpeta temporal: simulación forzada y sin lector (lib/datos-de-prueba.ts).
  const { decidirArranque } = await import("./lib/datos-de-prueba");
  const decision = decidirArranque(process.env);
  if (decision.forzarSimulacion) process.env.MCLIPS_SIMULAR = "1";
  if (decision.aviso) console.warn(decision.aviso);
  const { obtenerBase } = await import("./lib/base");
  if (decision.lector) {
    const { iniciarLectorHorario } = await import("./lib/lector-horario");
    iniciarLectorHorario({ db: obtenerBase });
    console.log("[mclips] Lector horario de métricas activo (al arrancar y cada 60 min).");
  }
  // v2: en modo central (MCLIPS_CENTRAL_URL y MCLIPS_CENTRAL_ANON), la bandeja hacia el central y los encargos.
  const { iniciarCentral } = await import("./lib/central/fondo");
  if (iniciarCentral({ db: obtenerBase })) console.log("[mclips] Modo central: bandeja hacia el central cada 60 s y encargos cada 30 s.");
}
