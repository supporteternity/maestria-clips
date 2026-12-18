// Colores exactos del logo (diseño 2026-12-18): solo colores que existen en el logo, sin fondo, sin bordes suavizados
// y sin inventar (lo que el logo no da va en null).
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { coloresDeLogo } from "@/lib/colores-logo";

function logo(filtro: string): string {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "logo-")), "logo.png");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", filtro, "-frames:v", "1", f]);
  return f;
}

/** Círculo de color (r,g,b) con un anillo de mezcla a medias con el blanco del fondo, como un borde suavizado. */
const circulo = (r: number, g: number, b: number) => {
  const d = "hypot(X-100,Y-100)";
  const canal = (v: number) => `if(lt(${d},60),${v},if(lt(${d},61),${Math.round((v + 255) / 2)},255))`;
  return `color=c=white:s=200x200,format=rgb24,geq=r='${canal(r)}':g='${canal(g)}':b='${canal(b)}'`;
};

describe("coloresDeLogo", () => {
  it("un logo rojo y negro: los hex exactos, sin aclarar ni inventar", async () => {
    const c = await coloresDeLogo(logo("color=c=0xE0201A:s=120x80,format=rgba,drawbox=x=0:y=0:w=120:h=30:color=0x101010:t=fill"));
    expect(c.sugerido.accent).toBe("#E0201A");
    expect(c.sugerido.ink).toBe("#101010");
    expect(c.sugerido.bad).toBe("#E0201A"); // el único rojo del logo se repite
    expect(c.sugerido.good).toBeNull(); // el logo no tiene verde: no se inventa
    expect(c.paleta.map((p) => p.hex)).toEqual(["#E0201A", "#101010"]);
    expect(c.paleta[0].peso).toBeGreaterThan(c.paleta[1].peso);
  });

  it("un azul marino oscuro se queda tal cual (el aviso de contraste lo da la interfaz)", async () => {
    const c = await coloresDeLogo(logo("color=c=0x0A1E6E:s=100x100,format=rgba"));
    expect(c.sugerido.accent).toBe("#0A1E6E");
  });

  it("quita el fondo blanco que rodea al logo y los bordes suavizados", async () => {
    const c = await coloresDeLogo(logo(circulo(0x16, 0xa3, 0x4a)));
    expect(c.paleta.map((p) => p.hex)).toEqual(["#16A34A"]);
    expect(c.sugerido.accent).toBe("#16A34A");
    expect(c.sugerido.good).toBe("#16A34A");
    expect(c.sugerido.ink).toBeNull();
  });

  it("ignora la transparencia", async () => {
    const c = await coloresDeLogo(logo("color=c=black:s=100x100,format=rgba,geq=r='if(between(X,30,69)*between(Y,30,69),31,200)':g='if(between(X,30,69)*between(Y,30,69),122,10)':b='if(between(X,30,69)*between(Y,30,69),245,10)':a='if(between(X,30,69)*between(Y,30,69),255,if(between(X,28,71)*between(Y,28,71),120,0))'"));
    expect(c.paleta.map((p) => p.hex)).toEqual(["#1F7AF5"]);
  });

  it("una insignia redonda roja recortada al ras, con esquinas transparentes y texto blanco: el rojo no es fondo", async () => {
    const dentro = "lt(hypot(X-100,Y-100),100)", texto = "between(X,60,139)*between(Y,85,114)";
    const c = await coloresDeLogo(logo(`color=c=black:s=200x200,format=rgba,geq=r='if(${texto},255,224)':g='if(${texto},255,32)':b='if(${texto},255,26)':a='if(${dentro},255,0)'`));
    expect(c.paleta[0].hex).toBe("#E0201A");
    expect(c.sugerido.accent).toBe("#E0201A");
  });

  it("un cuadrado azul a sangre con texto blanco: el azul es el logo, no el fondo", async () => {
    const c = await coloresDeLogo(logo("color=c=0x1F7AF5:s=200x200,format=rgba,drawbox=x=50:y=80:w=100:h=40:color=white:t=fill"));
    expect(c.paleta.map((p) => p.hex)).toEqual(["#1F7AF5", "#FFFFFF"]);
    expect(c.sugerido.accent).toBe("#1F7AF5");
  });

  it("un logotipo marino que toca los bordes con un detalle rojo: el marino se queda", async () => {
    const c = await coloresDeLogo(logo("color=c=0x14213D:s=200x200,format=rgba,drawbox=x=60:y=60:w=80:h=100:color=0xE0201A:t=fill"));
    expect(c.paleta.map((p) => p.hex)).toEqual(["#14213D", "#E0201A"]);
    expect(c.sugerido.ink).toBe("#14213D");
    expect(c.sugerido.accent).toBe("#E0201A");
  });

  it("un gris que es un cuarto del logo, entre el negro y el blanco, se queda (solo son mezcla los de menos del 8 %)", async () => {
    const c = await coloresDeLogo(logo("color=c=black:s=200x200,format=rgba,geq=r='if(lt(Y,80),0,if(lt(Y,150),255,128))':g='if(lt(Y,80),0,if(lt(Y,150),255,128))':b='if(lt(Y,80),0,if(lt(Y,150),255,128))':a='255*between(X,10,189)'"));
    expect(c.paleta.map((p) => p.hex)).toEqual(["#000000", "#FFFFFF", "#808080"]);
  });

  it("negro y gris a partes iguales sobre blanco: el gris no es un borde suavizado", async () => {
    const c = await coloresDeLogo(logo("color=c=white:s=200x200,format=rgba,drawbox=x=40:y=40:w=60:h=120:color=black:t=fill,drawbox=x=100:y=40:w=60:h=120:color=0x808080:t=fill"));
    expect(c.paleta.map((p) => p.hex)).toEqual(["#000000", "#808080"]);
  });

  it("un logo negro ya limpio (blanco opaco dentro de las letras): el principal es el negro, no el blanco del hueco", async () => {
    const d = "hypot(X-100,Y-100)";
    const c = await coloresDeLogo(logo(`color=c=black:s=200x200,format=rgba,geq=r='255*lt(${d},40)':g='255*lt(${d},40)':b='255*lt(${d},40)':a='255*lt(${d},80)'`));
    expect(c.sugerido.accent).toBe("#000000");
    expect(c.sugerido.ink).toBe("#000000");
  });

  it("el rojo es el rojo de la marca, no un resto del 2 %", async () => {
    const c = await coloresDeLogo(logo("color=c=0xE5342C:s=200x200,format=rgba,drawbox=x=0:y=110:w=200:h=90:color=0x004ECB:t=fill,drawbox=x=0:y=106:w=200:h=4:color=0xB34C4F:t=fill"));
    expect(c.paleta.map((p) => p.hex)).toContain("#B34C4F");
    expect(c.sugerido.accent).toBe("#E5342C");
    expect(c.sugerido.bad).toBe("#E5342C");
  });

  it("los pesos de la paleta suman 1 (sin contar lo descartado)", async () => {
    const c = await coloresDeLogo(logo("color=c=white:s=200x200,format=rgba,drawbox=x=40:y=40:w=120:h=60:color=0xE0201A:t=fill,drawbox=x=40:y=100:w=120:h=60:color=0x101010:t=fill,drawbox=x=40:y=99:w=120:h=2:color=0x787878:t=fill"));
    expect(c.paleta.reduce((s, p) => s + p.peso, 0)).toBeCloseTo(1, 2);
  });

  it("un logo ilegible: nada sugerido y paleta vacía (no se inventan los de Maestria)", async () => {
    expect(await coloresDeLogo("/no/existe.png")).toEqual({ sugerido: { accent: null, good: null, bad: null, ink: null }, paleta: [] });
  });
});

