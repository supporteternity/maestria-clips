// central/scripts/deno-todas.sh: pasa `deno test -A` en cada función que tenga pruebas y falla si una falla
// (no necesita Supabase: usa un `deno` falso en el PATH).
import { describe, it, expect, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.resolve(__dirname, '../scripts/deno-todas.sh');
let dir: string;
let funciones: string;
let registro: string;

function funcion(nombre: string, prueba: string | null) {
  const d = path.join(funciones, nombre);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'index.ts'), '');
  if (prueba) fs.writeFileSync(path.join(d, prueba), '');
}

function correr(fallaEn = '') {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  // deno falso: apunta la carpeta y sale con 1 si es la que debe fallar.
  fs.writeFileSync(
    path.join(bin, 'deno'),
    `#!/usr/bin/env bash\necho "$(basename "$PWD") $*" >> "${registro}"\n[ "$(basename "$PWD")" = "${fallaEn}" ] && exit 1\nexit 0\n`,
    { mode: 0o755 },
  );
  return spawnSync('bash', [SCRIPT], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MCLIPS_FUNCIONES_DIR: funciones },
    encoding: 'utf8',
  });
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deno-todas-'));
  funciones = path.join(dir, 'functions');
  registro = path.join(dir, 'registro');
  funcion('mcp', 'nucleo_test.ts');
  funcion('metricas-hora', 'leer.test.ts');
  funcion('sin-pruebas', null);
});

describe('deno-todas.sh', () => {
  it('pasa deno test -A en cada función con pruebas (las dos formas de nombre) y se salta las que no tienen', () => {
    const r = correr();
    expect(r.status, r.stderr).toBe(0);
    const lineas = fs.readFileSync(registro, 'utf8').trim().split('\n').sort();
    expect(lineas).toEqual(['mcp test -A', 'metricas-hora test -A']);
  });

  it('si una función falla, sigue con las demás y sale con error diciendo cuál', () => {
    const r = correr('mcp');
    expect(r.status).not.toBe(0);
    expect(fs.readFileSync(registro, 'utf8')).toContain('metricas-hora test -A');
    expect(r.stdout + r.stderr).toContain('mcp');
  });
});
