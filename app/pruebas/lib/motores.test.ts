import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { cancelarMotor, ejecutarMotor, ErrorMotorApp } from "@/lib/motores";
import { nuevoId } from "@/lib/ulid";

let carpeta: string;
let clip: string;
let datos: string;

beforeAll(() => {
  carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-motor-"));
  clip = path.join(carpeta, "mi..clip raro.mp4"); // nombre con «..» y espacio: el ejecutor tiene que renombrarlo
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=180x320:rate=30", "-t", "10", "-c:v", "libx264", "-pix_fmt", "yuv420p", clip]);
});

beforeEach(() => {
  datos = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-datos-"));
  process.env.MCLIPS_DATOS = datos;
});

const base = () => ({ trabajo_id: nuevoId(), marca_id: nuevoId() });

describe("ejecutarMotor", () => {
  it("ejecuta un motor real (huella), da su resultado y deja la carpeta del trabajo en datos/trabajos/<id>", async () => {
    const ids = base();
    const eventos: { progreso: number; paso: string }[] = [];
    const r = await ejecutarMotor({ motor: "huella", ...ids, entradas: { video: clip }, alProgreso: (e) => eventos.push(e) });
    expect(r.estado).toBe("ok");
    expect((r.datos.huella_dhash as string[]).length).toBe(2);
    expect(eventos.length).toBeGreaterThan(1);
    expect(eventos.at(-1)!.progreso).toBe(1);
    const carpetaTrabajo = path.join(datos, "trabajos", ids.trabajo_id);
    expect(fs.existsSync(path.join(carpetaTrabajo, "entrada.json"))).toBe(true);
    expect(fs.existsSync(path.join(carpetaTrabajo, "resultado.json"))).toBe(true);
    expect(fs.readdirSync(path.join(carpetaTrabajo, "entrada"))).toEqual(["video.mp4"]);
    expect(fs.existsSync(clip)).toBe(true); // el original no se toca
  });

  it("limpiar devuelve rutas absolutas dentro de la carpeta del trabajo", async () => {
    const ids = base();
    const r = await ejecutarMotor({ motor: "limpiar", ...ids, entradas: { video: clip } });
    expect(r.archivos).toHaveLength(1);
    expect(path.isAbsolute(r.archivos[0].ruta_absoluta)).toBe(true);
    expect(r.archivos[0].ruta_absoluta.startsWith(path.join(datos, "trabajos", ids.trabajo_id))).toBe(true);
    expect(fs.existsSync(r.archivos[0].ruta_absoluta)).toBe(true);
  });

  it("un error del motor llega con su código y su mensaje en español", async () => {
    const corto = path.join(carpeta, "corto.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", clip, "-t", "2", "-c", "copy", corto]);
    const ids = base();
    const e = await ejecutarMotor({ motor: "huella", ...ids, entradas: { video: corto } }).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorMotorApp);
    expect(e.codigo).toBe("video_corto");
    expect(e.message).toMatch(/dura/);
  });

  it("rechaza motores que no existen o nombres con rutas", async () => {
    for (const motor of ["no_existe", "../app", "huella/../x", "", "3d", "Huella"]) {
      const e = await ejecutarMotor({ motor, ...base(), entradas: {} }).catch((x) => x);
      expect(e, motor).toBeInstanceOf(ErrorMotorApp);
      expect(e.codigo).toBe("motor_desconocido");
    }
  });

  it("un archivo de entrada que no existe da un error claro antes de lanzar nada", async () => {
    const e = await ejecutarMotor({ motor: "huella", ...base(), entradas: { video: path.join(carpeta, "nada.mp4") } }).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorMotorApp);
    expect(e.codigo).toBe("entrada_falta");
  });

  it("un motor que muere sin escribir resultado.json se registra como cierre inesperado", async () => {
    const falso = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-raiz-"));
    fs.mkdirSync(path.join(falso, "motores", "huella"), { recursive: true });
    fs.writeFileSync(path.join(falso, "motores", "huella", "ejecutar.py"), "import os\nos._exit(3)\n");
    process.env.MCLIPS_RAIZ = falso;
    try {
      const e = await ejecutarMotor({ motor: "huella", ...base(), entradas: { video: clip } }).catch((x) => x);
      expect(e).toBeInstanceOf(ErrorMotorApp);
      expect(e.codigo).toBe("cierre_inesperado");
    } finally {
      delete process.env.MCLIPS_RAIZ;
    }
  });
});

