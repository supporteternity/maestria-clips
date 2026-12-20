// mac/«Instalar Maestria Clips.command» y mac/«Abrir Maestria Clips.command»: se abren con doble clic en el Finder
// (Terminal los ejecuta). Solo se prueban con --simular, que pasan tal cual a instalar.sh y lanzar.sh.
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';

const MAC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INSTALAR = path.join(MAC, 'Instalar Maestria Clips.command');
const ABRIR = path.join(MAC, 'Abrir Maestria Clips.command');
const ACTUALIZAR = path.join(MAC, 'Actualizar Maestria Clips.command');

let raiz: string;
let falsos: string;
let registro: string;

beforeEach(() => {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'mclips-command-')));
  raiz = path.join(base, 'Maestria Clips');
  falsos = path.join(base, 'bin');
  registro = path.join(base, 'registro.txt');
  for (const d of ['datos', 'app', 'cli']) mkdirSync(path.join(raiz, d), { recursive: true });
  writeFileSync(path.join(raiz, 'app', 'package.json'), '{}');
  writeFileSync(path.join(raiz, 'cli', 'package.json'), '{}');
  writeFileSync(registro, '');
  mkdirSync(falsos);
  for (const p of ['brew', 'npm', 'git', 'curl', 'open']) {
    writeFileSync(path.join(falsos, p), `#!/bin/sh\necho "${p} $*" >> "${registro}"\nexit 0\n`);
    chmodSync(path.join(falsos, p), 0o755);
  }
  // Copia de mac/ (con sus .command) dentro de la raíz falsa: así se prueba que encuentran los scripts a su lado.
  cpSync(MAC, path.join(raiz, 'mac'), { recursive: true, filter: (f) => !f.includes(`${path.sep}pruebas`) });
});

function correr(comando: string, args: string[]) {
  return spawnSync(path.join(raiz, 'mac', path.basename(comando)), args, {
    encoding: 'utf8',
    input: '\n',
    env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz) },
  });
}

describe('archivos .command', () => {
  for (const c of [INSTALAR, ABRIR, ACTUALIZAR]) {
    it(`${path.basename(c)} existe y se puede abrir con doble clic (ejecutable, zsh)`, () => {
      expect(existsSync(c)).toBe(true);
      expect(statSync(c).mode & 0o111).not.toBe(0);
      expect(readFileSync(c, 'utf8').split('\n')[0]).toBe('#!/bin/zsh');
    });
  }

  it('«Instalar» lanza mac/instalar.sh de su misma carpeta (con --simular no instala nada)', () => {
    const r = correr(INSTALAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('Maestria Clips · instalación (Mac)');
    expect(r.stdout).toContain('SIMULACIÓN');
    expect(r.stdout).toContain(`Carpeta: ${raiz}`);
    expect(readFileSync(registro, 'utf8')).not.toMatch(/install|^curl/m);
  });

  it('«Abrir» lanza mac/lanzar.sh de su misma carpeta (con --simular no arranca nada)', () => {
    const r = correr(ABRIR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('Maestria Clips · lanzador (Mac)');
    expect(r.stdout).toContain('127.0.0.1');
    expect(readFileSync(registro, 'utf8')).toBe('');
  });

  it('«Instalar» sin Homebrew y contestando «n» a instalarlo aquí: deja la línea en el portapapeles y abre otra ventana de Terminal (M5)', () => {
    // Con Intro (sí) se lanza su instalador en esta misma ventana: mac/pruebas/sin-terminal.test.ts (B).
    chmodSync(path.join(falsos, 'brew'), 0o644); // no ejecutable: como si no estuviera
    writeFileSync(path.join(falsos, 'pbcopy'), `#!/bin/sh\necho "pbcopy <$(cat)>" >> "${registro}"\n`);
    chmodSync(path.join(falsos, 'pbcopy'), 0o755);
    const r = spawnSync(path.join(raiz, 'mac', path.basename(INSTALAR)), [], {
      encoding: 'utf8',
      input: 'n\n',
      env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz), MCLIPS_PREFIJOS_BREW: path.join(path.dirname(raiz), 'nada') },
    });
    expect(r.status).toBe(3);
    const llamado = readFileSync(registro, 'utf8');
    expect(llamado).toContain('pbcopy </bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)">');
    expect(llamado).toMatch(/^open -a Terminal /m);
    expect(r.stdout).toMatch(/Cmd\+V/);
    expect(r.stdout).toMatch(/vuelve a abrir «Instalar Maestria Clips\.command»/);
    expect(llamado).not.toMatch(/^curl/m);
  });

  it('«Instalar» con --simular, sin Homebrew: no abre Terminal ni copia nada', () => {
    chmodSync(path.join(falsos, 'brew'), 0o644);
    const r = spawnSync(path.join(raiz, 'mac', path.basename(INSTALAR)), ['--simular'], {
      encoding: 'utf8',
      input: '\n',
      env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz), MCLIPS_PREFIJOS_BREW: path.join(path.dirname(raiz), 'nada') },
    });
    expect(readFileSync(registro, 'utf8')).toBe('');
    expect(r.stdout).toContain('Homebrew');
  });

  it('«Instalar» deja la ventana abierta al final para leer el resultado', () => {
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).toMatch(/Pulsa Intro para cerrar/);
  });

  it('respetan .mclips-datos (regla 21): «Abrir» usa la carpeta de datos movida', () => {
    const nueva = path.join(path.dirname(raiz), 'disco');
    mkdirSync(nueva);
    writeFileSync(path.join(raiz, '.mclips-datos'), `${nueva}\n`);
    expect(correr(ABRIR, ['--simular']).stdout).toContain(`Carpeta de datos: ${nueva}`);
  });

  it('«Actualizar» lanza mac/actualizar.sh de su misma carpeta (con --simular no baja ni instala nada) y deja la ventana abierta', () => {
    writeFileSync(path.join(raiz, 'datos', 'maestria.db'), 'BASE');
    const r = correr(ACTUALIZAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('Maestria Clips · actualización (Mac)');
    expect(r.stdout).toContain(`Carpeta: ${raiz}`);
    expect(r.stdout).toContain('copia de datos/maestria.db');
    expect(r.stdout).toMatch(/Pulsa Intro para cerrar/);
    expect(readFileSync(registro, 'utf8')).not.toMatch(/pull|fetch|install/);
    expect(existsSync(path.join(raiz, 'datos', 'copias'))).toBe(false);
  });

  it('«Actualizar» respeta .mclips-datos (regla 21): copiaría la base de la carpeta movida', () => {
    const nueva = path.join(path.dirname(raiz), 'disco');
    mkdirSync(nueva);
    writeFileSync(path.join(nueva, 'maestria.db'), 'BASE');
    writeFileSync(path.join(raiz, '.mclips-datos'), `${nueva}\n`);
    expect(correr(ACTUALIZAR, ['--simular']).stdout).toContain(`copia de ${nueva}/maestria.db`);
  });
});
