// B5 · Una pasada de métricas con la app cerrada. La lanza mac/medir.sh (LaunchAgent com.maestriaclips.medir).
// Carga el TypeScript de la app con jiti (ya en node_modules) y llama a medirUnaVez() de src/lib/medir-cerrada.ts.
// Nunca abre la base con obtenerBase(): no migra ni arranca la cola. Sale con 0 también cuando no toca medir.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// carpetaDatosPorDefecto y buscarMigraciones parten del directorio actual, como con la app abierta (next start corre en app/).
process.chdir(app);
const jiti = createJiti(import.meta.url, { alias: { "@": path.join(app, "src") } });

try {
  const { medirUnaVez } = await jiti.import("@/lib/medir-cerrada");
  const codigo = await medirUnaVez({
    // Import perezoso: con datos de prueba, sin base o sin migrar no se carga el lector.
    leer: async (o) => (await jiti.import("@/lib/lector-horario")).leerUnaPasada(o),
  });
  process.exit(codigo);
} catch (e) {
  console.error(`${new Date().toISOString()} No se pudo hacer la pasada: ${e instanceof Error ? e.stack : e}`);
  process.exit(1);
}
