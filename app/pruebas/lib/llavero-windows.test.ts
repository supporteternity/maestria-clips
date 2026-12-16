// F10 · Almacén de claves de Windows (DPAPI del usuario vía PowerShell). Todo con un `Orden` falso y una carpeta temporal:
// nunca se llama a PowerShell ni se toca el llavero real de este Mac. Sin probar en un PC real (decisión del dueño).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { carpetaClavesWindows, claveDelLlaveroWindows } from "../../src/lib/cifrado";

type Orden = (programa: string, args: string[], entrada?: string) => string;
type Llamada = { programa: string; args: string[]; entrada?: string; script: string };

const PREFIJO_FALSO = "dpapi-falso:";

/** Decodifica el script que va en `-EncodedCommand` (UTF-16LE en base64). */
function scriptDe(args: string[]): string {
  const i = args.indexOf("-EncodedCommand");
  return i >= 0 ? Buffer.from(args[i + 1], "base64").toString("utf16le") : "";
}

/** Transformación reversible de mentira (como DPAPI, los bytes protegidos no se parecen a los originales). */
const mezclar = (b: Buffer): Buffer => Buffer.from(b.map((x) => x ^ 0x5a));

/** PowerShell falso: «Protect» mezcla los bytes y les pone un prefijo; «Unprotect» lo deshace. */
function powershellFalso(opciones: { fallaProtect?: boolean; fallaUnprotect?: boolean } = {}): { llamadas: Llamada[]; ejecutar: Orden } {
  const llamadas: Llamada[] = [];
  const ejecutar: Orden = (programa, args, entrada) => {
    const script = scriptDe(args);
    llamadas.push({ programa, args, entrada, script });
    const bytes = Buffer.from((entrada ?? "").trim(), "base64");
    if (script.includes("::Unprotect(")) {
      if (opciones.fallaUnprotect) throw Object.assign(new Error("CryptographicException"), { status: 1 });
      const texto = bytes.toString("latin1");
      if (!texto.startsWith(PREFIJO_FALSO)) throw Object.assign(new Error("datos no válidos"), { status: 1 });
      return mezclar(Buffer.from(texto.slice(PREFIJO_FALSO.length), "latin1")).toString("base64") + "\r\n";
    }
    if (script.includes("::Protect(")) {
      if (opciones.fallaProtect) throw Object.assign(new Error("falló"), { status: 1 });
      return Buffer.concat([Buffer.from(PREFIJO_FALSO, "latin1"), mezclar(bytes)]).toString("base64") + "\r\n";
    }
    throw new Error(`orden inesperada: ${programa} ${args.join(" ")}`);
  };
  return { llamadas, ejecutar };
}

let carpeta: string;
beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), "mclips-llavero-win-"));
});
afterEach(() => {
  rmSync(carpeta, { recursive: true, force: true });
});

