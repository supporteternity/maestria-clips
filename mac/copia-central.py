#!/usr/bin/env python3
"""Copia de seguridad diaria del central de Supabase, solo lectura. La copia lleva correos y contraseñas cifradas: nunca a git.

  python3 mac/copia-central.py --proyecto REF              hace la copia de hoy (si ya está, no hace nada)
  python3 mac/copia-central.py --proyecto REF --instalar   la deja automática, una al día (LaunchAgent)
  python3 mac/copia-central.py --quitar                    apaga la automática (las copias se quedan)

Necesita la CLI de Supabase con la sesión iniciada (`supabase login`). Carpeta: ~/MaestriaClips-copias-supabase
(o MCLIPS_COPIAS). Se guardan las 30 últimas. Cómo recuperar: LEEME.md dentro de esa carpeta.
"""
import argparse
import datetime
import json
import os
import pathlib
import plistlib
import re
import shutil
import subprocess
import sys

CUANTAS = 30
DIAS_PARA_AVISAR = 2
ETIQUETA = "com.maestriaclips.copia-central"
# Sesiones y pasos de entrada a medias: caducan y son secretos. auth.schema_migrations es de Supabase.
FUERA = {"auth." + t for t in ("sessions", "refresh_tokens", "mfa_amr_claims", "schema_migrations", "one_time_tokens", "flow_state", "audit_log_entries")}
DIA = re.compile(r"^\d{4}-\d{2}-\d{2}$")

TABLAS = """select n.nspname s, c.relname t, (select json_agg(a.attname order by a.attnum) from pg_attribute a
  where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped and a.attgenerated='') cols
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and not c.relispartition
  and (n.nspname in ('public','auth') or (n.nspname, c.relname) in (('storage','buckets'),('cron','job'))) order by 1,2"""

CONTADORES = """do $$ declare r record; begin for r in select a.attrelid::regclass t, a.attname c, pg_get_serial_sequence(a.attrelid::regclass::text, a.attname) s
  from pg_attribute a join pg_class k on k.oid=a.attrelid where k.relnamespace='public'::regnamespace and k.relkind='r' and a.attnum>0 and not a.attisdropped loop
  if r.s is not null then execute format('select setval(%L, greatest((select coalesce(max(%I),0) from %s),1))', r.s, r.c, r.t); end if; end loop; end $$;"""

LEEME = """# Copias del Supabase de Maestria Clips

Llevan correos y la contraseña cifrada de las cuentas: no las compartas ni las subas a GitHub.
Cada carpeta es un día. Se guardan las {cuantas} últimas. El registro está en `registro.log`.

**Recuperar todo en un proyecto nuevo de Supabase**
1. Crea el proyecto y prepáralo desde la app: aplica las migraciones, sube las funciones y crea los secretos de
   `nombres-de-secretos.json`. (Las migraciones de ese día están también en `migraciones/`.)
2. Sin crear ninguna cuenta, ejecuta `restaurar.sql` en el editor SQL. Se niega si el proyecto ya tiene personas.
3. Conecta la app al proyecto nuevo. Todos vuelven a iniciar sesión, con su contraseña de siempre.

**No incluye:** sesiones abiertas, el valor de los secretos, los archivos de Storage ni los ajustes del panel
(correo SMTP, Site URL y Redirect URL).
"""


def consulta(ref, sql, cwd):
    r = subprocess.run(["supabase", "db", "query", "--remote=" + ref, "--read-only", "--output", "json", sql], capture_output=True, text=True, cwd=str(cwd), timeout=300, stdin=subprocess.DEVNULL)
    if r.returncode:
        raise RuntimeError("Supabase no ha respondido bien: " + (r.stderr.strip()[-400:] or "sin detalle"))
    # La CLI da la lista tal cual o, si la lanza un agente de IA, dentro de { boundary, rows }.
    v = json.loads(r.stdout)
    return v["rows"] if isinstance(v, dict) else v


def ident(s):
    return '"' + s.replace('"', '""') + '"'