describe("coloresDeLogo con el logo de Maestria", () => {
  it("marino para el texto y el azul del logo de principal, los dos píxeles reales", async () => {
    const c = await coloresDeLogo(path.join(process.cwd(), "public", "maestria-logo.png"));
    expect(c.paleta.map((p) => p.hex)).toEqual(["#001F56", "#004BCE"]);
    expect(c.sugerido).toEqual({ accent: "#004BCE", ink: "#001F56", good: null, bad: null });
  });
});

/** Los colores (rrggbb) de los píxeles opacos del logo decodificado entero, a su tamaño, sin escalar. */
function pixelesReales(ruta: string): Set<string> {
  const pam = execFileSync("ffmpeg", ["-v", "error", "-i", ruta, "-frames:v", "1", "-pix_fmt", "rgba", "-c:v", "pam", "-f", "image2pipe", "-"], { maxBuffer: 1 << 26 });
  const fin = pam.indexOf("ENDHDR\n") + 7;
  const cab = pam.subarray(0, fin).toString("latin1");
  const w = Number(/WIDTH (\d+)/.exec(cab)![1]), h = Number(/HEIGHT (\d+)/.exec(cab)![1]);
  const s = new Set<string>();
  for (let p = 0; p < w * h; p++) {
    const i = fin + p * 4;
    if (pam[i + 3] >= 250) s.add("#" + [0, 1, 2].map((c) => pam[i + c].toString(16).padStart(2, "0")).join("").toUpperCase());
  }
  return s;
}

