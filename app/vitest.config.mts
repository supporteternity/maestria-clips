import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    // Nunca se llama a servicios reales durante las pruebas.
    env: { MCLIPS_SIMULAR: "1" },
    // Con el Mac cargado (otras sesiones, renders; carga media de 90–150) los 5 s y 10 s de serie no llegan: scrypt, migraciones
    // y ffmpeg tardan varias veces más y los archivos fallaban por tiempo aunque a solas pasan. Solo cuenta cuando algo se cuelga.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    projects: [
      // `include` va en cada proyecto: con `extends: true` las listas se suman a las de la raíz.
      { extends: true, test: { name: "app", include: ["pruebas/**/*.test.ts", "src/**/*.test.ts"], exclude: ["pruebas/central/**", "**/node_modules/**"] } },
      // Las pruebas contra el central local (MCLIPS_CENTRAL_URL) comparten su base y tocan las mismas filas de la semilla:
      // un archivo detrás de otro, cada uno en su proceso (B5). Sin las variables se saltan igual que antes.
      { extends: true, test: { name: "central", include: ["pruebas/central/**/*.test.ts"], fileParallelism: false, isolate: true } },
    ],
  },
});