it("un motor con dígitos en el nombre (objeto3d) se encuentra", async () => {
  const { ejecutarMotor: ejecutar } = await import("@/lib/motores");
  const e = await ejecutar({ motor: "objeto3d", trabajo_id: "01JZ0000000000000000000009", marca_id: "01JZ0000000000000000000002", entradas: {}, opciones: { objeto: "nave" } }).catch((x) => x);
  expect(e.codigo).toBe("opciones_invalidas"); // llegó al motor (no «motor_desconocido»)
});

it("C4 carruseles: un error del motor trae también sus `datos` (estado_carrusel tras el fallo)", async () => {
  const falso = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-raiz-"));
  fs.mkdirSync(path.join(falso, "motores", "carrusel"), { recursive: true });
  fs.writeFileSync(
    path.join(falso, "motores", "carrusel", "ejecutar.py"),
    "import json, sys, os\nd = os.path.dirname(sys.argv[2])\njson.dump({'version_contrato': 1, 'estado': 'error', 'error': {'codigo': 'ficha_con_fallos', 'mensaje': 'La ficha tiene fallos.'}, 'datos': {'orden': 'comprobar', 'estado_carrusel': {'avisos_ficha': ['falta el titulo']}}}, open(os.path.join(d, 'resultado.json'), 'w'))\n",
  );
  process.env.MCLIPS_RAIZ = falso;
  try {
    const e = await ejecutarMotor({ motor: "carrusel", ...base(), entradas: {} }).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorMotorApp);
    expect(e.codigo).toBe("ficha_con_fallos");
    expect(e.datos).toEqual({ orden: "comprobar", estado_carrusel: { avisos_ficha: ["falta el titulo"] } });
  } finally {
    delete process.env.MCLIPS_RAIZ;
  }
});

/** Un motor de mentira en una raíz falsa: `codigo` es el ejecutar.py. */
async function conMotorFalso<T>(codigo: string, fn: () => Promise<T>): Promise<T> {
  const falso = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-raiz-"));
  fs.mkdirSync(path.join(falso, "motores", "huella"), { recursive: true });
  fs.writeFileSync(path.join(falso, "motores", "huella", "ejecutar.py"), codigo);
  process.env.MCLIPS_RAIZ = falso;
  try {
    return await fn();
  } finally {
    delete process.env.MCLIPS_RAIZ;
  }
}

it("M5-5: un motor que muere con el disco lleno (sin resultado.json) da sin_espacio, no cierre inesperado", async () => {
  const e = await conMotorFalso("import sys\nsys.stderr.write('OSError: [Errno 28] No space left on device')\nsys.exit(1)\n", () =>
    ejecutarMotor({ motor: "huella", ...base(), entradas: {} }).catch((x) => x),
  );
  expect(e).toBeInstanceOf(ErrorMotorApp);
  expect(e.codigo).toBe("sin_espacio");
  expect(e.message).toMatch(/espacio/);
});

it("M5-3: cancelarMotor para el motor de ese trabajo y el trabajo falla con «cancelado»", async () => {
  const ids = base();
  const e = await conMotorFalso("import time\ntime.sleep(60)\n", async () => {
    const corriendo = ejecutarMotor({ motor: "huella", ...ids, entradas: {} }).catch((x) => x);
    for (let i = 0; i < 50 && !cancelarMotor(ids.trabajo_id); i++) await new Promise((r) => setTimeout(r, 50));
    return corriendo;
  });
  expect(e).toBeInstanceOf(ErrorMotorApp);
  expect(e.codigo).toBe("cancelado");
  expect(cancelarMotor(ids.trabajo_id)).toBe(false); // ya no hay nada que parar
});
