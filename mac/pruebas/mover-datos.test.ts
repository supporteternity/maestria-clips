// B7 · regla 21: mac/mover-datos.sh copia la carpeta de datos a otro disco, la comprueba y no borra el original.
// curl se sustituye por un guion que dice si «la app» responde; sqlite3 y ditto son los del sistema.
import { spawnSync, execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';

const MAC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOVER = path.join(MAC, 'mover-datos.sh');
const LANZAR = path.join(MAC, 'lanzar.sh');

let base: string;
let raiz: string;
let falsos: string;
let destino: string;

function curlFalso(codigo: string) {
  const f = path.join(falsos, 'curl');
  writeFileSync(f, `#!/bin/sh\nprintf '${codigo}'\n`);
  chmodSync(f, 0o755);
}

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), 'mclips-mover-'));
  raiz = path.join(base, 'Maestria Content');
  falsos = path.join(base, 'bin');
  destino = path.join(base, 'Disco externo', 'datos-maestria');
  mkdirSync(path.join(raiz, 'datos', 'versiones'), { recursive: true });
  mkdirSync(path.join(raiz, 'app'), { recursive: true });
  writeFileSync(path.join(raiz, 'app', 'package.json'), '{}');
  execFileSync('/usr/bin/sqlite3', [path.join(raiz, 'datos', 'maestria.db'), 'CREATE TABLE t (x); INSERT INTO t VALUES (1);']);
  writeFileSync(path.join(raiz, 'datos', 'versiones', 'v.mp4'), Buffer.alloc(4096, 7));
  mkdirSync(falsos);
  curlFalso('000');
});

function mover(args: string[], env: Record<string, string> = {}) {
  return spawnSync('/bin/zsh', [MOVER, ...args], {
    encoding: 'utf8',
    input: '',
    env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: base, TMPDIR: base, MCLIPS_RAIZ: raiz, ...env },
  });
}

describe('mac/mover-datos.sh', () => {
  it('con la app encendida se niega y no copia nada', () => {
    curlFalso('200');
    const r = mover([destino]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/app está encendida/);
    expect(existsSync(destino)).toBe(false);
    expect(existsSync(path.join(raiz, '.mclips-datos'))).toBe(false);
  });

  it('--simular solo dice lo que haría', () => {
    const r = mover([destino, '--simular']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('SIMULACIÓN');
    expect(r.stdout).toContain(destino);
    expect(existsSync(destino)).toBe(false);
    expect(existsSync(path.join(raiz, '.mclips-datos'))).toBe(false);
  });

  it('copia, comprueba la base y los archivos, guarda la ruta nueva y deja el original', () => {
    const r = mover([destino]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(readFileSync(path.join(destino, 'versiones', 'v.mp4'))).toEqual(Buffer.alloc(4096, 7));
    expect(execFileSync('/usr/bin/sqlite3', [path.join(destino, 'maestria.db'), 'SELECT x FROM t'], { encoding: 'utf8' }).trim()).toBe('1');
    expect(readFileSync(path.join(raiz, '.mclips-datos'), 'utf8').trim()).toBe(destino);
    expect(existsSync(path.join(raiz, 'datos', 'versiones', 'v.mp4'))).toBe(true);
    expect(existsSync(path.join(raiz, 'datos', 'maestria.db'))).toBe(true);
    expect(r.stdout).toMatch(/original sigue en/);
    expect(r.stdout).toContain(path.join(raiz, 'datos'));
  });

  it('no escribe en un destino que ya tiene cosas, ni dentro de la carpeta de datos, ni en una ruta relativa', () => {
    mkdirSync(destino, { recursive: true });
    writeFileSync(path.join(destino, 'otra.txt'), 'x');
    expect(mover([destino]).status).toBe(2);
    expect(readdirSync(destino)).toEqual(['otra.txt']);
    expect(mover([path.join(raiz, 'datos', 'dentro')]).status).toBe(2);
    expect(mover(['relativa/datos']).status).toBe(2);
    expect(mover([]).status).toBe(2);
    expect(existsSync(path.join(raiz, '.mclips-datos'))).toBe(false);
  });

  it('si la base copiada no pasa la comprobación, no guarda la ruta nueva', () => {
    writeFileSync(path.join(raiz, 'datos', 'maestria.db'), 'esto no es una base sqlite');
    const r = mover([destino]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/comprobación/);
    expect(existsSync(path.join(raiz, '.mclips-datos'))).toBe(false);
  });

  it('lanzar.sh usa la carpeta de .mclips-datos si MCLIPS_DATOS no está puesta (y MCLIPS_DATOS manda)', () => {
    mkdirSync(destino, { recursive: true });
    writeFileSync(path.join(raiz, '.mclips-datos'), `${destino}\n`);
    const env = { PATH: `${falsos}:/usr/bin:/bin`, HOME: base, MCLIPS_RAIZ: raiz };
    const r = spawnSync('/bin/zsh', [LANZAR, '--simular'], { encoding: 'utf8', input: '', env });
    expect(r.stdout).toContain(`Carpeta de datos: ${destino}`);
    const manda = spawnSync('/bin/zsh', [LANZAR, '--simular'], { encoding: 'utf8', input: '', env: { ...env, MCLIPS_DATOS: '/otra' } });
    expect(manda.stdout).toContain('Carpeta de datos: /otra');
  });

  // Datos movidos a un disco que no está conectado (o carpeta renombrada): arrancar crearía una carpeta vacía y la app
  // empezaría de cero (parecería que se han perdido los datos), y actualizar seguiría sin copia de la base.
  for (const [nombre, script] of [['lanzar.sh', LANZAR], ['actualizar.sh', path.join(MAC, 'actualizar.sh')]] as const) {
    for (const args of [[], ['--simular']]) {
      it(`${nombre} ${args.join(' ')} se para si la carpeta de .mclips-datos no existe, sin crearla`, () => {
        writeFileSync(path.join(raiz, '.mclips-datos'), `${destino}\n`);
        // Sin simular, lanzar.sh antes mira que haya node y dependencias: se le dan unos de mentira.
        mkdirSync(path.join(raiz, 'app', 'node_modules'), { recursive: true });
        writeFileSync(path.join(falsos, 'node'), '#!/bin/sh\nexit 0\n');
        chmodSync(path.join(falsos, 'node'), 0o755);
        const r = spawnSync('/bin/zsh', [script, ...args], { encoding: 'utf8', input: '', env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: base, MCLIPS_RAIZ: raiz } });
        expect(r.status, r.stdout + r.stderr).toBe(1);
        expect(r.stdout).toContain(`No encuentro la carpeta de datos: ${destino}`);
        expect(r.stdout).toMatch(/conecta el disco/i);
        expect(existsSync(destino)).toBe(false);
      });
    }
  }
});
