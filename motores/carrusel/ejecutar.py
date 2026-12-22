"""Motor carrusel: envoltorio del motor de Carrusel Creator Pro copiado en `kit/` (diseño 2026-12-14 §1).

    python3 motores/carrusel/ejecutar.py --entrada <carpeta>/entrada.json

No reescribe el motor: escribe la marca y la ubicación del perfil, lanza `zsh kit/mac/motor/carrusel.sh <orden> …`
y traduce su salida al contrato común. Trabaja en `<MCLIPS_DATOS>/carruseles/` (DATOS del kit; excepción a la regla 1
documentada en contracts/motores.md, «Motor carrusel»), con PERFIL = m_<marca_id> y nombre = c_<carrusel_id>, en
minúsculas.

Lo que hace el envoltorio y no el kit (como la app de referencia): `guion` (ficha desde bloques «SLIDE n»,
`guionAFicha` de api/nuevo) y `guardar_ficha` (`serializarFicha` y `confirmarCifrasEscritas` de lib/motor.ts).

Simulación (MCLIPS_SIMULAR=1): ni red ni gasto. ScrapeCreators, Claude y Codex se sustituyen por las respuestas
guardadas del kit (`kit/motor/pruebas/`); las imágenes de la sesión de Codex se crean con ffmpeg en `GEN` dentro de
la carpeta del trabajo, como hace `kit/mac/motor/pruebas/correr.sh`. Solo para pruebas,
MCLIPS_CARRUSEL_SIM_CODEX=<caso de kit/motor/pruebas/codex/> cambia la respuesta simulada de Codex.
"""
from __future__ import annotations

import argparse
import datetime
import fcntl
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from carrusel import plantilla  # noqa: E402
from comun import letras, motor  # noqa: E402

AQUI = Path(__file__).resolve().parent
KIT = AQUI / "kit"
SCRIPT = KIT / "mac" / "motor" / "carrusel.sh"
COMUN_KIT = KIT / "motor"
FICHA_PY = COMUN_KIT / "ficha.py"
PRUEBAS_KIT = COMUN_KIT / "pruebas"
RAIZ_REPO = AQUI.parents[1]

ORDENES = ("guion", "bajar", "ficha_ia", "guardar_ficha", "comprobar", "generar", "plantilla", "corregir", "elegir",
           "descripcion", "cerrar")
ID = re.compile(r"^[0-9A-Za-z]{26}$")                      # ULID, como marca_id y trabajo_id
ARCHIVO_MARCA = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._ -]{0,119}$")  # un nombre de archivo, sin carpetas ni comas
CASILLA = re.compile(r"^[a-z_][a-z0-9_]{0,39}$")
ORDEN_CAB = ["carrusel", "slides", "cta", "viral", "bandera", "estilo", "mascotas", "cifras_confirmadas"]
ORDEN_SLIDE = ["arriba", "titular", "azul", "subrayado", "caja", "texto", "debajo", "cta_grande", "idea",
               "texto_escena", "personaje", "manos", "ropa", "expresion"]
ORDEN_MARCA = ["handle", "azul", "angulo", "ropa", "idioma", "fotos", "tipografia", "tope_imagenes_dia"]
CUENTA = "codex"
MAX_SALIDA = 4000

# Lo que el envoltorio deja en `datos` aunque la orden falle (motor.ejecutar no lo guarda en un error).
_DATOS_TRAS_ERROR: dict = {}


# --- utilidades -------------------------------------------------------------------------

def opciones_invalidas(detalle: str) -> motor.ErrorMotor:
    return motor.ErrorMotor("opciones_invalidas", "Las opciones del carrusel no son válidas.", detalle[:500])


def una_linea(valor: object) -> str:
    """Los archivos del kit son «casilla: valor» por línea: un salto de línea rompería el formato."""
    return re.sub(r"\s*[\r\n]+\s*", " ", str(valor)).strip()


def raiz_datos() -> Path:
    return Path(os.environ["MCLIPS_DATOS"]) if os.environ.get("MCLIPS_DATOS") else RAIZ_REPO / "datos"


def simulando() -> bool:
    return os.environ.get("MCLIPS_SIMULAR") == "1"


def leer_ficha_texto(texto: str) -> dict:
    """`parsearFicha` de la referencia: {cabecera, slides[]} (el mismo formato que ficha.py)."""
    cab: dict[str, str] = {}
    slides: list[dict[str, str]] = []
    actual: dict[str, str] | None = None
    for raw in texto.split("\n"):
        linea = raw.rstrip()
        if not linea.strip():
            continue
        if re.match(r"^##\s*\d+\s*$", linea):
            actual = {}
            slides.append(actual)
            continue
        if ":" not in linea:
            continue
        k, v = linea.split(":", 1)
        (actual if actual is not None else cab)[k.strip()] = v.strip()
    return {"cabecera": cab, "slides": slides}


def serializar_ficha(cabecera: dict, slides: list[dict]) -> str:
    """`serializarFicha` de la referencia: casillas en su orden, las desconocidas al final, sin las vacías."""
    def con_orden(o: dict, orden: list[str]) -> list[str]:
        return orden + [k for k in o if k not in orden]
    cab = {**cabecera, "slides": str(len(slides))}
    out = [f"{k}: {cab[k]}" for k in con_orden(cab, ORDEN_CAB) if cab.get(k) not in (None, "")]
    for i, s in enumerate(slides, 1):
        out += ["", f"## {i}"]
        out += [f"{k}: {s[k]}" for k in con_orden(s, ORDEN_SLIDE) if s.get(k) not in (None, "")]
    return "\n".join(out) + "\n"


