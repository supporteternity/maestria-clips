// Claves de servicios cifradas con AES-256-GCM. La clave maestra vive en el llavero del sistema (research.md).
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, win32 } from "node:path";

const SERVICIO_LLAVERO = "maestria-clips";
/** En simulación (MCLIPS_SIMULAR=1) la clave maestra va aparte: las pruebas y los ensayos nunca tocan el elemento real del dueño. */
const SERVICIO_LLAVERO_SIMULACION = "maestria-clips-simulacion";
const CUENTA_LLAVERO = "clave-maestra";

/** Servicio del llavero según el entorno: «maestria-clips-simulacion» con MCLIPS_SIMULAR=1; si no, «maestria-clips». */
export function servicioLlavero(entorno: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): string {
  return entorno.MCLIPS_SIMULAR === "1" ? SERVICIO_LLAVERO_SIMULACION : SERVICIO_LLAVERO;
}

/** Formato: v1:<iv base64>:<etiqueta base64>:<datos base64>. */
export function cifrar(texto: string, clave: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", clave, iv);
  const datos = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), datos.toString("base64")].join(":");
}

export function descifrar(cifrado: string, clave: Buffer): string {
  const [version, iv, etiqueta, datos] = cifrado.split(":");
  if (version !== "v1" || !iv || !etiqueta || datos === undefined) throw new Error("Formato de cifrado desconocido");
  const d = createDecipheriv("aes-256-gcm", clave, Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(etiqueta, "base64"));
  return Buffer.concat([d.update(Buffer.from(datos, "base64")), d.final()]).toString("utf8");
}

const CODIGO_YA_EXISTE = 45; // `security`: ya existe (otro proceso la creó antes)
const CODIGO_NO_ENCONTRADO = 44; // `security`: el elemento no existe en el llavero

/** `entrada` es lo que se escribe por la entrada estándar del programa (así un secreto nunca va en los argumentos). */
type Orden = (programa: string, args: string[], entrada?: string) => string;

const ordenReal: Orden = (programa, args, entrada) =>
  execFileSync(programa, args, { encoding: "utf8", input: entrada ?? "", stdio: ["pipe", "pipe", "ignore"] });

/**
 * Llavero de macOS mediante la orden `security`. Crea la clave maestra solo si el llavero dice que no existe:
 * cualquier otro fallo (bloqueado, acceso denegado) se propaga, para no sobrescribir una clave que ya cifra datos.
 * La clave nueva se guarda con `security -i` (órdenes por la entrada estándar): así no aparece en los argumentos del proceso
 * (`ps`). Comprobado con un llavero temporal: el código de salida refleja el fallo de la orden (44 no existe, 45 ya existe).
 */
export function claveDelLlaveroMac(ejecutar: Orden = ordenReal, servicio: string = servicioLlavero()): Buffer {
  try {
    const hex = ejecutar("security", ["find-generic-password", "-s", servicio, "-a", CUENTA_LLAVERO, "-w"]).trim();
    return Buffer.from(hex, "hex");
  } catch (e) {
    if ((e as { status?: number }).status !== CODIGO_NO_ENCONTRADO) {
      throw new Error("No se pudo leer el llavero del sistema. Desbloquéalo o concede acceso y vuelve a intentarlo.");
    }
    const nueva = randomBytes(32).toString("hex");
    try {
      ejecutar("security", ["-i"], `add-generic-password -s ${servicio} -a ${CUENTA_LLAVERO} -w ${nueva}\n`);
    } catch (e2) {
      // Otro proceso la creó justo antes (45 = ya existe): se usa la que ganó, nunca la nuestra.
      if ((e2 as { status?: number }).status !== CODIGO_YA_EXISTE) throw e2;
      return Buffer.from(ejecutar("security", ["find-generic-password", "-s", servicio, "-a", CUENTA_LLAVERO, "-w"]).trim(), "hex");
    }
    return Buffer.from(nueva, "hex");
  }
}

/** Carpeta del almacén de claves en Windows: %LOCALAPPDATA%\\MaestriaClips\\claves (si falta la variable, <inicio>\\AppData\\Local). */
export function carpetaClavesWindows(
  entorno: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
  inicio: string = homedir(),
): string {
  const local = entorno.LOCALAPPDATA || win32.join(inicio, "AppData", "Local");
  return win32.join(local, "MaestriaClips", "claves");
}

const ERROR_ALMACEN_WINDOWS = "No se pudo usar el almacén de claves de Windows (DPAPI de este usuario)";

