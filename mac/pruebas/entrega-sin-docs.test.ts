// A8 · el paquete del cliente no lleva lo interno (docs/ con prompts, informes y rutas del equipo), ni en los archivos ni en
// la historia de git. Las entregas salen de la rama «entrega»: cada commit es el árbol de la rama de trabajo sin lo
// interno y su padre es la entrega anterior, así que el .bundle siguiente es avance rápido para el cliente.
// Todo en repos temporales creados aquí: nunca se toca el repo real.
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';

const MAC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.join(MAC, '..');
const EMPAQUETAR = path.join(MAC, 'empaquetar.sh');
const ACTUALIZAR = path.join(MAC, 'actualizar.sh');

let base: string;
let raiz: string;
let falsos: string;

const ENTORNO_GIT = { PATH: '/usr/bin:/bin', GIT_AUTHOR_NAME: 'p', GIT_AUTHOR_EMAIL: 'p@e', GIT_COMMITTER_NAME: 'p', GIT_COMMITTER_EMAIL: 'p@e' };
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('/usr/bin/git', args, { cwd, encoding: 'utf8', env: { ...ENTORNO_GIT, HOME: base } });
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
  return r.stdout.trim();
};
const gitSinFallar = (cwd: string, ...args: string[]) =>
  spawnSync('/usr/bin/git', args, { cwd, encoding: 'utf8', env: { ...ENTORNO_GIT, HOME: base } });
function correr(script: string, args: string[], cwdRaiz = raiz) {
  return spawnSync('/bin/zsh', [script, ...args], {
    encoding: 'utf8',
    env: { ...ENTORNO_GIT, PATH: `${falsos}:/usr/bin:/bin`, HOME: base, TMPDIR: base, MCLIPS_RAIZ: cwdRaiz },
  });
}
function escribir(dir: string, rel: string, texto: string) {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  writeFileSync(path.join(dir, rel), texto);
}

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), 'mclips-entrega-'));
  raiz = path.join(base, 'Maestria Content');
  falsos = path.join(base, 'bin');
  mkdirSync(raiz, { recursive: true });
  mkdirSync(falsos);
  // actualizar.sh pregunta con curl si la app está encendida: 000 = no contesta nadie.
  writeFileSync(path.join(falsos, 'curl'), '#!/bin/sh\nprintf 000\nexit 0\n');
  chmodSync(path.join(falsos, 'curl'), 0o755);
});

/** Repo del equipo: app, guías del cliente y docs internos (con rutas del equipo), en dos commits. */
function repoDelEquipo() {
  copyFileSync(path.join(REPO, '.gitignore'), path.join(raiz, '.gitignore'));
  escribir(raiz, 'mac/leeme.txt', 'versión 1\n');
  escribir(raiz, 'app/src/pantalla.ts', 'export const v = 1;\n');
  escribir(raiz, 'docs/INSTALAR.md', '# Instalar\n');
  escribir(raiz, 'docs/PRUEBA-VOICEOVER.md', '# VoiceOver\n');
  git(raiz, 'init', '-q', '-b', 'main');
  git(raiz, 'add', '-A');
  git(raiz, 'commit', '-qm', 'v1');
  escribir(raiz, 'docs/prompts/01-relevo.md', `relevo interno: abre ${raiz}/app\n`);
  escribir(raiz, 'docs/ESTADO.md', 'estado interno\n');
  // Herramientas internas del equipo (spec-kit y skills de Claude Code): tampoco van.
  escribir(raiz, 'specs/001/plan.md', 'plan interno\n');
  escribir(raiz, '.specify/memory/constitution.md', 'constitución\n');
  escribir(raiz, '.claude/skills/x/SKILL.md', 'skill interna\n');
  // Preparación del repo público: lleva los nombres reales de los clientes, así que tampoco va.
  escribir(raiz, 'mac/publico/anonimizar.py', 'nombres reales\n');
  git(raiz, 'add', '-A');
  git(raiz, 'commit', '-qm', 'docs internos');
}

