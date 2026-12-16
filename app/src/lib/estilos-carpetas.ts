// F7 (V2-FR-060): estilos en carpetas y subcarpetas. Las base salen siempre (Viral, Motion, Talking head) y, en modo
// central, «Clientes/<cliente>» con los estilos publicados para ese cliente. Una ruta va con «/» y como mucho 3 niveles.
export const CARPETAS_BASE = ["Viral", "Motion", "Talking head"] as const;
export const CARPETA_CLIENTES = "Clientes";
export const CARPETA_POR_DEFECTO = "Viral";
const NIVELES_MAXIMOS = 3;
const NOMBRE_MAXIMO = 40;

/** La ruta limpia de una carpeta («Viral/Ganchos»), o null si no vale. */
export function normalizarCarpeta(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const partes = valor.split("/").map((p) => p.trim());
  if (!partes.length || partes.length > NIVELES_MAXIMOS) return null;
  for (const p of partes) {
    if (!p || p === "." || p === ".." || p.length > NOMBRE_MAXIMO || /[\u0000-\u001f\u007f\\]/.test(p)) return null;
  }
  return partes.join("/");
}

/** Texto del 400 cuando una carpeta no vale (campo `carpeta`). */
export const CARPETA_NO_VALE = {
  mensaje: "La carpeta no vale: de 1 a 40 caracteres por nivel, hasta 3 niveles separados por «/».",
  mensaje_en: "The folder is not valid: 1 to 40 characters per level, up to 3 levels separated by \"/\".",
};

/** Carpeta de los estilos de un cliente. */
export function carpetaDeCliente(nombre: string): string {
  return `${CARPETA_CLIENTES}/${nombre.replace(/[/\\\u0000-\u001f\u007f]/g, " ").trim().slice(0, NOMBRE_MAXIMO) || "Cliente"}`;
}

export interface NodoCarpeta<E> {
  ruta: string;
  nombre: string;
  estilos: E[];
  subcarpetas: NodoCarpeta<E>[];
  /** Estilos en esta carpeta y en todas sus subcarpetas. */
  total: number;
}

/** Árbol de carpetas con sus estilos. Un estilo con una carpeta que no vale cae en la carpeta por defecto. */
export function arbolDeEstilos<E extends { carpeta_menu?: string | null }>(estilos: E[], opciones: { cliente?: string | null } = {}): NodoCarpeta<E>[] {
  const raiz: NodoCarpeta<E>[] = [];
  const nodo = (ruta: string): NodoCarpeta<E> => {
    const partes = ruta.split("/");
    let lista = raiz;
    let actual: NodoCarpeta<E> | undefined;
    partes.forEach((nombre, i) => {
      const r = partes.slice(0, i + 1).join("/");
      actual = lista.find((n) => n.ruta === r);
      if (!actual) {
        actual = { ruta: r, nombre, estilos: [], subcarpetas: [], total: 0 };
        lista.push(actual);
      }
      lista = actual.subcarpetas;
    });
    return actual!;
  };
  for (const c of CARPETAS_BASE) nodo(c);
  if (opciones.cliente) nodo(carpetaDeCliente(opciones.cliente));
  for (const e of estilos) nodo(normalizarCarpeta(e.carpeta_menu) ?? CARPETA_POR_DEFECTO).estilos.push(e);
  const contar = (n: NodoCarpeta<E>): number => (n.total = n.estilos.length + n.subcarpetas.reduce((s, x) => s + contar(x), 0));
  raiz.forEach(contar);
  // Base primero (en su orden), luego las demás por nombre y «Clientes» al final.
  const peso = (r: string) => {
    const i = (CARPETAS_BASE as readonly string[]).indexOf(r);
    return i >= 0 ? i : r === CARPETA_CLIENTES ? 1000 : 100;
  };
  return raiz.sort((a, b) => peso(a.ruta) - peso(b.ruta) || a.ruta.localeCompare(b.ruta, "es"));
}

/** Valor del desplegable de carpetas para «+ Nueva carpeta» (la maqueta v2 lo pone al final de la lista). */
export const NUEVA_CARPETA = "__nueva__";

/** Todas las rutas del árbol, cada padre antes que sus hijas: las opciones del desplegable de carpetas. */
export function rutasDeCarpetas(nodos: { ruta: string; subcarpetas: { ruta: string; subcarpetas: unknown[] }[] }[]): string[] {
  const rutas: string[] = [];
  const andar = (lista: { ruta: string; subcarpetas: unknown[] }[]) => {
    for (const n of lista) {
      rutas.push(n.ruta);
      andar(n.subcarpetas as { ruta: string; subcarpetas: unknown[] }[]);
    }
  };
  andar(nodos);
  return rutas;
}

/** La carpeta elegida en el desplegable: la de la lista o, con «+ Nueva carpeta», la escrita (limpia). null si no vale. */
export function carpetaElegida(seleccion: string, nueva: string): string | null {
  return normalizarCarpeta(seleccion === NUEVA_CARPETA ? nueva : seleccion);
}
