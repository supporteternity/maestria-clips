// B5 · mac/medir.sh: con la app abierta o sin la carpeta de datos sale con 0 sin lanzar node. curl y node son falsos.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';

const MEDIR = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'medir.sh');

let base: string;
let raiz: string;
let falsos: string;
let marca: string;

function falso(nombre: string, cuerpo: string) {
  const f = path.join(falsos, nombre);
  writeFileSync(f, `#!/bin/sh\n${cuerpo}\n`);
  chmodSync(f, 0o755);
  return f;
}

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), 'mclips-medir-sh-'));
  raiz = path.join(base, 'Maestria Content');
  falsos = path.join(base, 'bin');
  marca = path.join(base, 'node-lanzado');
  mkdirSync(path.join(raiz, 'datos'), { recursive: true });
  mkdirSync(path.join(raiz, 'app'), { recursive: true });
  mkdirSync(falsos);
  falso('curl', "printf '000'");
  falso('node', `echo "$@" > '${marca}'`);
});

function medir(env: Record<string, string> = {}) {
  return spawnSync('/bin/zsh', [MEDIR], {
    encoding: 'utf8',
    env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: base, MCLIPS_RAIZ: raiz, MCLIPS_NODE: path.join(falsos, 'node'), ...env },
  });
}

describe('mac/medir.sh', () => {
  it('con la app abierta sale con 0 y no lanza node', () => {
    falso('curl', "printf '200'");
    const r = medir();
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/app está abierta/);
    expect(existsSync(marca)).toBe(false);
  });

  it('sin la carpeta de datos sale con 0, no lanza node y no la crea', () => {
    const r = medir({ MCLIPS_DATOS: path.join(base, 'Disco externo', 'datos') });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/No encuentro la carpeta de datos/);
    expect(existsSync(marca)).toBe(false);
    expect(existsSync(path.join(base, 'Disco externo'))).toBe(false);
  });

  it('con .mclips-datos apuntando a una carpeta que no está, tampoco mide', () => {
    writeFileSync(path.join(raiz, '.mclips-datos'), path.join(base, 'no-esta') + '\n');
    expect(medir().status).toBe(0);
    expect(existsSync(marca)).toBe(false);
  });

  it('con la app cerrada y datos, lanza el script de una pasada con el node del plist', () => {
    const r = medir();
    expect(r.status).toBe(0);
    expect(readFileSync(marca, 'utf8').trim()).toBe(path.join(raiz, 'app', 'scripts', 'medir-una-vez.mjs'));
  });

  it('vacía el log si pasa de 1 MB', () => {
    const log = path.join(base, 'Library', 'Logs', 'MaestriaClips', 'medir.log');
    mkdirSync(path.dirname(log), { recursive: true });
    writeFileSync(log, Buffer.alloc(1_048_577, 97));
    medir();
    expect(statSync(log).size).toBe(0);
  });
});