def guion_a_ficha(nombre: str, guion: str) -> tuple[str, int]:
    """`guionAFicha` de api/nuevo: bloques «SLIDE n»; lo de antes del primero no es un slide; CTA de «COMENTA X»."""
    # «SLIDE 2» solo en su línea o con el texto detrás («SLIDE 2: …», «SLIDE 2 - …»), como acepta la API
    partes = re.split(r"^[ \t]*SLIDE[ \t]+\d+[ \t]*[:.\-–—]?[ \t]*", guion, flags=re.I | re.M)
    bloques = [b.strip() for b in partes[1:] if b.strip()]
    slides = [{"texto": re.sub(r"\s*\n\s*", " ", b).strip()} for b in bloques]
    m = re.search(r'COMENTA\s+"?([A-ZÁÉÍÓÚÑ]+)"?', guion, flags=re.I)
    cta = m.group(1).upper() if m else ""
    cab = {"carrusel": nombre, "slides": str(len(slides)), "cta": cta, "viral": "ninguno", "bandera": "no",
           "cifras_confirmadas": "todas (guion propio)"}
    return serializar_ficha(cab, slides), len(slides)


_CIFRA = re.compile(r"\d[\d.,]*\s?(?:mil millones|millones|millón|millon|millions?|billions?|mil|bn|[kKmMbB])?"
                    r"(?![\wáéíóúñ])", re.I)
_CASILLAS_CON_CIFRAS = ("titular", "debajo", "arriba", "texto_escena", "cta_grande", "texto")


def _cifras(slides: list[dict]) -> list[str]:
    vistas: list[str] = []
    for s in slides:
        for c in _CASILLAS_CON_CIFRAS:
            for m in _CIFRA.finditer(s.get(c, "") or ""):
                cifra = re.sub(r"[.,]+$", "", m.group(0).strip())
                if len(re.sub(r"\D", "", cifra)) >= 2 and cifra not in vistas:
                    vistas.append(cifra)
    return vistas


def confirmar_cifras_escritas(previa: dict | None, cabecera: dict, slides: list[dict]) -> dict:
    """`confirmarCifrasEscritas`: una cifra que la persona escribe en el editor es suya y va a «cifras_confirmadas»;
    solo cuenta lo que no estaba en la ficha anterior, así que una cifra inventada por la IA sigue frenándose."""
    if not previa:
        return cabecera
    conf = cabecera.get("cifras_confirmadas", "") or ""
    if conf.strip().lower().startswith("todas"):
        return cabecera
    antes = set(_cifras(previa["slides"]))
    ya = [x.strip() for x in conf.split(",") if x.strip()]
    nuevas = [c for c in _cifras(slides) if c not in antes and c not in ya]
    if not nuevas:
        return cabecera
    return {**cabecera, "cifras_confirmadas": ", ".join(ya + nuevas)}


# --- el espacio de trabajo del kit --------------------------------------------------------

class Espacio:
    """Rutas del kit para un carrusel: DATOS, PERFIL, ficha, original y salida."""

    def __init__(self, datos_mclips: Path, marca_id: str, carrusel_id: str):
        self.mclips = datos_mclips.resolve()
        self.datos = self.mclips / "carruseles"
        self.perfil_nombre = f"m_{marca_id.lower()}"
        self.nombre = f"c_{carrusel_id.lower()}"
        self.perfil = self.datos / "perfiles" / self.perfil_nombre
        self.marca = self.perfil / "marca"
        self.ficha = self.perfil / "fichas" / f"{self.nombre}.md"
        self.viral = self.perfil / "virales" / self.nombre
        self.salida = self.perfil / "salida" / self.nombre
        for ruta in (self.ficha, self.viral, self.salida):
            if not ruta.resolve().is_relative_to(self.datos):
                raise motor.ErrorMotor("entrada_invalida", "El carrusel está fuera de su carpeta.", str(ruta))

    def relativa(self, ruta: Path) -> str:
        return ruta.resolve().relative_to(self.mclips).as_posix()

    def preparar(self, marca: dict, ubicacion: dict | None) -> None:
        for carpeta in (self.marca / "fotos", self.marca / "estilo", self.perfil / "fichas", self.perfil / "virales",
                        self.perfil / "salida"):
            carpeta.mkdir(parents=True, exist_ok=True)
        (self.datos / "CUENTA_ACTUAL.txt").write_text(CUENTA + "\n", encoding="utf-8")
        (self.marca / "marca.txt").write_text(texto_marca(marca), encoding="utf-8")
        # estado, codigo y las coordenadas pueden venir en null (tabla ubicacion): el kit hace '\n'.join con ellos y
        # rompería el cierre; lat y lon vacías = sin GPS en adaptar.sh
        ubicacion = {k: ("" if v is None and k in ("ciudad", "estado", "pais", "codigo", "lat", "lon") else v)
                     for k, v in (ubicacion or {}).items()}
        (self.perfil / "perfil.json").write_text(json.dumps({"ubicacion": ubicacion}, ensure_ascii=False),
                                                 encoding="utf-8")