/** Script de PowerShell: lee base64 por la entrada estándar, aplica DPAPI (ámbito del usuario actual) y escribe base64. Sin secretos dentro. */
function scriptDpapi(operacion: "Protect" | "Unprotect"): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$entrada = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())",
    `$salida = [System.Security.Cryptography.ProtectedData]::${operacion}($entrada, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    "[Console]::Out.Write([Convert]::ToBase64String($salida))",
  ].join("; ");
}

/** Ejecuta DPAPI con Windows PowerShell 5.1 (viene con Windows 10/11). El script va en -EncodedCommand y los datos, por stdin. */
function dpapi(ejecutar: Orden, operacion: "Protect" | "Unprotect", datos: Buffer): Buffer {
  const codificado = Buffer.from(scriptDpapi(operacion), "utf16le").toString("base64");
  try {
    const salida = ejecutar(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", codificado],
      datos.toString("base64") + "\n",
    );
    return Buffer.from(salida.trim(), "base64");
  } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") {
      throw new Error(`${ERROR_ALMACEN_WINDOWS}: no se encontró PowerShell (powershell.exe).`);
    }
    const que = operacion === "Protect" ? "proteger la clave maestra nueva" : "abrir la clave maestra guardada";
    throw new Error(`${ERROR_ALMACEN_WINDOWS}: no se pudo ${que}. Entra con el mismo usuario de Windows que la creó y vuelve a intentarlo.`);
  }
}

function desprotegerArchivo(ejecutar: Orden, blob: string): Buffer {
  const clave = dpapi(ejecutar, "Unprotect", Buffer.from(blob.trim(), "base64"));
  if (clave.length !== 32) throw new Error(`${ERROR_ALMACEN_WINDOWS}: la clave guardada no tiene 32 bytes.`);
  return clave;
}

/**
 * Almacén de claves de Windows: la clave maestra se protege con DPAPI del usuario actual
 * (`ProtectedData::Protect`, `CurrentUser`) mediante Windows PowerShell y en disco solo queda el blob protegido, en
 * `<carpeta>\\<servicio>.clave` (por defecto %LOCALAPPDATA%\\MaestriaClips\\claves). Sin dependencias nativas: DPAPI viene
 * con Windows y solo lo puede abrir el mismo usuario en el mismo equipo. La clave nunca va en claro a disco ni en los
 * argumentos (viaja por stdin; el script va en -EncodedCommand y no lleva secretos). Se crea solo si el archivo no existe:
 * si existe y no se puede abrir, se propaga el error y no se sobrescribe (cifra datos). La creación es atómica
 * (archivo temporal + `link`, que falla si ya existe): en una carrera gana el primero y los demás usan su clave.
 * Sin probar en un PC real (decisión del dueño): solo pruebas con el `Orden` simulado.
 */
export function claveDelLlaveroWindows(
  ejecutar: Orden = ordenReal,
  servicio: string = servicioLlavero(),
  carpeta: string = carpetaClavesWindows(),
): Buffer {
  const archivo = join(carpeta, `${servicio}.clave`);
  const leer = (): string | null => {
    try {
      return readFileSync(archivo, "utf8");
    } catch (e) {
      if ((e as { code?: string }).code === "ENOENT") return null;
      throw new Error(`${ERROR_ALMACEN_WINDOWS}: no se pudo leer ${archivo}.`);
    }
  };

  const guardado = leer();
  if (guardado !== null) return desprotegerArchivo(ejecutar, guardado);

  const nueva = randomBytes(32);
  const blob = dpapi(ejecutar, "Protect", nueva).toString("base64");
  mkdirSync(carpeta, { recursive: true });
  const temporal = `${archivo}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  writeFileSync(temporal, blob + "\n", { mode: 0o600, flag: "wx" });
  try {
    linkSync(temporal, archivo);
  } catch (e) {
    // Otro proceso la guardó justo antes: se usa la que ganó, nunca la nuestra.
    if ((e as { code?: string }).code !== "EEXIST") throw new Error(`${ERROR_ALMACEN_WINDOWS}: no se pudo guardar ${archivo}.`);
    const ganadora = leer();
    if (ganadora === null) throw new Error(`${ERROR_ALMACEN_WINDOWS}: no se pudo guardar ${archivo}.`);
    return desprotegerArchivo(ejecutar, ganadora);
  } finally {
    unlinkSync(temporal);
  }
  return nueva;
}

let proveedor: () => Buffer = () => {
  if (process.platform === "darwin") return claveDelLlaveroMac();
  if (process.platform === "win32") return claveDelLlaveroWindows();
  throw new Error("El llavero de este sistema aún no está soportado (solo macOS y Windows)");
};
let cache: Buffer | null = null;

export function claveMaestra(): Buffer {
  if (!cache) {
    const clave = proveedor();
    if (clave.length !== 32) throw new Error("La clave maestra no tiene 32 bytes");
    cache = clave;
  }
  return cache;
}

/** Solo para pruebas: sustituye el llavero por una clave en memoria. */
export function fijarProveedorClave(nuevo: () => Buffer): void {
  proveedor = nuevo;
  cache = null;
}