def restaurar_sql(tablas, datos):
    sql = ["-- Solo para un proyecto NUEVO con las migraciones ya aplicadas. Se para si ya hay personas.", "begin;",
           "do $$ begin if exists (select 1 from public.persona) then raise exception 'Este proyecto ya tiene datos: no se restaura encima'; end if; end $$;",
           "set local session_replication_role = replica;"]
    for x in tablas:
        if x["s"] not in ("auth", "public"):
            continue
        f = datos[x["s"] + "." + x["t"]]
        t, cols = ident(x["s"]) + "." + ident(x["t"]), ", ".join(map(ident, x["cols"]))
        if x["s"] == "public":
            sql.append("delete from %s;" % t)
        if f["n"]:
            marca = "copia"
            while "$%s$" % marca in f["filas"]:  # un texto de la base no puede cerrar la cita
                marca += "x"
            sql.append("insert into {t} ({c}) overriding system value select {c} from json_populate_recordset(null::{t}, ${m}${f}${m}$);".format(t=t, c=cols, m=marca, f=f["filas"]))
    return "\n".join(sql + [CONTADORES, "commit;", ""])


def copiar(ref, dest):
    """Escribe la copia en `dest` y devuelve {tabla: filas}."""
    tablas = [x for x in consulta(ref, TABLAS, dest) if x["s"] + "." + x["t"] not in FUERA]
    if not any(x["s"] == "public" and x["t"] == "persona" for x in tablas):
        raise RuntimeError("Falta la tabla de personas: no parece el central de Maestria Clips.")
    # Una sola sentencia = una sola foto. Las filas viajan como texto para no perder precisión en los números.
    datos = {f["tabla"]: f for f in consulta(ref, " union all ".join(
        "select '{s}.{t}' tabla, count(*)::int n, coalesce(json_agg(x),'[]')::text filas from {qs}.{qt} x".format(s=x["s"], t=x["t"], qs=ident(x["s"]), qt=ident(x["t"])) for x in tablas), dest)}
    (dest / "datos").mkdir()
    for x in tablas:
        k = x["s"] + "." + x["t"]
        if len(json.loads(datos[k]["filas"])) != datos[k]["n"]:
            raise RuntimeError("La tabla %s ha llegado incompleta." % k)
        (dest / "datos" / (k + ".json")).write_text(datos[k]["filas"])
    (dest / "migraciones").mkdir()
    for m in consulta(ref, "select version, name, array_to_string(statements, E';\\n') sql from supabase_migrations.schema_migrations order by 1", dest):
        nombre = re.sub(r"[^\w-]", "_", "%s_%s" % (m["version"], m["name"]))
        (dest / "migraciones" / (nombre + ".sql")).write_text((m["sql"] or "") + "\n")
    (dest / "nombres-de-secretos.json").write_text(json.dumps([s["name"] for s in consulta(ref, "select name from vault.secrets order by 1", dest)]))
    (dest / "restaurar.sql").write_text(restaurar_sql(tablas, datos))
    n = {k: f["n"] for k, f in datos.items()}
    n["storage.objects (sin copiar)"] = consulta(ref, "select count(*)::int n from storage.objects", dest)[0]["n"]
    (dest / "recuento.json").write_text(json.dumps(n, indent=1))
    return n


def copias(raiz):
    return sorted(p for p in raiz.iterdir() if p.is_dir() and DIA.match(p.name))


def personas(copia):
    try:
        return json.loads((copia / "recuento.json").read_text())["public.persona"]
    except (OSError, ValueError, KeyError):
        return 0


def avisar(raiz, texto):
    """Notificación de macOS, como mucho una al día."""
    print("AVISO: " + texto, flush=True)
    marca, hoy = raiz / ".avisado", datetime.date.today().isoformat()
    if marca.exists() and marca.read_text() == hoy:
        return
    marca.write_text(hoy)
    subprocess.run(["osascript", "-e", "on run a", "-e", 'display notification (item 1 of a) with title "Maestria Clips"', "-e", "end run", texto], check=False, capture_output=True)


