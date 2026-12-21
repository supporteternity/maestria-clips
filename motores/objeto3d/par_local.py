"""S1-6: ¿la conexión TCP a 127.0.0.1 viene de un proceso del mismo usuario del Mac?

El servidor MCP de Blender (servidor_mcp.py) acepta `execute_code`: cualquiera que llegue al puerto ejecuta Python como
el dueño. Sus clientes (la app, `uvx mcp-for-blender` de Claude Code) no se pueden cambiar para mandar un token, así que se
mira de quién es el otro extremo: `lsof -a -u <mi uid>` lista solo los sockets de procesos del dueño, y el del cliente
es el que tiene como puerto local el puerto remoto de la conexión. Si no sale, o lsof falla, se rechaza.
"""
from __future__ import annotations

import os
import subprocess
import sys


def hay_cliente_propio(salida_lsof: str, puerto_cliente: int, pid_propio: int) -> bool:
    """En la salida de `lsof -Fpn`, ¿algún proceso distinto de este tiene un socket con puerto local `puerto_cliente`?"""
    pid = None
    for linea in salida_lsof.splitlines():
        if linea.startswith("p"):
            pid = int(linea[1:]) if linea[1:].isdigit() else None
        elif linea.startswith("n") and pid is not None and pid != pid_propio:
            local = linea[1:].split("->", 1)[0]
            if local.rsplit(":", 1)[-1] == str(puerto_cliente):
                return True
    return False


def es_del_mismo_usuario(cliente) -> bool:
    if sys.platform == "win32":
        return True  # shortcut: en Windows no hay lsof; si el equipo es compartido, pasar a un socket con ACL
    try:
        puerto = int(cliente.getpeername()[1])
        r = subprocess.run(["/usr/sbin/lsof" if os.path.exists("/usr/sbin/lsof") else "lsof", "-nP", "-a", "-u", str(os.getuid()),
                            f"-iTCP@127.0.0.1:{puerto}", "-sTCP:ESTABLISHED", "-Fpn"],
                           capture_output=True, text=True, timeout=5)
    except (OSError, ValueError, subprocess.SubprocessError):
        return False
    return hay_cliente_propio(r.stdout, puerto, os.getpid())
