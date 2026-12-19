"""Observa si HyperFrames intenta salir a la red (regla 2: el render no abre red).

Cómo: NODE_OPTIONS=--import de un módulo vigía que se carga en cada proceso de Node (npx y el propio HyperFrames) y
cambia `globalThis.fetch` y `net.Socket.prototype.connect`: toda petición a un host que no es local se anota en un archivo
y falla como si no hubiera red. Es fiable porque intercepta la llamada misma (HyperFrames 0.10.10 pide las letras con el
`fetch` global; `https.get`, undici y demás acaban en `net.Socket.connect`), no depende de que Node respete un proxy, y
el vigía anota también que se cargó, así que «cero peticiones» no puede venir de un vigía que no llegó a correr.
La caché de letras va a una carpeta limpia (HYPERFRAMES_FONT_CACHE_DIR) para que no la tape una petición ya cacheada.
Chrome: con PRODUCER_RESTRICT_PAGE_NETWORK=1 su tráfico pasa por el proxy de Node de HyperFrames, donde el vigía lo
ve; lo que el JS de la página pide (aunque arme la URL y el render sea muy corto) lo bloquea un CSP que el vigía pone en el
HTML servido y lo avisa al servidor de HyperFrames, y `urls_externas` mira además los HTML/CSS/JS del proyecto. Workers: el vigía anota cada `new Worker` y `leer` solo acepta los de WORKERS_CONOCIDOS.

Uso:
    destinos = observar([*HF, "render", ...], cwd=proyecto)          # lanza el comando y devuelve las URL/hosts
o, para código que arma su propio entorno a partir de os.environ (titulo.dibujar, reelkit):
    for k, v in variables(carpeta).items(): monkeypatch.setenv(k, v)
    ...                                                                # correr el código de verdad
    destinos = leer(carpeta)
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

from comun import motor

VIGIA = r"""
import fs from "node:fs";
import net from "node:net";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { createRequire } from "node:module";
const hilos = createRequire(import.meta.url)("node:worker_threads");
const LOG = process.env.MCLIPS_VIGIA_LOG;
const anota = (via, destino) => { try { fs.appendFileSync(LOG, JSON.stringify({ via, destino, hilo: hilos.isMainThread ? "principal" : "worker", argv: process.argv.slice(1) }) + "\n"); } catch {} };
const local = (h) => !h || h === "localhost" || h === "::1" || h === "[::1]" || h === "0.0.0.0" || /^127\.\d+\.\d+\.\d+$/.test(h);
anota("cargado", "");
const original = globalThis.fetch;
if (original) globalThis.fetch = async function (entrada, init) {
  const url = typeof entrada === "string" ? entrada : entrada?.url ?? String(entrada);
  let host; try { host = new URL(url).hostname; } catch {}
  if (/^https?:$/.test(new URL(url, "file:///").protocol) && !local(host)) {
    anota("fetch", url);
    throw new TypeError("fetch failed (red cortada por la prueba)");
  }
  return original.call(this, entrada, init);
};
const conectar = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const a = args[0];
  const o = a && typeof a === "object" ? (Array.isArray(a) ? a[0] : a) : { port: a, host: typeof args[1] === "string" ? args[1] : undefined };
  if (o && !o.path && !local(o.host ?? "localhost")) {
    anota("socket", `${o.host}:${o.port}`);
    process.nextTick(() => this.destroy(new Error("red cortada por la prueba")));
    return this;
  }
  return conectar.apply(this, args);
};
// Página: Chrome solo saca al proxy lo que la página pide y le da tiempo a salir; una URL que arma el JS en un render
// corto (o con un host que no resuelve) no llegaba. Al HTML que sirve HyperFrames (lo lee con fs.readFile de un fd) se le
// pone al principio un CSP que bloquea todo lo que no es local, y cada bloqueo se avisa con un XHR síncrono a /__vigia_red__
// del mismo servidor, que se anota aquí antes de seguir.
const AVISO = "/__vigia_red__?u=";
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: http://localhost:* http://127.0.0.1:*"><script>addEventListener("securitypolicyviolation",e=>{try{const x=new XMLHttpRequest();x.open("GET","${AVISO}"+encodeURIComponent(e.blockedURI),false);x.send()}catch{}})</script>`;
const leerArchivo = fs.readFile;
fs.readFile = function (archivo, ...resto) {
  const cb = resto.pop();
  if (typeof archivo !== "number" || typeof cb !== "function") return leerArchivo.call(this, archivo, ...resto, cb);
  return leerArchivo.call(this, archivo, ...resto, (err, datos) => {
    if (!err && typeof datos === "string" && !datos.includes(AVISO)) datos = datos.replace(/<head[^>]*>/i, (h) => h + CSP);
    cb(err, datos);
  });
};
const emitir = http.Server.prototype.emit;
http.Server.prototype.emit = function (evento, peticion, ...resto) {
  if (evento === "request" && peticion?.url?.startsWith(AVISO)) anota("pagina", decodeURIComponent(peticion.url.slice(AVISO.length)));
  return emitir.call(this, evento, peticion, ...resto);
};
// Un worker con su propio `env` (sin NODE_OPTIONS) no carga este vigía: se anota cada uno y leer() solo acepta los conocidos.
const Trabajador = hilos.Worker;
hilos.Worker = class extends Trabajador {
  constructor(entrada, opciones) { anota("worker", String(entrada)); super(entrada, opciones); }
};
syncBuiltinESMExports();
"""


def variables(carpeta: Path) -> dict[str, str]:
    """Las variables que activan el vigía (escribe el módulo en `carpeta`); se suman a NODE_OPTIONS si ya había."""
    carpeta.mkdir(parents=True, exist_ok=True)
    modulo = carpeta / "vigia.mjs"
    modulo.write_text(VIGIA, encoding="utf-8")
    (carpeta / "red.jsonl").write_text("", encoding="utf-8")
    previas = os.environ.get("NODE_OPTIONS", "")
    return {"MCLIPS_VIGIA_LOG": str(carpeta / "red.jsonl"),
            "NODE_OPTIONS": f"{previas} --import {modulo.as_uri()}".strip(),
            "HYPERFRAMES_FONT_CACHE_DIR": str(carpeta / "cache-letras"),
            # el tráfico de Chrome pasa por el proxy de Node de HyperFrames, donde el vigía lo ve y lo corta
            "PRODUCER_RESTRICT_PAGE_NETWORK": "1",
            # vacía = el compilado no se va a un worker propio (hoy no hay compileWorker.js y compila en el hilo principal)
            "HF_COMPILE_WORKER_ENTRY": ""}


# Workers que crea hoy un render de HyperFrames 0.10.10 (se anotan al crearse; uno nuevo hay que mirarlo antes de darlo
# por bueno, porque un worker con su propio `env` no carga el vigía).
WORKERS_CONOCIDOS: tuple[str, ...] = ()


def _es_hyperframes(argv: list[str]) -> bool:
    primero = argv[0].replace("\\", "/") if argv else ""
    return primero.endswith("/hyperframes") or "node_modules/hyperframes/" in primero


def leer(carpeta: Path) -> list[str]:
    """Las URL (fetch, y las que pidió la página) o host:puerto (socket) que se intentaron. Falla si el vigía no se cargó en el binario de
    HyperFrames (el de npx no cuenta) o si HyperFrames creó un worker que no está en WORKERS_CONOCIDOS."""
    lineas = [json.loads(l) for l in (carpeta / "red.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    if not any(l["via"] == "cargado" and _es_hyperframes(l["argv"]) for l in lineas):
        raise AssertionError(f"el vigía no se cargó en HyperFrames (NODE_OPTIONS no llegó): {lineas}")
    raros = [l["destino"] for l in lineas if l["via"] == "worker" and not l["destino"].endswith(WORKERS_CONOCIDOS)]
    if raros:
        raise AssertionError(f"HyperFrames creó un worker desconocido (puede que sin vigía): {raros}")
    return [l["destino"] for l in lineas if l["via"] in ("fetch", "socket", "pagina")]


# href/src/srcset/poster="https://…", url(https://…), @import "https://…", fetch("https://…") (y las que empiezan por
# //): lo que Chrome pediría. Segunda red por si el CSP del vigía no llega a una página.
EXTERNA = re.compile(r"""(?:\b(?:href|src|srcset|poster)\s*=\s*|url\(\s*|@import\s+|\bfetch\(\s*)["']?((?:https?:)?//[^"')\s>]+)""", re.I)
LOCAL = re.compile(r"^(?:https?:)?//(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])(?=[:/]|$)", re.I)


def urls_externas(proyecto: Path) -> list[str]:
    """Las URL de red que Chrome cargaría desde los HTML, CSS y JS del proyecto (sin las de 127.x/localhost)."""
    return [u for html in sorted(Path(proyecto).rglob("*")) if html.suffix in (".html", ".css", ".js")
            for u in EXTERNA.findall(html.read_text(encoding="utf-8", errors="replace")) if not LOCAL.match(u)]


def observar(args: list[str], cwd: Path, carpeta: Path | None = None, timeout: float = 300) -> list[str]:
    """Corre `args` (p. ej. HyperFrames) con el entorno sin red de los motores y el vigía; devuelve lo que intentó."""
    carpeta = carpeta or Path(cwd) / ".vigia-red"
    entorno = {**motor.entorno_hyperframes(), **variables(carpeta)}
    proc = subprocess.run(args, cwd=cwd, env=entorno, capture_output=True, text=True, timeout=timeout)
    if proc.returncode != 0:
        raise AssertionError(f"{' '.join(args)} salió con {proc.returncode}: {(proc.stderr + proc.stdout)[-2000:]}")
    return leer(carpeta)