def _archivos_marca(valor: object, carpeta: str) -> str:
    if valor is None:
        return ""
    if not isinstance(valor, list) or not all(isinstance(x, str) for x in valor):
        raise opciones_invalidas(f"marca: la lista de {carpeta} no es una lista de nombres")
    for x in valor:
        if not ARCHIVO_MARCA.match(x) or ".." in x:
            raise motor.ErrorMotor("entrada_invalida", "Una foto de la marca está fuera de su carpeta.",
                                   f"{carpeta}: {x!r}")
    return ", ".join(f"{carpeta}/{x}" for x in valor)


def texto_marca(m: dict) -> str:
    """marca.txt en el orden de `escribirMarca` de la referencia."""
    def para_sed(v: str) -> str:  # handle, ángulo e idioma van a un `sed s|…|…|` del kit (ficha_ia)
        return v.replace("|", "/").replace("\\", "/").replace("&", "y")
    tope = m.get("tope_imagenes_dia")
    if not (isinstance(tope, int) and not isinstance(tope, bool) and 1 <= tope <= 1000):
        tope = 60
    valores = {
        "handle": para_sed(una_linea(m.get("handle") or "")),
        "azul": una_linea(m.get("azul") or ""),
        "angulo": para_sed(una_linea(m.get("angulo") or "")),
        "ropa": una_linea(m.get("ropa") or ""),
        "idioma": para_sed(una_linea(m.get("idioma") or "español")),
        "fotos": _archivos_marca(m.get("fotos"), "fotos"),
        "tipografia": _archivos_marca(m.get("estilos"), "estilo"),
        "tope_imagenes_dia": str(tope),
    }
    return "".join(f"{k}: {valores[k]}\n" for k in ORDEN_MARCA)


# --- estado del carrusel (lo que la app enseña) ------------------------------------------------

def comprobar_ficha(esp: Espacio) -> tuple[bool, list[str]]:
    """`ficha.py comprobar`: (sin fallos, avisos). Los fallos frenan la generación; AVISO_CTA solo avisa."""
    if not esp.ficha.is_file():
        return False, []
    proc = subprocess.run(["python3", str(FICHA_PY), "comprobar", str(esp.ficha)], capture_output=True, text=True,
                          env=dict(os.environ, DATOS=str(esp.datos), DATOS_PERFIL=str(esp.perfil)))
    salida = proc.stdout + proc.stderr
    avisos = [l[3:].strip() for l in salida.splitlines() if l.startswith(" - ")]
    avisos += [l.strip() for l in salida.splitlines() if l.startswith("AVISO_CTA")]
    if proc.returncode != 0 and not avisos:
        avisos = [l.strip() for l in salida.splitlines() if l.strip()][-3:]
    return proc.returncode == 0, avisos


def _numeros(carpeta: Path, patron: str) -> list[int]:
    if not carpeta.is_dir():
        return []
    return sorted(int(m.group(1)) for f in carpeta.iterdir() if (m := re.match(patron, f.name)))


def gastadas_24h(esp: Espacio) -> int:
    """Lo mismo que `gastadas_24h` del kit: imágenes de la cuenta en las últimas 24 h, según CUPO.csv."""
    cupo = esp.datos / "CUPO.csv"
    if not cupo.is_file():
        return 0
    desde = time.time() - 86400
    total = 0
    for linea in cupo.read_text(encoding="utf-8", errors="replace").splitlines()[1:]:
        c = linea.split(";")
        try:
            if len(c) >= 7 and c[3] == CUENTA and int(c[2]) >= desde:
                total += int(c[6])
        except ValueError:
            continue
    return total


def estado_carrusel(esp: Espacio) -> dict:
    ficha = leer_ficha_texto(esp.ficha.read_text(encoding="utf-8")) if esp.ficha.is_file() else None
    try:
        n = int((ficha or {}).get("cabecera", {}).get("slides", 0) or 0)
    except ValueError:
        n = len((ficha or {}).get("slides", []))
    sal = esp.salida
    png = _numeros(sal, r"^(\d+)\.png$")
    jpg = _numeros(sal, r"^(\d+)\.jpg$")
    cerrado = n > 0 and not png and all(k in jpg for k in range(1, n + 1))
    revisar = sal / "_revisar"
    pedidas = revisar / "pedidas.txt"
    para_elegir: list[int] = []
    if not cerrado and pedidas.is_file():
        # Codex rehízo imágenes (kit 4): hay que elegir mientras los slides no sean posteriores a esa generación
        # (tras «elegir», o si Codex dijo FINAL, los n.png son más nuevos que pedidas.txt).
        marca_t = pedidas.stat().st_mtime_ns
        al_dia = n > 0 and all((sal / f"{k}.png").is_file() and (sal / f"{k}.png").stat().st_mtime_ns > marca_t
                               for k in range(1, n + 1))
        if not al_dia:
            para_elegir = _numeros(revisar, r"^orden_(\d+)\.png$")
    fase = "cerrado" if cerrado else "elegir" if para_elegir else "revision" if png else "ficha"
    versiones = sal / "_versiones"
    imagenes = []
    for k in (jpg if cerrado else png):
        archivo = sal / f"{k}.{'jpg' if cerrado else 'png'}"
        version = 1 + (len(list(versiones.glob(f"{k}_v*.png"))) if versiones.is_dir() else 0)
        imagenes.append({"n": k, "archivo": esp.relativa(archivo), "version": version})
    desc = sal / "descripcion.txt"
    var = sal / "variaciones.txt"
    variaciones = []
    if var.is_file():
        partes = re.split(r"^=== VARIACI[ÓO]N \d+ ===\s*$", var.read_text(encoding="utf-8"), flags=re.M)
        variaciones = [p.strip() for p in partes[1:] if p.strip()]
    ficha_ok, avisos = (comprobar_ficha(esp) if ficha and not cerrado else (bool(ficha), []))
    tope = 60
    marca_txt = esp.marca / "marca.txt"
    if marca_txt.is_file():
        m = re.search(r"^tope_imagenes_dia:\s*(\d+)", marca_txt.read_text(encoding="utf-8"), re.M)
        tope = int(m.group(1)) if m else 60
    return {
        "slides": n,
        "fase": fase,
        "ficha": ficha,
        "ficha_ok": ficha_ok,
        "avisos_ficha": avisos,
        "imagenes": imagenes,
        "para_elegir": para_elegir,
        "originales": _numeros(esp.viral, r"^slide_(\d+)\.jpg$"),
        "descripcion": desc.read_text(encoding="utf-8").strip() if desc.is_file() else None,
        "variaciones": variaciones,
        "cerrado": cerrado,
        "gastadas_24h": gastadas_24h(esp),
        "tope": tope,
    }