/** Empaqueta en `base/<carpeta>` y devuelve la carpeta del cliente descomprimida del .zip y la ruta del .bundle. */
function empaquetar(carpeta: string) {
  const salida = path.join(base, carpeta);
  const r = correr(EMPAQUETAR, [salida]);
  expect(r.status, r.stdout + r.stderr).toBe(0);
  const archivos = readdirSync(salida);
  const zip = path.join(salida, archivos.find((f) => f.endsWith('.zip'))!);
  const bundle = path.join(salida, archivos.find((f) => f.endsWith('.bundle'))!);
  const fuera = path.join(base, `${carpeta}-cliente`);
  mkdirSync(fuera);
  expect(spawnSync('/usr/bin/ditto', ['-x', '-k', zip, fuera]).status).toBe(0);
  return { r, cliente: path.join(fuera, 'Maestria Clips'), bundle };
}

/** Todas las rutas de archivo que aparecen en algún commit de la historia del repo. */
function rutasEnLaHistoria(repo: string) {
  const salida = git(repo, 'log', '--all', '--format=', '--name-only');
  return new Set(salida.split('\n').filter(Boolean));
}

/** Archivos de texto de .git (config, reflogs, refs) que contienen `texto`. */
function archivosDeGitCon(dirGit: string, texto: string): string[] {
  const hallados: string[] = [];
  const recorrer = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = path.join(d, n);
      if (statSync(p).isDirectory()) { if (n !== 'objects') recorrer(p); continue; }
      if (readFileSync(p).includes(texto)) hallados.push(p);
    }
  };
  recorrer(dirGit);
  return hallados;
}