def copia_de_hoy(ref, raiz):
    hoy = datetime.date.today()
    final = raiz / hoy.isoformat()
    if final.exists():
        return 0
    antes = copias(raiz)
    temporal = raiz / ".en-curso"
    shutil.rmtree(str(temporal), ignore_errors=True)
    temporal.mkdir()
    try:
        n = copiar(ref, temporal)
        shutil.rmtree(str(temporal / "supabase"), ignore_errors=True)  # restos de la CLI
        temporal.rename(final)
    except Exception as e:
        shutil.rmtree(str(temporal), ignore_errors=True)
        print("%s · no se ha podido copiar: %s" % (datetime.datetime.now().isoformat(" ", "minutes"), e), flush=True)
        if not antes or (hoy - datetime.date.fromisoformat(antes[-1].name)).days >= DIAS_PARA_AVISAR:
            avisar(raiz, "Llevas días sin copia de seguridad de Supabase. Mira registro.log en " + raiz.name + ".")
        return 1
    print("%s · copia hecha: %d filas" % (datetime.datetime.now().isoformat(" ", "minutes"), sum(n.values())), flush=True)
    # Si la base se ha quedado sin personas, las copias buenas no se borran nunca solas.
    if n["public.persona"] == 0 and any(personas(c) for c in antes):
        avisar(raiz, "Supabase no tiene ninguna persona y antes sí. No se borra ninguna copia antigua.")
        return 0
    if n["storage.objects (sin copiar)"]:
        avisar(raiz, "Supabase tiene archivos en Storage que esta copia no guarda.")
    for vieja in copias(raiz)[:-CUANTAS]:
        shutil.rmtree(str(vieja))
    return 0


def ruta_plist():
    return pathlib.Path.home() / "Library" / "LaunchAgents" / (ETIQUETA + ".plist")


def descargar_agente():
    subprocess.run(["launchctl", "bootout", "gui/%d/%s" % (os.getuid(), ETIQUETA)], capture_output=True)


def instalar(ref, raiz):
    supabase = shutil.which("supabase")
    if not supabase:
        sys.exit("Falta la CLI de Supabase (brew install supabase/tap/supabase) con la sesión iniciada (supabase login).")
    # Se copia junto a las copias: sigue funcionando aunque el repositorio se mueva o cambie de versión.
    propio = raiz / "copiar.py"
    if pathlib.Path(__file__).resolve() != propio.resolve():
        shutil.copyfile(__file__, str(propio))
    (raiz / "LEEME.md").write_text(LEEME.format(cuantas=CUANTAS))
    registro = str(raiz / "registro.log")
    plist = ruta_plist()
    plist.parent.mkdir(parents=True, exist_ok=True)
    # Cada hora mira si falta la de hoy: así no se pierde el día aunque el Mac estuviera apagado o sin red.
    plist.write_bytes(plistlib.dumps({
        "Label": ETIQUETA,
        "ProgramArguments": [sys.executable, str(propio), "--proyecto", ref],
        "EnvironmentVariables": {"MCLIPS_COPIAS": str(raiz), "PATH": os.path.dirname(supabase) + ":/usr/bin:/bin:/usr/sbin:/sbin"},
        "StartInterval": 3600, "RunAtLoad": True, "ProcessType": "Background", "Umask": 0o077,
        "StandardOutPath": registro, "StandardErrorPath": registro,
    }))
    descargar_agente()
    r = subprocess.run(["launchctl", "bootstrap", "gui/%d" % os.getuid(), str(plist)], capture_output=True, text=True)
    if r.returncode:
        sys.exit("No se ha podido activar: " + r.stderr.strip())
    print("Copia diaria activada. Carpeta: %s" % raiz)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--proyecto", help="referencia del proyecto de Supabase (20 letras)")
    p.add_argument("--instalar", action="store_true")
    p.add_argument("--quitar", action="store_true")
    a = p.parse_args()
    if a.quitar:
        descargar_agente()
        if ruta_plist().exists():
            ruta_plist().unlink()
        print("Copia diaria apagada. Las copias siguen en su carpeta.")
        return 0
    if not a.proyecto or not re.match(r"^[a-z0-9]{20}$", a.proyecto):
        p.error("falta --proyecto con la referencia del proyecto (20 letras o números)")
    os.umask(0o077)
    raiz = pathlib.Path(os.environ.get("MCLIPS_COPIAS") or pathlib.Path.home() / "MaestriaClips-copias-supabase")
    raiz.mkdir(parents=True, exist_ok=True)
    raiz.chmod(0o700)
    if a.instalar:
        instalar(a.proyecto, raiz)
        return 0
    return copia_de_hoy(a.proyecto, raiz)


if __name__ == "__main__":
    sys.exit(main())