# --- lanzar el kit -------------------------------------------------------------------------------

class Kit:
    """Lanza `carrusel.sh` con el entorno del perfil y guarda su salida."""

    def __init__(self, ctx: motor.Contexto, esp: Espacio):
        self.ctx = ctx
        self.esp = esp
        self.gen = (ctx.carpeta / "gen") if simulando() else Path.home() / ".codex" / "generated_images"
        self.codigo = 0
        self.salida = ""

    def entorno(self, ccp_estado: Path, extra: dict | None = None) -> dict:
        env = {k: v for k, v in os.environ.items()
               if k not in {"CODEX_SIMULADO", "CODEX_SIMULADO_RC", "CLAUDE_SIMULADO", "SC_RESPUESTA",
                            "SC_SIN_IMAGENES", "ENSAYO", "FORZAR", "RECOGER_SID", "REDISENO", "DATOS_PERFIL"}}
        env.update({"DATOS": str(self.esp.datos), "PERFIL": self.esp.perfil_nombre, "GEN": str(self.gen),
                    "CCP_ESTADO": str(ccp_estado)})
        if simulando():
            env.pop("SCRAPECREATORS_API_KEY", None)
        env.update(extra or {})
        return env

    def correr(self, args: list[str], extra: dict | None = None, ccp_estado: Path | None = None,
               al_esperar=None) -> int:
        # Con CCP_ESTADO puesto, el kit no se relanza a sí mismo para apuntar su estado (eso lo hace la app).
        ccp = ccp_estado or (self.ctx.carpeta / "_estado_kit.json")
        proc = subprocess.Popen(["zsh", str(SCRIPT), *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, errors="replace", env=self.entorno(ccp, extra), cwd=self.ctx.carpeta)
        trozos: list[str] = []
        lector = threading.Thread(target=lambda: trozos.append(proc.stdout.read() if proc.stdout else ""),
                                  daemon=True)
        lector.start()
        while proc.poll() is None:
            if al_esperar:
                al_esperar()
            time.sleep(0.5)
        lector.join()
        self.codigo = proc.returncode
        self.salida = (self.salida + "".join(trozos))[-20000:]
        with (self.ctx.carpeta / "kit.log").open("a", encoding="utf-8") as log:
            log.write(f"$ carrusel.sh {' '.join(args[:2])} → {self.codigo}\n{''.join(trozos)}\n")
        return self.codigo


def error_del_kit(kit: Kit, orden: str) -> motor.ErrorMotor:
    """Código de salida y texto del kit → error del contrato (tabla del diseño §1)."""
    rc, s = kit.codigo, kit.salida
    detalle = f"carrusel.sh {orden} salió con {rc}: {s.strip()[-2000:]}"
    if "SESION_CLAUDE_CADUCADA" in s:
        return motor.ErrorMotor("claude_sin_sesion", "Tu sesión de Claude caducó. Inicia sesión en Claude y vuelve "
                                "a intentarlo.", detalle)
    if rc == 2 or "LIMITE_DE_USO" in s:
        return motor.ErrorMotor("codex_limite", "Codex llegó al límite de uso de tu cuenta. Vuelve a intentarlo más "
                                "tarde.", detalle)
    if rc == 3 or "SIN_CUPO" in s:
        return motor.ErrorMotor("codex_sin_cupo", "Ya se gastó el tope diario de imágenes de Codex. Espera a que pasen "
                                "24 h desde las primeras o sube el tope en el kit de marca.", detalle)
    if rc == 5 or "FALTA_MARCA" in s or "FALTA_REFERENCIA" in s or "Falta la foto de marca" in s:
        return motor.ErrorMotor("marca_incompleta", "Al kit de marca del carrusel le faltan datos o fotos (personaje, "
                                "referencia de estilo, ropa o color). Complétalo y vuelve a intentarlo.", detalle)
    if rc == 6 or "NO_ES_CARRUSEL" in s:
        m = re.search(r"NO_ES_CARRUSEL: (.*)", s)
        return motor.ErrorMotor("no_es_carrusel", (m.group(1).strip() if m else
                                "Ese enlace no es de un carrusel. Pega el enlace de un post con varios slides."),
                                detalle)
    if rc == 7 or "OCUPADO" in s:
        return motor.ErrorMotor("codex_ocupado", "Codex ya está generando otro carrusel y hace uno a la vez. Espera a "
                                "que termine y vuelve a intentarlo.", detalle)
    if rc == 8:
        return motor.ErrorMotor("orden_dudoso", "Parece que Codex devolvió los slides desordenados. Revísalos y, si "
                                "hace falta, corrígelos.", detalle)
    if re.search(r"^INCOMPLETO: 0/\d+ slides", s, re.M):
        # Prueba real del 14-dic: Codex con sesión pero sin la herramienta image_gen no hace ninguna imagen (exit 0).
        return motor.ErrorMotor("codex_sin_imagenes", "Codex no hizo ninguna imagen. Lo más probable es que tu cuenta "
                                "de Codex no tenga el generador de imágenes: revisa que tu plan de ChatGPT lo incluya y "
                                "vuelve a entrar en la Terminal con «codex logout» y «codex login».", detalle)
    if "FICHA CON FALLOS" in s:
        fallos = "; ".join(l[3:].strip() for l in s.splitlines() if l.startswith(" - "))
        return motor.ErrorMotor("ficha_con_fallos", "La ficha tiene fallos: corrígelos antes de generar.",
                                f"{fallos} · {detalle}"[:4000])
    return motor.fallo_externo("fallo_carrusel", "El motor de carruseles falló. Vuelve a intentarlo; si se repite, "
                               "revisa los Logs.", detalle, s)


# --- simulación ---------------------------------------------------------------------------------

def _sesion(log: Path) -> str:
    texto = re.sub(r"\x1b\[[0-9;]*m", "", log.read_text(encoding="utf-8", errors="replace"))
    m = re.search(r"^session id:\s*(\S+)", texto, re.M)
    return m.group(1) if m else "sin_sesion"


def simular_codex(kit: Kit, caso: str, imagenes: int | None) -> dict:
    """Como `codex()` de correr.sh: el log guardado hace de Codex y sus imágenes se crean en GEN/<sesión>, en orden.
    Con `imagenes`, se crean esas (las que se piden); si no, las que dice el caso."""
    carpeta = PRUEBAS_KIT / "codex" / caso
    if not re.match(r"^[a-z_]+$", caso) or not carpeta.is_dir():
        raise motor.ErrorMotor("opciones_invalidas", "El caso de Codex simulado no existe.", caso)
    log = carpeta / "codex.log"
    sid = _sesion(log)
    destino = kit.gen / sid
    if destino.exists():
        for f in destino.iterdir():
            f.unlink()
    destino.mkdir(parents=True, exist_ok=True)
    n = imagenes if imagenes is not None else int((carpeta / "imagenes").read_text().strip() or 0)
    rota = int((carpeta / "rota").read_text().strip()) if (carpeta / "rota").is_file() else None
    base = time.time() - 3600
    for k in range(1, n + 1):
        img = destino / f"img_{k}.png"
        if k == rota:
            img.write_text("no es una imagen", encoding="utf-8")
        else:
            color = f"0x{(k * 29) % 256:02x}5a{(250 - k * 23) % 256:02x}"
            motor.correr(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"color=c={color}:s=1080x1350",
                          "-frames:v", "1", str(img)], "fallo_carrusel", "No se pudo simular Codex.")
        os.utime(img, (base + k, base + k))
    return {"CODEX_SIMULADO": str(log)}