describe("almacén de claves de Windows (DPAPI)", () => {
  it("la primera vez crea la clave, la protege con DPAPI por stdin y guarda solo el blob protegido", () => {
    const { llamadas, ejecutar } = powershellFalso();
    const clave = claveDelLlaveroWindows(ejecutar, "maestria-clips", carpeta);
    expect(clave.length).toBe(32);

    expect(llamadas).toHaveLength(1);
    const [protect] = llamadas;
    expect(protect.programa).toBe("powershell.exe");
    expect(protect.args.slice(0, 4)).toEqual(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"]);
    expect(protect.args[4]).toBe("-EncodedCommand");
    expect(protect.args).toHaveLength(6);
    expect(protect.script).toContain("Add-Type -AssemblyName System.Security");
    expect(protect.script).toContain("[System.Security.Cryptography.ProtectedData]::Protect(");
    expect(protect.script).toContain("[System.Security.Cryptography.DataProtectionScope]::CurrentUser");
    expect(protect.script).toContain("[Console]::In.ReadToEnd()");
    // El secreto va por la entrada estándar, nunca en los argumentos ni en el script.
    expect(protect.entrada?.trim()).toBe(clave.toString("base64"));
    const argumentos = protect.args.join(" ") + protect.script;
    expect(argumentos).not.toContain(clave.toString("base64"));
    expect(argumentos).not.toContain(clave.toString("hex"));

    const archivo = join(carpeta, "maestria-clips.clave");
    expect(existsSync(archivo)).toBe(true);
    const enDisco = readFileSync(archivo);
    expect(enDisco.includes(clave)).toBe(false);
    expect(enDisco.toString("utf8")).not.toContain(clave.toString("hex"));
    expect(enDisco.toString("utf8")).not.toContain(clave.toString("base64"));
    // No quedan archivos temporales.
    expect(readdirSync(carpeta)).toEqual(["maestria-clips.clave"]);
  });

  it("si ya existe, la desprotege y devuelve la misma clave sin crear otra", () => {
    const primera = powershellFalso();
    const clave = claveDelLlaveroWindows(primera.ejecutar, "maestria-clips", carpeta);
    const antes = readFileSync(join(carpeta, "maestria-clips.clave"), "utf8");

    const segunda = powershellFalso();
    const otraVez = claveDelLlaveroWindows(segunda.ejecutar, "maestria-clips", carpeta);
    expect(otraVez.equals(clave)).toBe(true);
    expect(segunda.llamadas).toHaveLength(1);
    expect(segunda.llamadas[0].script).toContain("[System.Security.Cryptography.ProtectedData]::Unprotect(");
    expect(segunda.llamadas[0].script).not.toContain("::Protect(");
    expect(segunda.llamadas[0].entrada?.trim()).toBe(antes.trim());
    expect(readFileSync(join(carpeta, "maestria-clips.clave"), "utf8")).toBe(antes);
  });

  it("crea la carpeta de datos si no existe", () => {
    const anidada = join(carpeta, "MaestriaClips", "claves");
    const { ejecutar } = powershellFalso();
    expect(claveDelLlaveroWindows(ejecutar, "maestria-clips", anidada).length).toBe(32);
    expect(existsSync(join(anidada, "maestria-clips.clave"))).toBe(true);
  });

  it("NO sobrescribe la clave si DPAPI no puede desprotegerla (otro usuario, perfil roto): error claro", () => {
    const archivo = join(carpeta, "maestria-clips.clave");
    writeFileSync(archivo, "YmxvYi1kZS1vdHJvLXVzdWFyaW8=");
    const { llamadas, ejecutar } = powershellFalso({ fallaUnprotect: true });
    expect(() => claveDelLlaveroWindows(ejecutar, "maestria-clips", carpeta)).toThrow(/almacén de claves de Windows/);
    expect(llamadas.every((l) => !l.script.includes("::Protect("))).toBe(true);
    expect(readFileSync(archivo, "utf8")).toBe("YmxvYi1kZS1vdHJvLXVzdWFyaW8=");
  });

  it("rechaza una clave desprotegida que no mide 32 bytes", () => {
    writeFileSync(join(carpeta, "maestria-clips.clave"), Buffer.from(PREFIJO_FALSO + "corta", "latin1").toString("base64"));
    const { ejecutar } = powershellFalso();
    expect(() => claveDelLlaveroWindows(ejecutar, "maestria-clips", carpeta)).toThrow(/32 bytes/);
  });

  it("si proteger falla, el error se propaga y no queda ningún archivo", () => {
    const { ejecutar } = powershellFalso({ fallaProtect: true });
    expect(() => claveDelLlaveroWindows(ejecutar, "maestria-clips", carpeta)).toThrow(/almacén de claves de Windows/);
    expect(readdirSync(carpeta)).toEqual([]);
  });

  it("si PowerShell no existe, lo dice en español", () => {
    const ejecutar: Orden = () => {
      throw Object.assign(new Error("spawnSync powershell.exe ENOENT"), { code: "ENOENT" });
    };
    expect(() => claveDelLlaveroWindows(ejecutar, "maestria-clips", carpeta)).toThrow(/PowerShell/);
  });

  it("carrera: si otro proceso guardó la clave mientras tanto, se usa la que ganó y nunca la nuestra", () => {
    const ganadora = powershellFalso();
    const claveGanadora = claveDelLlaveroWindows(ganadora.ejecutar, "maestria-clips", join(carpeta, "otra"));
    const blobGanador = readFileSync(join(carpeta, "otra", "maestria-clips.clave"), "utf8");

    const base = powershellFalso();
    const ejecutar: Orden = (programa, args, entrada) => {
      const salida = base.ejecutar(programa, args, entrada);
      // Justo después de proteger la nuestra, otro proceso deja la suya en el sitio.
      if (scriptDe(args).includes("::Protect(")) writeFileSync(join(carpeta, "maestria-clips.clave"), blobGanador);
      return salida;
    };
    const clave = claveDelLlaveroWindows(ejecutar, "maestria-clips", carpeta);
    expect(clave.equals(claveGanadora)).toBe(true);
    expect(readFileSync(join(carpeta, "maestria-clips.clave"), "utf8")).toBe(blobGanador);
    expect(readdirSync(carpeta).sort()).toEqual(["maestria-clips.clave", "otra"]);
  });

  it("en simulación usa su propio archivo y nunca el de «maestria-clips»", () => {
    const { ejecutar } = powershellFalso();
    claveDelLlaveroWindows(ejecutar, "maestria-clips-simulacion", carpeta);
    expect(readdirSync(carpeta)).toEqual(["maestria-clips-simulacion.clave"]);
  });

  it("por defecto toma el servicio de servicioLlavero() (MCLIPS_SIMULAR=1 → simulación)", () => {
    const original = process.env.MCLIPS_SIMULAR;
    process.env.MCLIPS_SIMULAR = "1";
    try {
      const { ejecutar } = powershellFalso();
      claveDelLlaveroWindows(ejecutar, undefined, carpeta);
      expect(readdirSync(carpeta)).toEqual(["maestria-clips-simulacion.clave"]);
    } finally {
      if (original === undefined) delete process.env.MCLIPS_SIMULAR;
      else process.env.MCLIPS_SIMULAR = original;
    }
  });

  it("un archivo de clave ilegible por otro motivo no se trata como «no existe»", () => {
    mkdirSync(join(carpeta, "maestria-clips.clave")); // un directorio en su lugar: leerlo falla con EISDIR
    const { llamadas, ejecutar } = powershellFalso();
    expect(() => claveDelLlaveroWindows(ejecutar, "maestria-clips", carpeta)).toThrow(/almacén de claves de Windows/);
    expect(llamadas).toHaveLength(0);
  });
});

describe("carpeta de claves de Windows", () => {
  it("va en %LOCALAPPDATA%\\MaestriaClips\\claves", () => {
    expect(carpetaClavesWindows({ LOCALAPPDATA: "C:\\Users\\ana\\AppData\\Local" }, "C:\\Users\\ana")).toBe("C:\\Users\\ana\\AppData\\Local\\MaestriaClips\\claves");
  });

  it("sin LOCALAPPDATA cae en <inicio>\\AppData\\Local", () => {
    expect(carpetaClavesWindows({}, "C:\\Users\\ana")).toBe("C:\\Users\\ana\\AppData\\Local\\MaestriaClips\\claves");
  });
});
