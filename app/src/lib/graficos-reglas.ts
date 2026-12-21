// Diseño 2026-12-14 graficos-animados: reglas puras de los gráficos (sin Node): las usan la app, el validador del estilo
// copiado y pantallas del navegador. Mismos límites que motores/reelkit/kit/engine/graficos.py.
type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export const TIPOS_GRAFICO = ["nota", "dato", "lista", "golpe", "icono", "versus", "objeto3d"] as const;
/** Objetos 3D que hace Blender (motores/objeto3d/objetos.py). */
export const OBJETOS_3D = ["carpeta", "monedas", "trofeo", "cohete", "bombilla", "check", "cruz", "regalo", "corazon", "rayo", "reloj", "maletin", "estrella", "flecha", "candado", "megafono", "diana", "casa"] as const;
/** El vídeo del objeto 3D del gancho dentro del proyecto de reelkit (diseño 2026-12-14 gancho-3d). */
export const ARCHIVO_GANCHO_3D = "assets/3d/obj3d_99.webm";
export type TipoGrafico = (typeof TIPOS_GRAFICO)[number];

/** Campos de texto de cada tipo con su largo máximo (como CAMPOS en graficos.py). */
export const CAMPOS: Record<TipoGrafico, Record<string, number>> = {
  nota: { titulo: 40, texto: 90, resalta: 30 },
  dato: { sufijo: 4, etiqueta: 40 },
  lista: { titulo: 40 },
  golpe: { palabra: 16 },
  icono: { emoji: 8, texto: 24 },
  versus: { malo: 24, bueno: 24 },
  objeto3d: { texto: 24 },
};
export const OBLIGATORIOS: Partial<Record<TipoGrafico, string[]>> = { nota: ["texto"], golpe: ["palabra"], icono: ["emoji"], versus: ["malo", "bueno"], dato: ["etiqueta"] };
export const QUE_ES: Record<TipoGrafico, string> = {
  nota: "tarjeta oscura abajo con un título corto y la frase clave; `resalta` = las palabras de la frase que van en el color de la marca. Oculta el subtítulo mientras dura.",
  dato: "número grande que cuenta hasta `valor` (con `sufijo`, p. ej. %, K, €) y una `etiqueta`, arriba sobre la cabeza. Solo si la persona dice un número.",
  lista: "pantalla completa con un `titulo` y 2–4 `items` con check, sobre el vídeo oscurecido. Para cuando enumera.",
  golpe: "una palabra a pantalla completa en el color de la marca, con sacudida (1,2–2 s). Para la idea más fuerte.",
  icono: "un emoji que salta sobre la cabeza con un `texto` corto debajo (opcional).",
  versus: "dos tarjetas arriba: ✗ `malo` (tachado, rojo) y ✓ `bueno` (verde). Para cuando contrapone dos cosas.",
  objeto3d: `un objeto 3D (hecho en Blender, con el color de la marca) que salta sobre la cabeza, con un \`texto\` corto debajo (opcional). \`objeto\`: uno de ${OBJETOS_3D.join(", ")}.`,
};

/** Gramática de gráficos de un estilo: { cada_s 4–15, tipos 1–6 de TIPOS_GRAFICO }. Añade los errores a `e`. */
export function validarGraficosEstilo(v: unknown, e: string[]): void {
  if (!objeto(v)) {
    e.push("«graficos» tiene que ser { cada_s, tipos }.");
    return;
  }
  for (const k of Object.keys(v)) if (!["cada_s", "tipos", "destacar", "versus"].includes(k)) e.push(`«graficos.${k}» no existe (se admiten: cada_s, tipos, destacar, versus).`);
  // A4 (21-dic): el versus en pantalla partida (comparison-split); sin la clave, las dos tarjetas de siempre.
  if (v.versus !== undefined && v.versus !== "partida") e.push("«graficos.versus» solo puede ser \"partida\" (sin la clave, las dos tarjetas).");
  if (!numero(v.cada_s) || v.cada_s < 4 || v.cada_s > 15) e.push("«graficos.cada_s» tiene que ser un número de 4 a 15 (segundos entre gráficos).");
  const tipos = v.tipos;
  if (!(Array.isArray(tipos) && tipos.length >= 1 && tipos.length <= TIPOS_GRAFICO.length && tipos.every((t) => (TIPOS_GRAFICO as readonly unknown[]).includes(t)))) {
    e.push(`«graficos.tipos» tiene que ser una lista de: ${TIPOS_GRAFICO.join(", ")}.`);
  }
  // destacar (14-dic): un tipo de la lista que ocupa al menos la mitad de los gráficos (el dueño pidió más objetos 3D).
  if (v.destacar !== undefined && !(Array.isArray(tipos) && tipos.includes(v.destacar))) e.push("«graficos.destacar» tiene que ser uno de los tipos de «graficos.tipos».");
}