def escribir_descripcion_simulada(esp: Espacio) -> None:
    """Sin Claude: un texto fijo con 5 hashtags y 5 variaciones que pasan las comprobaciones de ficha.py."""
    ficha = leer_ficha_texto(esp.ficha.read_text(encoding="utf-8"))
    cta = ficha["cabecera"].get("cta", "").strip().strip('"') or "GUIA"
    tags = ["#emprendedores", "#productividad", "#negocios", "#marketing", "#carrusel", "#ideas", "#trabajo",
            "#consejos", "#crecimiento"]
    desc = (f"Guarda este carrusel para tenerlo a mano.\n\nComenta {cta} y te lo mando por mensaje.\n\n"
            + " ".join(tags[:5]) + "\n")
    ganchos = ["Esto te ahorra horas cada semana.", "Nadie te lo cuenta así.", "Empieza hoy, no el lunes.",
               "Lo que hacen los que avanzan rápido.", "Guárdalo antes de que se te olvide."]
    var = "".join(f"=== VARIACIÓN {i} ===\n{g}\n\nComenta {cta} y te lo mando por mensaje.\n\n"
                  + " ".join(tags[i - 1:i + 4]) + "\n\n" for i, g in enumerate(ganchos, 1))
    esp.salida.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, DATOS=str(esp.datos), DATOS_PERFIL=str(esp.perfil))
    for texto, nuevo, final, orden in ((desc, "_descripcion_nueva.txt", "descripcion.txt", "comprobar_descripcion"),
                                      (var, "_variaciones_nuevas.txt", "variaciones.txt", "comprobar_variaciones")):
        ruta = esp.salida / nuevo
        ruta.write_text(texto, encoding="utf-8")
        proc = subprocess.run(["python3", str(FICHA_PY), orden, str(esp.ficha), str(ruta)], capture_output=True,
                              text=True, env=env)
        if proc.returncode != 0:
            raise motor.ErrorMotor("fallo_carrusel", "No se pudo escribir la descripción.",
                                   (proc.stdout + proc.stderr)[-2000:])
        os.replace(ruta, esp.salida / final)


