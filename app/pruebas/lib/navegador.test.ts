// FR-043 (regla 46): el navegador sin ventana de las capturas. Chrome si está; si no, el Chromium de HyperFrames.
// Ejecutor falso: aquí no se abre ningún navegador ni ninguna página.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buscarNavegador, capturarPagina, textoDePagina, urlCapturable, CHROME_MAC } from "@/lib/navegador";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";

const HOME = "/Users/prueba";
const shell = (v: string) => `${HOME}/.cache/hyperframes/chrome/chrome-headless-shell/mac_arm-${v}/chrome-headless-shell-mac-arm64/chrome-headless-shell`;

describe("buscarNavegador", () => {
  it("prefiere MCLIPS_NAVEGADOR, después Google Chrome y después el Chromium más nuevo de HyperFrames", () => {
    const existentes = new Set([CHROME_MAC, shell("152.0.7977.30"), shell("158.0.8127.88"), shell("158.0.8127.36"), "/otro/chrome"]);
    const existe = (r: string) => existentes.has(r);
    const versiones = ["mac_arm-152.0.7977.30", "mac_arm-158.0.8127.88", "mac_arm-158.0.8127.36"];
    const listar = () => versiones;
    expect(buscarNavegador({ existe, listar, home: HOME, entorno: { MCLIPS_NAVEGADOR: "/otro/chrome" } })).toBe("/otro/chrome");
    expect(buscarNavegador({ existe, listar, home: HOME, entorno: {} })).toBe(CHROME_MAC);
    existentes.delete(CHROME_MAC);
    expect(buscarNavegador({ existe, listar, home: HOME, entorno: {} })).toBe(shell("158.0.8127.88"));
  });

  it("sin ninguno, null (y un MCLIPS_NAVEGADOR que no existe no vale)", () => {
    expect(buscarNavegador({ existe: () => false, listar: () => [], home: HOME, entorno: { MCLIPS_NAVEGADOR: "/no/esta" } })).toBeNull();
  });
});

describe("buscarNavegador en Windows (F10)", () => {
  const HOME_WIN = "C:\\Users\\ana";
  const entorno = { ProgramFiles: "C:\\Program Files", "ProgramFiles(x86)": "C:\\Program Files (x86)", LOCALAPPDATA: "C:\\Users\\ana\\AppData\\Local" };
  const shellWin = "C:\\Users\\ana\\.cache\\hyperframes\\chrome\\chrome-headless-shell\\win64-158.0.8127.88\\chrome-headless-shell-win64\\chrome-headless-shell.exe";
  it("Google Chrome de Archivos de programa, de x86 o de la persona; nunca la ruta de macOS", () => {
    const existe = (r: string) => r === "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" || r === CHROME_MAC;
    expect(buscarNavegador({ existe, listar: () => [], home: HOME_WIN, entorno, plataforma: "win32" })).toBe("C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe");
    const soloPersona = (r: string) => r === "C:\\Users\\ana\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe";
    expect(buscarNavegador({ existe: soloPersona, listar: () => [], home: HOME_WIN, entorno, plataforma: "win32" })).toBe("C:\\Users\\ana\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe");
  });
  it("sin Chrome, el chrome-headless-shell.exe de HyperFrames (win64)", () => {
    const existe = (r: string) => r === shellWin || r === CHROME_MAC;
    expect(buscarNavegador({ existe, listar: () => ["win64-152.0.7977.30", "win64-158.0.8127.88"], home: HOME_WIN, entorno, plataforma: "win32" })).toBe(shellWin);
  });
});

describe("urlCapturable", () => {
  it("solo http(s) con servidor; nada de file:, javascript:, opciones ni espacios", () => {
    expect(urlCapturable("https://www.apple.com/es/iphone/")).toBe("https://www.apple.com/es/iphone/");
    expect(urlCapturable(" http://ejemplo.com ")).toBe("http://ejemplo.com/");
    for (const mala of ["file:///etc/passwd", "javascript:alert(1)", "--remote-debugging-port=1", "ejemplo.com", "https://", "https://a b.com", 42, null]) expect(urlCapturable(mala), String(mala)).toBeNull();
  });

  // Seguridad A8 (SSRF local), con el sí del dueño el 12-dic: la URL la elige Claude al buscar las páginas oficiales.
  // Nunca este equipo (la propia app en el 4317), la red de casa ni una dirección IP suelta: una página oficial tiene dominio.
  it("rechaza este equipo, la red local y las direcciones IP sueltas", () => {
    for (const mala of [
      "http://127.0.0.1:4317/api/conexiones",
      "http://localhost:4317/",
      "http://LOCALHOST./",
      "http://app.localhost/",
      "http://impresora.local/",
      "http://router/",
      "http://192.168.1.1/",
      "http://10.0.0.5/",
      "http://172.16.0.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://0.0.0.0:4317/",
      "http://2130706433/",
      "http://0x7f000001/",
      "http://8.8.8.8/",
      "http://[::1]:4317/",
      "http://[::ffff:127.0.0.1]/",
      "http://[fe80::1]/",
    ]) expect(urlCapturable(mala), mala).toBeNull();
  });

  it("sigue aceptando dominios públicos, también con subdominios, puerto o guiones", () => {
    for (const buena of ["https://support.apple.com/es-es/111", "https://www.mi-tienda.es:8443/producto", "http://local-news.com/", "https://localhost.example.com/"])
      expect(urlCapturable(buena), buena).not.toBeNull();
  });
});