/** Letras de mentira con bordes suavizados (cobertura gradual), a un tamaño (600) en el que reducir con swscale saca colores que no están. */
const texto = (r: number, g: number, b: number, fondo = 255) => {
  const cob = "clip(max(max(12-abs(hypot(X-150,Y-200)-90)*3,12-abs(X-330)*1.5),12-abs(Y-400-0.2*X)*2)/4,0,1)";
  const canal = (v: number) => `${fondo}+(${v}-${fondo})*${cob}*between(Y,40,560)*between(X,30,570)`;
  return `color=c=white:s=600x600,format=rgb24,geq=r='${canal(r)}':g='${canal(g)}':b='${canal(b)}'`;
};

function logoComo(filtro: string, ext: string, extra: string[] = []): string {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "logo-")), `logo.${ext}`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", filtro, "-frames:v", "1", ...extra, f]);
  return f;
}

describe("coloresDeLogo nunca inventa: cada hex propuesto es un píxel exacto del logo", () => {
  const casos: [string, () => string][] = [
    ["texto rojo suavizado", () => logoComo(texto(0xe5, 0x32, 0x2d), "png")],
    ["texto negro suavizado", () => logoComo(texto(0, 0, 0), "png")],
    ["degradado", () => logoComo("color=c=white:s=600x400,format=rgb24,geq=r='if(between(Y,50,330),229-200*X/W,255)':g='if(between(Y,50,330),50+150*Y/H,255)':b='if(between(Y,50,330),45+180*X/W,255)'", "png")],
    ["JPG", () => logoComo(texto(0x00, 0x4c, 0xcf), "jpg", ["-q:v", "12"])],
    ["con transparencia", () => logoComo(`${texto(0x00, 0x1f, 0x56).replace("format=rgb24", "format=rgba")}:a='255*clip(260-hypot(X-300,Y-300),0,1)'`, "png")],
  ];
  for (const [nombre, hacer] of casos) {
    it(nombre, async () => {
      const ruta = hacer();
      const c = await coloresDeLogo(ruta);
      const reales = pixelesReales(ruta);
      const propuestos = [...c.paleta.map((p) => p.hex), ...Object.values(c.sugerido).filter((x): x is string => !!x)];
      expect(propuestos.length).toBeGreaterThan(0);
      expect(propuestos.filter((h) => !reales.has(h))).toEqual([]);
    });
  }
});
