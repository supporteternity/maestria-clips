// Logo sin cuadrado blanco (18-dic): al subirlo se quita el fondo blanco liso que toca los bordes (inundación, no colorkey)
// y se recortan los márgenes. Diseño: docs/superpowers/specs/2026-12-18-logo-sin-placa-blanca-design.md
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { limpiarLogo } from "@/lib/logo-limpio";

/** Imagen de prueba hecha con ffmpeg (filtro lavfi) en el formato pedido. */
function imagen(filtro: string, ext = "png"): Uint8Array {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "logo-limpio-")), `logo.${ext}`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", filtro, "-frames:v", "1", f]);
  return new Uint8Array(fs.readFileSync(f));
}

/** Lee un PNG a RGBA crudo con su tamaño. */
function leer(png: Uint8Array): { w: number; h: number; px: Buffer } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "logo-leer-"));
  const f = path.join(dir, "x.png");
  fs.writeFileSync(f, png);
  const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).toString().trim().split(",").map(Number);
  const px = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-f", "rawvideo", "-pix_fmt", "rgba", "-"]);
  return { w, h, px };
}
const alfa = (i: { w: number; px: Buffer }, x: number, y: number) => i.px[(y * i.w + x) * 4 + 3];

describe("limpiarLogo", () => {
  it("fondo blanco: quita el blanco de fuera, conserva el de dentro y recorta los márgenes", async () => {
    // 200×100 blanco; un cuadro negro de 60×60 en (70,20) con un hueco blanco de 20×20 en el centro.
    const bytes = imagen("color=c=white:s=200x100,drawbox=x=70:y=20:w=60:h=60:color=black:t=fill,drawbox=x=90:y=40:w=20:h=20:color=white:t=fill", "jpg");
    const r = await limpiarLogo(bytes);
    expect(r).not.toBeNull();
    const i = leer(r!.bytes);
    expect(i.w).toBeGreaterThanOrEqual(58);
    expect(i.w).toBeLessThanOrEqual(62);
    expect(i.h).toBeGreaterThanOrEqual(58);
    expect(i.h).toBeLessThanOrEqual(62);
    expect(alfa(i, Math.floor(i.w / 2), Math.floor(i.h / 2))).toBe(255); // el blanco de dentro sigue
    expect(alfa(i, 5, Math.floor(i.h / 2))).toBe(255); // el negro
  });

  it("logo ajustado al alto (toca arriba y abajo) sobre blanco: quita las franjas blancas de los lados", async () => {
    const r = await limpiarLogo(imagen("color=c=white:s=300x100,drawbox=x=100:y=0:w=100:h=100:color=0x1A3C8F:t=fill", "jpg"));
    expect(r).not.toBeNull();
    const i = leer(r!.bytes);
    expect(i.w).toBeGreaterThanOrEqual(98);
    expect(i.w).toBeLessThanOrEqual(102);
    expect(i.h).toBe(100);
  });

  it("fondo casi blanco (crema #F4EFE6): también se quita", async () => {
    const r = await limpiarLogo(imagen("color=c=0xF4EFE6:s=200x100,drawbox=x=70:y=20:w=60:h=60:color=black:t=fill", "jpg"));
    expect(r).not.toBeNull();
    const i = leer(r!.bytes);
    expect(i.w).toBeLessThanOrEqual(62);
  });

  it("sin halo claro: el borde suavizado pasa a semitransparente, no queda un contorno blanco opaco", async () => {
    // Círculo rojo suavizado (dibujado a 400 px y reducido a 100) sobre blanco, en JPEG.
    const r = await limpiarLogo(
      imagen("color=c=white:s=400x400,format=rgb24,geq=r=255:g='if(lt(hypot(X-200\\,Y-200)\\,120)\\,0\\,255)':b='if(lt(hypot(X-200\\,Y-200)\\,120)\\,0\\,255)',scale=100:100:flags=area", "jpg"),
    );
    expect(r).not.toBeNull();
    const i = leer(r!.bytes);
    let halo = 0;
    for (let k = 0; k < i.w * i.h; k++) {
      const [R, G, B, A] = i.px.subarray(k * 4, k * 4 + 4);
      if (A >= 200 && Math.min(R, G, B) >= 180) halo++;
    }
    expect(halo).toBeLessThanOrEqual(2);
  });

  it("un PNG transparente con márgenes: solo los recorta", async () => {
    const bytes = imagen("color=c=black@0:s=120x120,format=rgba,drawbox=x=30:y=40:w=50:h=20:color=red:t=fill:replace=1");
    const r = await limpiarLogo(bytes);
    expect(r).not.toBeNull();
    const i = leer(r!.bytes);
    expect([i.w, i.h]).toEqual([50, 20]);
  });

  it("placa blanca sobre fondo transparente (pegatina, icono): se quita la placa, queda solo el logo", async () => {
    // 400×400 transparente; placa blanca de 360×360 en (20,20) y dentro un cuadro azul de 100×100 en (150,150).
    const r = await limpiarLogo(
      imagen("color=c=black@0:s=400x400,format=rgba,drawbox=x=20:y=20:w=360:h=360:color=white:t=fill:replace=1,drawbox=x=150:y=150:w=100:h=100:color=0x1A3C8F:t=fill:replace=1"),
    );
    expect(r).not.toBeNull();
    const i = leer(r!.bytes);
    expect(i.w).toBeLessThanOrEqual(102);
    expect(i.h).toBeLessThanOrEqual(102);
  });

  it("logo blanco sobre fondo transparente (para fondos oscuros): no se borra, solo se recorta", async () => {
    const r = await limpiarLogo(imagen("color=c=black@0:s=120x120,format=rgba,drawbox=x=30:y=40:w=50:h=20:color=white:t=fill:replace=1"));
    expect(r).not.toBeNull();
    const i = leer(r!.bytes);
    expect([i.w, i.h]).toEqual([50, 20]);
    expect(alfa(i, 25, 10)).toBe(255);
  });

  it("logo blanco en letras sueltas con un acento de color, sobre transparente: no se borran las letras, solo se recorta", async () => {
    // 400×200 transparente; 4 «letras» blancas de 60×100 y un acento azul de 30×30 a la derecha.
    const letras = [20, 100, 180, 260].map((x) => `drawbox=x=${x}:y=50:w=60:h=100:color=white:t=fill:replace=1`).join(",");
    const r = await limpiarLogo(imagen(`color=c=black@0:s=400x200,format=rgba,${letras},drawbox=x=340:y=85:w=30:h=30:color=0x1A3C8F:t=fill:replace=1`));
    expect(r).not.toBeNull();
    const i = leer(r!.bytes);
    expect([i.w, i.h]).toEqual([350, 100]);
    expect(alfa(i, 30, 50)).toBe(255); // la primera letra sigue
  });

  it("pegatina de color con un contorno blanco fino: el contorno se queda (no es una placa de fondo)", async () => {
    // 300×300 transparente; cuadro blanco de 240×240 con un cuadro rojo de 200×200 dentro (contorno de 20 px).
    const r = await limpiarLogo(
      imagen("color=c=black@0:s=300x300,format=rgba,drawbox=x=30:y=30:w=240:h=240:color=white:t=fill:replace=1,drawbox=x=50:y=50:w=200:h=200:color=red:t=fill:replace=1"),
    );
    expect(r).not.toBeNull();
    const i = leer(r!.bytes);
    expect([i.w, i.h]).toEqual([240, 240]);
    expect(alfa(i, 5, 120)).toBe(255);
  });

  it("logo con fondo de color propio o ya ajustado: no se toca (null)", async () => {
    expect(await limpiarLogo(imagen("color=c=0x1A3C8F:s=100x100,drawbox=x=20:y=20:w=60:h=60:color=white:t=fill"))).toBeNull();
  });

  it("todo blanco o bytes rotos: null (se guarda el original)", async () => {
    expect(await limpiarLogo(imagen("color=c=white:s=50x50"))).toBeNull();
    expect(await limpiarLogo(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]))).toBeNull();
  });
});
