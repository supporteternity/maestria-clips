// Logo sin cuadrado blanco (18-dic, diseño 2026-12-18-logo-sin-placa-blanca): al subir el logo se quita el fondo claro liso (blanco,
// crema; al menos dos esquinas iguales) que toca los bordes (relleno por inundación desde el borde, no un colorkey: el blanco de dentro del logo se queda) y se recortan
// los márgenes vacíos. Sin dependencias: ffmpeg decodifica a PAM (RGBA con ancho y alto en la cabecera) y vuelve a codificar PNG.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Fondo «claro»: un color de esquina con los tres canales a partir de aquí (blanco, crema, gris muy claro). */
const CLARO = 200;
/** Diferencia máxima por canal con el color del fondo para contar como fondo (cubre el ruido de un JPEG). */
const TOLERANCIA = 24;
/** Diferencia con el fondo a partir de la cual un píxel del contorno es opaco del todo; por debajo, alfa proporcional. */
const OPACO = 128;
/** Alfa por debajo del cual un píxel cuenta como vacío al recortar. */
const VACIO = 16;

function leerPam(b: Buffer): { w: number; h: number; px: Buffer } | null {
  const fin = b.indexOf("ENDHDR\n");
  if (fin < 0) return null;
  const cab = b.subarray(0, fin).toString("latin1");
  const w = Number(/WIDTH (\d+)/.exec(cab)?.[1]);
  const h = Number(/HEIGHT (\d+)/.exec(cab)?.[1]);
  const px = b.subarray(fin + 7);
  if (!/DEPTH 4/.test(cab) || !w || !h || px.length < w * h * 4) return null;
  return { w, h, px };
}

/**
 * Devuelve el logo limpio en PNG, o null si no hay nada que limpiar o la imagen no se puede leer (entonces se guarda el original
 * tal cual). Lanza si ffmpeg no está o agota el tiempo: es pasajero y quien llama decide (la subida guarda el original; la
 * limpieza de un logo antiguo no lo marca y reintenta).
 * Síncrona: el render la llama desde código síncrono (rutaLogoDeLaMarca). shortcut: bloquea el proceso lo que tarda ffmpeg
 * (cientos de ms con 2 MB; una vez por logo); si se nota, pasarla a un hilo de trabajo.
 */