# --- órdenes -------------------------------------------------------------------------------------

def _texto(op: dict, clave: str, maximo: int) -> str:
    v = op.get(clave)
    if not isinstance(v, str) or not v.strip() or len(v) > maximo:
        raise opciones_invalidas(f"{clave} tiene que ser un texto de 1 a {maximo} caracteres")
    return v


def _ficha_existe(esp: Espacio) -> None:
    if not esp.ficha.is_file():
        raise opciones_invalidas(f"el carrusel {esp.nombre} todavía no tiene ficha")


def _slides_de_la_ficha(esp: Espacio) -> int:
    _ficha_existe(esp)
    try:
        return int(leer_ficha_texto(esp.ficha.read_text(encoding="utf-8"))["cabecera"].get("slides", 0))
    except ValueError:
        return 0


def orden_guion(ctx, esp, kit) -> None:
    guion = _texto(ctx.opciones, "guion", 20000)
    texto, n = guion_a_ficha(esp.nombre, guion)
    if n == 0:
        raise motor.ErrorMotor("guion_sin_slides", 'No hay ningún «SLIDE 1», «SLIDE 2»… en el guion: escribe cada '
                               'slide debajo de su línea «SLIDE n».', "guionAFicha: 0 bloques")
    esp.ficha.write_text(texto, encoding="utf-8")


def orden_guardar_ficha(ctx, esp, kit) -> None:
    f = ctx.opciones.get("ficha")
    if not (isinstance(f, dict) and isinstance(f.get("cabecera"), dict) and isinstance(f.get("slides"), list)
            and f["slides"] and all(isinstance(s, dict) for s in f["slides"])):
        raise opciones_invalidas("ficha tiene que ser {cabecera: {...}, slides: [{...}, …]} con al menos un slide")
    if len(f["slides"]) > 20:
        raise opciones_invalidas("una ficha admite hasta 20 slides (Instagram)")

    def limpio(o: dict) -> dict:
        out = {}
        for k, v in o.items():
            if not CASILLA.match(str(k)):
                raise opciones_invalidas(f"casilla de la ficha no válida: {k!r}")
            if v is None:
                continue
            if not isinstance(v, (str, int, float)) or isinstance(v, bool):
                raise opciones_invalidas(f"la casilla {k} tiene que ser texto")
            out[k] = una_linea(v)
        return out

    cab = limpio(f["cabecera"])
    slides = [limpio(s) for s in f["slides"]]
    previa = leer_ficha_texto(esp.ficha.read_text(encoding="utf-8")) if esp.ficha.is_file() else None
    # La ruta del original la pone el motor, nunca la app: ficha.py lee esa carpeta para comprobar las cifras.
    viral = (previa or {}).get("cabecera", {}).get("viral") or (str(esp.viral) if esp.viral.is_dir() else "ninguno")
    cab.update({"carrusel": esp.nombre, "viral": viral})
    cab = confirmar_cifras_escritas(previa, cab, slides)
    esp.ficha.write_text(serializar_ficha(cab, slides), encoding="utf-8")


def orden_comprobar(ctx, esp, kit) -> None:
    _ficha_existe(esp)


def orden_bajar(ctx, esp, kit) -> None:
    enlace = ctx.opciones.get("enlace")
    if not (isinstance(enlace, str) and len(enlace) <= 2048 and re.match(r"^https?://[^\s]+$", enlace)
            and "instagram.com/" in enlace):
        raise motor.ErrorMotor("url_invalida", "Pega el enlace de un carrusel de Instagram "
                               "(https://www.instagram.com/p/…).", repr(enlace)[:300])
    extra = {}
    if simulando():
        # carrusel_con_videos.json es la pareja de la respuesta de Claude simulada (ficha_con_texto): con ella la
        # ficha sale sin cifras «inventadas» y se puede generar (correr.sh usa la misma pareja)
        extra = {"SC_RESPUESTA": str(PRUEBAS_KIT / "scrapecreators" / "carrusel_con_videos.json"),
                 "SC_SIN_IMAGENES": "1"}
    ctx.progreso(0.2, "bajando el carrusel original")
    if kit.correr(["bajar", enlace, esp.nombre], extra) != 0:
        raise error_del_kit(kit, "bajar")


def orden_ficha_ia(ctx, esp, kit) -> None:
    extra = {}
    if simulando():
        extra = {"CLAUDE_SIMULADO": str(PRUEBAS_KIT / "claude" / "ficha_con_texto" / "respuesta.txt")}
    ctx.progreso(0.2, "redactando la ficha")
    if kit.correr(["ficha_ia", esp.nombre], extra) != 0:
        raise error_del_kit(kit, "ficha_ia")