function ejecutorQueGraba(alEjecutar: (args: string[]) => { codigo: number; stdout?: string } = () => ({ codigo: 0 })) {
  const llamadas: { programa: string; args: string[]; maxBuffer?: number }[] = [];
  const ejecutor: Ejecutor = async (programa, args, opciones) => {
    llamadas.push({ programa, args, maxBuffer: opciones?.maxBuffer });
    const r = alEjecutar(args);
    return { codigo: r.codigo, salida: r.stdout ?? "", stdout: r.stdout ?? "" };
  };
  return { ejecutor, llamadas };
}

describe("capturarPagina", () => {
  it("hace la captura en JPG de 1920×1080 con el navegador sin ventana y la URL al final", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-nav-"));
    const destino = path.join(dir, "p1.jpg");
    const { ejecutor, llamadas } = ejecutorQueGraba((args) => {
      const s = args.find((a) => a.startsWith("--screenshot="));
      if (s) fs.writeFileSync(s.slice("--screenshot=".length), "jpg");
      return { codigo: 0 };
    });
    expect(await capturarPagina("https://ejemplo.com/precios", destino, { navegador: "/nav", ejecutor })).toBe(true);
    expect(fs.existsSync(destino)).toBe(true);
    const { programa, args } = llamadas[0];
    expect(programa).toBe("/nav");
    expect(args).toEqual(expect.arrayContaining(["--headless", "--window-size=1920,1080", "--hide-scrollbars", `--screenshot=${destino}`]));
    expect(args.some((a) => a.startsWith("--user-data-dir="))).toBe(true);
    expect(args[args.length - 1]).toBe("https://ejemplo.com/precios");
  });

  it("no abre una URL que no es http(s) y devuelve false si no queda la imagen", async () => {
    const { ejecutor, llamadas } = ejecutorQueGraba();
    expect(await capturarPagina("file:///etc/hosts", "/tmp/no.jpg", { navegador: "/nav", ejecutor })).toBe(false);
    expect(llamadas).toHaveLength(0);
    expect(await capturarPagina("https://ejemplo.com", path.join(os.tmpdir(), `nada-${Date.now()}.jpg`), { navegador: "/nav", ejecutor })).toBe(false);
  });
});

describe("textoDePagina", () => {
  it("saca el texto visible del DOM: sin scripts, estilos ni etiquetas, con entidades y recortado", async () => {
    const dom = `<html><head><style>h1{color:red}</style><script>var x = "oculto";</script></head><body><h1>Precio: 29&nbsp;&euro;/mes</h1>\n<p>Plan  &amp; soporte</p><noscript>tampoco</noscript></body></html>`;
    const { ejecutor, llamadas } = ejecutorQueGraba(() => ({ codigo: 0, stdout: dom }));
    expect(await textoDePagina("https://ejemplo.com", { navegador: "/nav", ejecutor })).toBe("Precio: 29 €/mes Plan & soporte");
    expect(llamadas[0].args).toEqual(expect.arrayContaining(["--headless", "--dump-dom"]));
    expect(llamadas[0].maxBuffer).toBeGreaterThanOrEqual(20 * 1024 * 1024); // el DOM de una web grande pasa de 1 MB
    const largo = ejecutorQueGraba(() => ({ codigo: 0, stdout: `<p>${"a ".repeat(20_000)}</p>` }));
    expect((await textoDePagina("https://ejemplo.com", { navegador: "/nav", ejecutor: largo.ejecutor }))!.length).toBeLessThanOrEqual(6000);
  });

  it("null si el navegador falla o la URL no vale", async () => {
    expect(await textoDePagina("https://ejemplo.com", { navegador: "/nav", ejecutor: ejecutorQueGraba(() => ({ codigo: 1 })).ejecutor })).toBeNull();
    expect(await textoDePagina("ftp://ejemplo.com", { navegador: "/nav", ejecutor: ejecutorQueGraba().ejecutor })).toBeNull();
  });
});