export function limpiarLogo(bytes: Uint8Array): { bytes: Uint8Array; ext: "png" } | null {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-logo-"));
  try {
    const entrada = path.join(dir, "entrada");
    fs.writeFileSync(entrada, bytes);
    const salida = execFileSync(
      "ffmpeg",
      ["-v", "error", "-i", entrada, "-vf", "scale='min(iw,1024)':'min(ih,1024)':force_original_aspect_ratio=decrease", "-frames:v", "1", "-pix_fmt", "rgba", "-c:v", "pam", "-f", "image2pipe", "-"],
      { timeout: 30_000, maxBuffer: 1024 * 1024 * 4 + 4096, stdio: ["ignore", "pipe", "ignore"] },
    );
    const img = leerPam(salida);
    if (!img) return null;
    const { w, h } = img;
    const px = Buffer.from(img.px.subarray(0, w * h * 4));
    const dif = (i: number, f: number[]) => Math.max(Math.abs(px[i * 4] - f[0]), Math.abs(px[i * 4 + 1] - f[1]), Math.abs(px[i * 4 + 2] - f[2]));
    const claro = (i: number) => px[i * 4 + 3] >= 128 && px[i * 4] >= CLARO && px[i * 4 + 1] >= CLARO && px[i * 4 + 2] >= CLARO;

    const vecinos = (i: number) => {
      const x = i % w;
      return [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w].filter((j) => j >= 0 && j < w * h);
    };
    const borde: number[] = [];
    for (let x = 0; x < w; x++) borde.push(x, (h - 1) * w + x);
    for (let y = 1; y < h - 1; y++) borde.push(y * w, y * w + w - 1);
    /** Inundación (4 vecinos) desde `semillas` por los píxeles que cumplen `pasa`. */
    const inundar = (semillas: number[], pasa: (i: number) => boolean) => {
      const visto = new Uint8Array(w * h);
      const pila = semillas.filter(pasa);
      for (const i of pila) visto[i] = 1;
      while (pila.length) {
        for (const j of vecinos(pila.pop()!)) {
          if (!visto[j] && pasa(j)) {
            visto[j] = 1;
            pila.push(j);
          }
        }
      }
      return visto;
    };

    // Fondo claro liso: al menos dos esquinas claras y del mismo color (así vale aunque el logo toque arriba y abajo).
    const esquinas = [0, w - 1, (h - 1) * w, h * w - 1].filter(claro);
    const ref = esquinas.length ? [0, 1, 2].map((c) => px[esquinas[0] * 4 + c]) : [];
    const iguales = esquinas.filter((i) => dif(i, ref) <= TOLERANCIA);
    let fondo: number[] | null = null;
    let semillas = borde;
    let placa = false;
    let claros: number[] = [];
    if (iguales.length >= 2) {
      fondo = [0, 1, 2].map((c) => iguales.reduce((s, i) => s + px[i * 4 + c], 0) / iguales.length);
    } else {
      // Placa clara sobre fondo transparente (pegatina, icono): el contorno opaco que da al vacío de fuera es claro y liso.
      const fuera = inundar(borde, (i) => px[i * 4 + 3] < 128);
      const contorno: number[] = [];
      for (let i = 0; i < w * h; i++) if (!fuera[i] && px[i * 4 + 3] >= 128 && vecinos(i).some((j) => fuera[j])) contorno.push(i);
      claros = contorno.filter(claro);
      const media = [0, 1, 2].map((c) => claros.reduce((s, i) => s + px[i * 4 + c], 0) / Math.max(1, claros.length));
      if (claros.length && claros.filter((i) => dif(i, media) <= TOLERANCIA).length >= contorno.length * 0.9) {
        fondo = media;
        semillas = [claros[0]]; // una sola pieza: si el relleno no llega a todo el contorno claro, son letras sueltas, no una placa
        placa = true;
      }
    }
    let cambiado = false;
    const f = fondo;
    const visto = f ? inundar(semillas, (i) => px[i * 4 + 3] >= 128 && dif(i, f) <= TOLERANCIA) : null;
    // Una placa es una sola pieza que da todo el contorno y ocupa más que lo que deja. Si no (logo blanco para fondos oscuros,
    // letras sueltas, contorno fino de una pegatina de color), era parte del logo: no se quita nada.
    let quitados = 0, resto = 0;
    if (placa && visto) for (let i = 0; i < w * h; i++) if (visto[i]) quitados++; else if (px[i * 4 + 3] >= VACIO) resto++;
    const queda = visto !== null && (!placa || (claros.every((i) => visto[i]) && resto > 0 && quitados > resto));
    if (fondo && visto && queda) {
      for (let i = 0; i < w * h; i++) {
        if (visto[i]) px[i * 4 + 3] = 0;
        // El borde suavizado de la placa (alfa < 128, del color del fondo) también se va: sin fino contorno blanco.
        else if (placa && px[i * 4 + 3] < 128 && dif(i, fondo) <= TOLERANCIA) px[i * 4 + 3] = 0;
      }
      // Sin halo: el contorno suavizado (vecino del fondo quitado) es una mezcla logo+fondo; se le da alfa según lo que se aparta
      // del fondo y se le resta el fondo al color. shortcut: solo el primer anillo de píxeles; si un logo trae un suavizado más
      // ancho (imágenes muy ampliadas), recorrer más anillos.
      for (let i = 0; i < w * h; i++) {
        if (visto[i] || px[i * 4 + 3] < 128 || !vecinos(i).some((j) => visto[j])) continue;
        const a = Math.min(1, dif(i, fondo) / OPACO);
        if (a >= 1) continue;
        for (let c = 0; c < 3; c++) px[i * 4 + c] = Math.max(0, Math.min(255, Math.round(fondo[c] + (px[i * 4 + c] - fondo[c]) / Math.max(a, 1 / 255))));
        px[i * 4 + 3] = Math.round(a * 255);
      }
      cambiado = true;
    }

    // Recorte a la caja de lo visible.
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (px[(y * w + x) * 4 + 3] < VACIO) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) return null; // todo blanco o vacío: mejor el original
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    if (!cambiado && cw === w && ch === h) return null;

    const recorte = Buffer.alloc(cw * ch * 4);
    for (let y = 0; y < ch; y++) px.copy(recorte, y * cw * 4, ((y0 + y) * w + x0) * 4, ((y0 + y) * w + x1 + 1) * 4);
    const pam = path.join(dir, "limpio.pam");
    fs.writeFileSync(pam, Buffer.concat([Buffer.from(`P7\nWIDTH ${cw}\nHEIGHT ${ch}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n`, "latin1"), recorte]));
    const png = path.join(dir, "limpio.png");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", pam, "-frames:v", "1", "-c:v", "png", png], { timeout: 30_000, stdio: "ignore" });
    return { bytes: new Uint8Array(fs.readFileSync(png)), ext: "png" };
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === "ENOENT" || err.code === "ETIMEDOUT") throw e;
    return null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