class Candado:
    """«Una generación a la vez» entre trabajos: el `_estado.json` de la salida del carrusel, el mismo archivo que el
    kit busca (en_curso.py) para decir OCUPADO. Se pasa como CCP_ESTADO para que el kit no se cuente a sí mismo."""

    def __init__(self, esp: Espacio, orden: list[str]):
        self.archivo = esp.salida / "_estado.json"
        self.esp = esp
        self.orden = orden

    def __enter__(self) -> Path:
        # Candado entre procesos durante toda la generación: comprobar y escribir _estado.json no es atómico.
        self.esp.datos.mkdir(parents=True, exist_ok=True)
        self.candado = open(self.esp.datos / ".codex.lock", "w")
        try:
            fcntl.flock(self.candado, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            self.candado.close()
            raise motor.ErrorMotor("codex_ocupado", "Codex ya está generando otro carrusel y hace uno a la vez. "
                                   "Espera a que termine y vuelve a intentarlo.", "candado .codex.lock tomado")
        try:
            return self._entrar()
        except BaseException:
            self._soltar()
            raise

    def _soltar(self) -> None:
        fcntl.flock(self.candado, fcntl.LOCK_UN)
        self.candado.close()

    def _entrar(self) -> Path:
        en_curso = subprocess.run(["python3", str(COMUN_KIT / "en_curso.py"), str(self.esp.datos)],
                                  capture_output=True, text=True).stdout.strip()
        if en_curso:
            raise motor.ErrorMotor("codex_ocupado", "Codex ya está generando otro carrusel y hace uno a la vez. "
                                   "Espera a que termine y vuelve a intentarlo.", f"en curso: {en_curso}")
        self.esp.salida.mkdir(parents=True, exist_ok=True)
        fin = Path(f"{self.archivo}.fin")
        if fin.exists():
            fin.unlink()
        ahora = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        self.archivo.write_text(json.dumps({"estado": "en_curso", "orden": self.orden, "inicio": ahora, "salida": "",
                                            "pid": os.getpid(), "lanzada_por": "maestria"}), encoding="utf-8")
        return self.archivo

    def __exit__(self, *_exc) -> None:
        try:
            Path(f"{self.archivo}.fin").write_text("fin\n", encoding="utf-8")
        finally:
            self._soltar()


def _progreso_codex(ctx, esp: Espacio, kit: Kit, pedidas: int, desde: float, hasta: float):
    """Mientras Codex genera, las imágenes van cayendo en GEN/<sesión>: eso es el progreso real."""
    vistas = {"n": -1}

    def mirar() -> None:
        logs = sorted((esp.salida / "_logs").glob("carrusel_*.log"), key=lambda p: p.stat().st_mtime)
        if not logs:
            return
        try:
            sid = _sesion(logs[-1])
            n = len(list((kit.gen / sid).glob("*.png"))) if sid != "sin_sesion" else 0
        except OSError:
            return
        if n != vistas["n"]:
            vistas["n"] = n
            ctx.progreso(desde + (hasta - desde) * min(1.0, n / max(1, pedidas)), f"Codex: {n} de {pedidas} imágenes")
    return mirar


def orden_generar(ctx, esp, kit) -> None:
    n = _slides_de_la_ficha(esp)
    extra = {}
    if simulando():
        caso = os.environ.get("MCLIPS_CARRUSEL_SIM_CODEX") or "normal"
        extra = simular_codex(kit, caso, n if caso == "normal" else None)
    ctx.progreso(0.05, "generando con Codex")
    with Candado(esp, ["generar", esp.nombre]) as candado:
        rc = kit.correr(["generar", esp.nombre], extra, candado,
                        _progreso_codex(ctx, esp, kit, max(1, n), 0.1, 0.9))
    if rc == 4:  # SOBRAN: no es un error, la persona elige (fase «elegir»)
        ctx.aviso("Codex rehízo alguna imagen: elige cuál es la buena de cada slide.")
        return
    if rc != 0:
        raise error_del_kit(kit, "generar")


def orden_plantilla(ctx, esp, kit) -> None:
    """B3: los slides con la plantilla de la marca, en local y gratis (sin Codex ni red)."""
    _ficha_existe(esp)
    op = ctx.opciones
    familia = op.get("letra") or "Inter"
    if familia not in letras.FAMILIAS:
        raise opciones_invalidas(f"letra: {familia!r} no está en el repo")
    logo = op.get("logo")
    if logo is not None:
        ruta = Path(logo).resolve() if isinstance(logo, str) else None
        if ruta is None or not ruta.is_relative_to(esp.mclips) or not ruta.is_file():
            raise motor.ErrorMotor("entrada_invalida", "El logo de la marca está fuera de su carpeta.", str(logo)[:300])
        logo = ruta
    ficha = leer_ficha_texto(esp.ficha.read_text(encoding="utf-8"))
    ctx.progreso(0.1, "montando los slides con tu plantilla")
    (esp.salida / "_logs").mkdir(parents=True, exist_ok=True)  # como «generar» del kit: «corregir» escribe ahí su log
    for aviso in plantilla.renderizar(ficha["slides"], op["marca"], esp.salida, familia, logo):
        ctx.aviso(aviso)


def orden_corregir(ctx, esp, kit) -> None:
    op = ctx.opciones
    total = _slides_de_la_ficha(esp)
    n = op.get("n")
    if not (isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= total):
        raise opciones_invalidas(f"n tiene que ser un slide de 1 a {total}: {n!r}")
    cambio = una_linea(_texto(op, "cambio", 2000))
    extra = {"REDISENO": "1"} if op.get("rediseno") is True else {}
    if simulando():
        extra.update(simular_codex(kit, os.environ.get("MCLIPS_CARRUSEL_SIM_CODEX") or "correccion", None))
    ctx.progreso(0.1, f"corrigiendo el slide {n} con Codex")
    with Candado(esp, ["corregir", esp.nombre, str(n)]) as candado:
        rc = kit.correr(["corregir", esp.nombre, str(n), cambio], extra, candado)
    if rc != 0:
        raise error_del_kit(kit, "corregir")


def orden_elegir(ctx, esp, kit) -> None:
    # `opciones.orden` ya es la orden («elegir»): la lista de imágenes va en `opciones.lista` (contrato, «Motor carrusel»)
    lista = ctx.opciones.get("lista")
    if not (isinstance(lista, list) and lista and len(lista) <= 40
            and all(isinstance(k, int) and not isinstance(k, bool) and 1 <= k <= 99 for k in lista)):
        raise opciones_invalidas(f"lista tiene que ser una lista de números de imagen: {lista!r}"[:500])
    if kit.correr(["elegir", esp.nombre, ",".join(str(k) for k in lista)]) != 0:
        raise error_del_kit(kit, "elegir")


def orden_descripcion(ctx, esp, kit) -> None:
    _ficha_existe(esp)
    if simulando():
        escribir_descripcion_simulada(esp)
        return
    ctx.progreso(0.1, "escribiendo la descripción")
    if kit.correr(["descripcion", esp.nombre]) != 0:
        raise error_del_kit(kit, "descripcion")
    ctx.progreso(0.5, "escribiendo las variaciones")
    if kit.correr(["variaciones", esp.nombre]) != 0:
        raise error_del_kit(kit, "variaciones")


def orden_cerrar(ctx, esp, kit) -> None:
    _ficha_existe(esp)
    ctx.progreso(0.2, "limpiando los slides")
    if kit.correr(["cerrar", esp.nombre]) != 0:
        raise error_del_kit(kit, "cerrar")
    for linea in kit.salida.splitlines():
        if linea.startswith("ATENCIÓN"):
            ctx.aviso(linea.strip())


ACCIONES = {"guion": orden_guion, "bajar": orden_bajar, "ficha_ia": orden_ficha_ia,
            "guardar_ficha": orden_guardar_ficha, "comprobar": orden_comprobar, "generar": orden_generar,
            "plantilla": orden_plantilla,
            "corregir": orden_corregir, "elegir": orden_elegir, "descripcion": orden_descripcion,
            "cerrar": orden_cerrar}
assert set(ACCIONES) == set(ORDENES)


def trabajo(ctx: motor.Contexto) -> None:
    op = ctx.opciones
    orden = op.get("orden")
    if not isinstance(orden, str) or orden not in ACCIONES:
        raise opciones_invalidas(f"orden desconocida: {orden!r} (valen: {', '.join(ORDENES)})")
    carrusel_id = op.get("carrusel_id")
    if not (isinstance(carrusel_id, str) and ID.match(carrusel_id)):
        raise motor.ErrorMotor("entrada_invalida", "El identificador del carrusel no es válido.",
                               f"carrusel_id={carrusel_id!r}"[:300])
    marca = op.get("marca")
    if not isinstance(marca, dict):
        raise opciones_invalidas("falta opciones.marca (el kit de marca del carrusel)")
    ubicacion = op.get("ubicacion")
    if ubicacion is not None and not isinstance(ubicacion, dict):
        raise opciones_invalidas("ubicacion tiene que ser un objeto o null")
    esp = Espacio(raiz_datos(), ctx.entrada["marca_id"], carrusel_id)
    esp.preparar(marca, ubicacion)
    kit = Kit(ctx, esp)
    inicio = time.monotonic()
    try:
        ACCIONES[orden](ctx, esp, kit)
    except motor.ErrorMotor:
        _guardar_datos(ctx, esp, kit, orden, tras_error=True)
        raise
    ctx.medir(orden, inicio)
    _guardar_datos(ctx, esp, kit, orden, tras_error=False)


def _guardar_datos(ctx, esp: Espacio, kit: Kit, orden: str, tras_error: bool) -> None:
    ctx.progreso(0.95, "leyendo el carrusel")
    datos = {"orden": orden, "codigo_kit": kit.codigo, "salida": kit.salida[-MAX_SALIDA:]}
    try:
        datos["estado_carrusel"] = estado_carrusel(esp)
    except Exception:  # noqa: BLE001 - tras un error, sin estado legible se devuelve lo demás
        if not tras_error:
            raise
    ctx.datos.update(datos)
    _DATOS_TRAS_ERROR.update(datos)


def main(argv: list[str] | None = None) -> int:
    rc = motor.ejecutar("carrusel", trabajo, argv)
    if rc != 0 and _DATOS_TRAS_ERROR:
        # El contrato pide `datos` también tras un error (la app enseña el carrusel tal como quedó).
        parser = argparse.ArgumentParser(add_help=False)
        parser.add_argument("--entrada", required=True)
        carpeta = Path(parser.parse_known_args(argv)[0].entrada).resolve().parent
        resultado = json.loads((carpeta / motor.NOMBRE_RESULTADO).read_text(encoding="utf-8"))
        resultado["datos"] = dict(_DATOS_TRAS_ERROR)
        motor.escribir_resultado(carpeta, resultado)
    return rc


if __name__ == "__main__":
    sys.exit(main())
