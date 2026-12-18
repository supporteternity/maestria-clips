"""S1-6 (auditoría 17-dic): el servidor MCP de Blender sin ventana (127.0.0.1:9876, con execute_code) solo atiende
conexiones de procesos del mismo usuario del Mac. Antes, otro usuario del equipo podía ejecutar Python como el dueño."""
from __future__ import annotations

import socket
import subprocess
import sys

import pytest

sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[1]))
import par_local  # noqa: E402


def test_un_cliente_del_mismo_usuario_se_acepta():
    if sys.platform == "win32":
        pytest.skip("en Windows no se comprueba (sin lsof)")
    escucha = socket.socket()
    escucha.bind(("127.0.0.1", 0))
    escucha.listen(1)
    puerto = escucha.getsockname()[1]
    otro = subprocess.Popen([sys.executable, "-c", f"import socket, time; c = socket.create_connection(('127.0.0.1', {puerto})); time.sleep(5)"])
    try:
        cliente, _ = escucha.accept()
        assert par_local.es_del_mismo_usuario(cliente)
        cliente.close()
    finally:
        otro.kill()
        escucha.close()


def test_lo_que_no_es_de_un_proceso_propio_se_rechaza():
    """Con -u <mi uid>, lsof solo lista procesos del dueño: si el puerto del cliente no sale (o solo sale en este mismo
    proceso, el lado del servidor), es de otro usuario."""
    salida_servidor = "p100\nf4\nn127.0.0.1:9876->127.0.0.1:50000\n"
    assert not par_local.hay_cliente_propio(salida_servidor, 50000, pid_propio=100)
    assert not par_local.hay_cliente_propio("", 50000, pid_propio=100)
    propia = salida_servidor + "p200\nf3\nn127.0.0.1:50000->127.0.0.1:9876\n"
    assert par_local.hay_cliente_propio(propia, 50000, pid_propio=100)
    assert not par_local.hay_cliente_propio(propia.replace("50000->", "50001->"), 50000, pid_propio=100)


def test_si_lsof_falla_se_rechaza(monkeypatch):
    def roto(*a, **k):
        raise OSError("sin lsof")
    monkeypatch.setattr(par_local.subprocess, "run", roto)
    monkeypatch.setattr(par_local.sys, "platform", "darwin")

    class Falso:
        def getpeername(self):
            return ("127.0.0.1", 50000)
    assert not par_local.es_del_mismo_usuario(Falso())