describe('mac/empaquetar.sh · sin docs/ interno (A8)', () => {
  it('el .zip no lleva docs/ interno en los archivos ni en la historia; sí las guías del cliente', () => {
    repoDelEquipo();
    const { cliente } = empaquetar('entrega');
    expect(existsSync(path.join(cliente, 'docs', 'ESTADO.md'))).toBe(false);
    expect(existsSync(path.join(cliente, 'docs', 'prompts'))).toBe(false);
    expect(readFileSync(path.join(cliente, 'docs', 'INSTALAR.md'), 'utf8')).toBe('# Instalar\n');
    expect(existsSync(path.join(cliente, 'docs', 'PRUEBA-VOICEOVER.md'))).toBe(true);
    expect(readFileSync(path.join(cliente, 'app', 'src', 'pantalla.ts'), 'utf8')).toBe('export const v = 1;\n');
    const rutas = rutasEnLaHistoria(cliente);
    expect([...rutas].filter((f) => f.startsWith('docs/')).sort()).toEqual(['docs/INSTALAR.md', 'docs/PRUEBA-VOICEOVER.md']);
    for (const interna of ['specs', '.specify', '.claude', 'mac/publico']) {
      expect(existsSync(path.join(cliente, interna)), `${interna}/ va en el .zip`).toBe(false);
      expect([...rutas].filter((f) => f.startsWith(`${interna}/`)), `${interna}/ en la historia del .zip`).toEqual([]);
    }
    // Ningún commit de la rama de trabajo viaja (su historia sí tuvo docs/ interno).
    expect(gitSinFallar(cliente, 'cat-file', '-e', git(raiz, 'rev-parse', 'main')).status).not.toBe(0);
    expect(git(cliente, 'branch', '-a', '--format=%(refname)')).toBe('refs/heads/main');
    expect(git(cliente, 'status', '--porcelain')).toBe('');
  });

  it('el .zip no lleva la ruta de la carpeta del equipo en .git (ni el reflog del clon ni la config)', () => {
    repoDelEquipo();
    const { cliente } = empaquetar('entrega');
    expect(archivosDeGitCon(path.join(cliente, '.git'), raiz)).toEqual([]);
    expect(gitSinFallar(cliente, 'log', '--all', '-p').stdout).not.toContain(raiz);
  });

  it('el .bundle tiene «main» y su historia no lleva docs/ interno', () => {
    repoDelEquipo();
    const { bundle } = empaquetar('entrega');
    const desdeBundle = path.join(base, 'desde-bundle');
    git(base, 'clone', '-q', bundle, desdeBundle);
    expect(git(desdeBundle, 'ls-remote', '--heads', bundle)).toMatch(/\trefs\/heads\/main$/);
    const rutas = [...rutasEnLaHistoria(desdeBundle)];
    expect(rutas.filter((f) => f.startsWith('docs/')).sort()).toEqual(['docs/INSTALAR.md', 'docs/PRUEBA-VOICEOVER.md']);
    expect(rutas.filter((f) => /^(specs|\.specify|\.claude|mac\/publico)\//.test(f)), 'herramientas internas en la historia del .bundle').toEqual([]);
  });

  it('la entrega siguiente es avance rápido: actualizar.sh del cliente la aplica con el .bundle', () => {
    repoDelEquipo();
    const primera = empaquetar('entrega-1');
    const e1 = git(raiz, 'rev-parse', 'entrega');
    // El equipo sigue trabajando: cambia la app y los docs internos.
    escribir(raiz, 'app/src/pantalla.ts', 'export const v = 2;\n');
    escribir(raiz, 'docs/ESTADO.md', 'más estado interno\n');
    git(raiz, 'commit', '-qam', 'v2');
    const segunda = empaquetar('entrega-2');
    expect(segunda.r.stdout).not.toMatch(/primera entrega/i);
    const e2 = git(raiz, 'rev-parse', 'entrega');
    expect(e2).not.toBe(e1);
    expect(git(raiz, 'rev-parse', `${e2}^`)).toBe(e1);
    // El cliente deja el .bundle nuevo en mac/ y actualiza.
    copyFileSync(segunda.bundle, path.join(primera.cliente, 'mac', path.basename(segunda.bundle)));
    const r = correr(ACTUALIZAR, [], primera.cliente);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(git(primera.cliente, 'rev-parse', 'HEAD')).toBe(e2);
    expect(readFileSync(path.join(primera.cliente, 'app', 'src', 'pantalla.ts'), 'utf8')).toBe('export const v = 2;\n');
    expect(existsSync(path.join(primera.cliente, 'docs', 'ESTADO.md'))).toBe(false);
  }, 30_000); // L11: dos empaquetados y actualizar.sh reales; con el Mac cargado pasaban de 5 s

  it('si solo cambian los docs internos, no hay commit de entrega nuevo', () => {
    repoDelEquipo();
    empaquetar('entrega-1');
    const e1 = git(raiz, 'rev-parse', 'entrega');
    escribir(raiz, 'docs/ESTADO.md', 'otra nota interna\n');
    git(raiz, 'commit', '-qam', 'solo docs');
    const { r } = empaquetar('entrega-2');
    expect(git(raiz, 'rev-parse', 'entrega')).toBe(e1);
    expect(r.stdout).toMatch(/sin cambios para el cliente/i);
  }, 30_000); // L11: dos empaquetados reales

  it('la primera entrega avisa: un cliente con un paquete anterior no puede actualizar con este .bundle', () => {
    repoDelEquipo();
    const { r } = empaquetar('entrega');
    expect(r.stdout).toMatch(/primera entrega/i);
    expect(r.stdout).toMatch(/\.zip/);
  });

  it('--simular no crea nada: ni paquetes ni la rama «entrega»', () => {
    repoDelEquipo();
    const salida = path.join(base, 'entrega');
    const r = correr(EMPAQUETAR, ['--simular', salida]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/docs/);
    expect(existsSync(salida)).toBe(false);
    expect(gitSinFallar(raiz, 'rev-parse', '--verify', '-q', 'refs/heads/entrega').status).not.toBe(0);
  });
});

// Revisión independiente (13-dic): una ruta mal escrita en la lista no quitaba nada y el script seguía como si nada.
describe('mac/empaquetar.sh · la lista de lo que no va falla cerrada (A8)', () => {
  /** empaquetar.sh copiado junto a una lista propia (el script lee la lista de su misma carpeta). */
  function conLista(lista: string) {
    const dir = path.join(base, 'mac-prueba');
    mkdirSync(dir);
    copyFileSync(EMPAQUETAR, path.join(dir, 'empaquetar.sh'));
    writeFileSync(path.join(dir, 'entrega-excluir.txt'), lista);
    return path.join(dir, 'empaquetar.sh');
  }

  for (const mala of ['Docs', 'docs/*', 'doc']) {
    it(`una ruta que no existe en la rama («${mala}») para el empaquetado sin crear nada`, () => {
      repoDelEquipo();
      const salida = path.join(base, 'salida');
      const r = correr(conLista(`${mala}\nspecs\n`), [salida]);
      expect(r.status, r.stdout + r.stderr).not.toBe(0);
      expect(r.stdout + r.stderr).toContain(mala);
      expect(existsSync(salida) ? readdirSync(salida) : []).toEqual([]);
      expect(gitSinFallar(raiz, 'rev-parse', '-q', '--verify', 'refs/heads/entrega').status).not.toBe(0);
    });
  }

  it('los espacios del principio de una línea no cuelan docs/', () => {
    repoDelEquipo();
    const salida = path.join(base, 'salida');
    const r = correr(conLista('  docs\n!docs/INSTALAR.md\n'), [salida]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const entrega = git(raiz, 'ls-tree', '-r', '--name-only', 'entrega');
    expect(entrega.split('\n').filter((f) => f.startsWith('docs/'))).toEqual(['docs/INSTALAR.md']);
  });
});

// 22-dic: los estilos del equipo van solo en el .zip (--estilos): nunca en git, ni en el .bundle, ni en la rama entrega.
describe('mac/empaquetar.sh · --estilos solo en el .zip', () => {
  function carpetaDeEstilos(n = 2) {
    const dir = path.join(base, 'estilos');
    for (let i = 1; i <= n; i++) escribir(dir, `estilo-${i}/estilo.json`, `{"nombre":"e${i}"}\n`);
    return dir;
  }

  it('el .zip trae estilos-incluidos, la copia queda limpia en git y ni el .bundle ni la rama entrega los llevan', () => {
    repoDelEquipo();
    const salida = path.join(base, 'entrega');
    const r = correr(EMPAQUETAR, ['--estilos', carpetaDeEstilos(), salida]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/estilos incluidos en el \.zip: 2 /);
    const archivos = readdirSync(salida);
    const fuera = path.join(base, 'cliente');
    mkdirSync(fuera);
    expect(spawnSync('/usr/bin/ditto', ['-x', '-k', path.join(salida, archivos.find((f) => f.endsWith('.zip'))!), fuera]).status).toBe(0);
    const cliente = path.join(fuera, 'Maestria Clips');
    expect(existsSync(path.join(cliente, 'estilos-incluidos/estilo-2/estilo.json'))).toBe(true);
    expect(git(cliente, 'status', '--porcelain')).toBe('');
    expect(git(raiz, 'ls-tree', '-r', '--name-only', 'entrega')).not.toContain('estilos-incluidos');
    const delBundle = path.join(base, 'del-bundle');
    git(base, 'clone', '-q', path.join(salida, archivos.find((f) => f.endsWith('.bundle'))!), delBundle);
    expect(existsSync(path.join(delBundle, 'estilos-incluidos'))).toBe(false);
  });

  it('una carpeta sin ningún estilo.json para sin crear nada', () => {
    repoDelEquipo();
    const vacia = path.join(base, 'vacia');
    mkdirSync(path.join(vacia, 'sin-ficha'), { recursive: true });
    const salida = path.join(base, 'salida');
    const r = correr(EMPAQUETAR, ['--estilos', vacia, salida]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/No se ha creado nada/);
    expect(existsSync(salida)).toBe(false);
    expect(gitSinFallar(raiz, 'rev-parse', '-q', '--verify', 'refs/heads/entrega').status).not.toBe(0);
  });

  it('si la .gitignore de la rama no ignora estilos-incluidos/, no saca ni .zip ni .bundle', () => {
    repoDelEquipo();
    writeFileSync(path.join(raiz, '.gitignore'), readFileSync(path.join(raiz, '.gitignore'), 'utf8').replace('estilos-incluidos/\n', ''));
    git(raiz, 'commit', '-qam', 'sin la regla');
    const salida = path.join(base, 'salida');
    const r = correr(EMPAQUETAR, ['--estilos', carpetaDeEstilos(1), salida]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/no ignora estilos-incluidos/);
    expect(readdirSync(salida)).toEqual([]);
  });
});
