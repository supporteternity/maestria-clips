// central/scripts/todas.sh (B5): todas las pruebas del central de una vez, bajo el candado y con db reset antes, entre
// archivos y después. No toca el Supabase local: `supabase`, `npx`, deno-todas.sh e historia1.sh son falsos.
import { describe, it, expect, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.resolve(__dirname, '../scripts/todas.sh');
const PRUEBAS_APP = path.resolve(__dirname, '../../app/pruebas/central');
const ARCHIVOS_APP = fs.readdirSync(PRUEBAS_APP).filter((f) => f.endsWith('.test.ts')).sort();

let dir: string;
let registro: string;

function escribir(nombre: string, cuerpo: string) {
  const ruta = path.join(dir, 'bin', nombre);
  fs.writeFileSync(ruta, `#!/usr/bin/env bash\n${cuerpo}`, { mode: 0o755 });
  return ruta;
}

interface Opciones {
  parado?: boolean; // el local estaba parado
  storageEn?: 'start' | 'reset'; // la primera vez falla con «supabase_storage_admin»
  fallaApp?: string; // archivo de app/pruebas/central que falla
  api?: string;
  sinModulos?: boolean; // falta app/node_modules
  fallaNpm?: boolean; // y npm ci falla
}

function correr(o: Opciones = {}) {
  fs.mkdirSync(path.join(dir, 'bin'), { recursive: true });
  if (o.parado) fs.writeFileSync(path.join(dir, 'parado'), '');
  if (o.storageEn) fs.writeFileSync(path.join(dir, `storage-${o.storageEn}`), '');
  const candado = path.join(dir, 'candado');
  // Cada llamada apunta lo que hizo y si el candado estaba tomado.
  const apuntar = `echo "$1 $( [ -d "${candado}" ] && echo '#candado')" >> "${registro}"`;
  escribir(
    'supabase',
    `apuntar() { ${apuntar}; }
apuntar "supabase $*"
case "$1" in
  status)
    [ -f "${dir}/parado" ] && exit 1
    if [ "\${2:-}" = "-o" ]; then echo 'API_URL="${o.api ?? 'http://127.0.0.1:54321'}"'; echo 'ANON_KEY="anon-falsa"'; echo 'SERVICE_ROLE_KEY="srv"'; fi
    exit 0 ;;
  start)
    if [ -f "${dir}/storage-start" ]; then rm "${dir}/storage-start"; echo 'failed to connect as "supabase_storage_admin"' >&2; exit 1; fi
    rm -f "${dir}/parado"; exit 0 ;;
  stop) exit 0 ;;
  db)
    if [ -f "${dir}/storage-reset" ]; then rm "${dir}/storage-reset"; echo 'password authentication failed for user "supabase_storage_admin"' >&2; exit 1; fi
    exit 0 ;;
esac
exit 0
`,
  );
  escribir(
    'npx',
    `apuntar() { ${apuntar}; }
apuntar "npx $(basename "$PWD") $* URL=\${MCLIPS_CENTRAL_URL:-} ANON=\${MCLIPS_CENTRAL_ANON:-}"
if [ "$(basename "$PWD")" = "central" ]; then echo "      Tests  212 passed (212)"; exit 0; fi
if [ "$3" = "pruebas/central/${o.fallaApp ?? '-'}" ]; then echo "      Tests  1 failed | 2 passed (3)"; exit 1; fi
echo "      Tests  3 passed | 1 skipped (4)"
`,
  );
  // La app de mentira (MCLIPS_TODAS_APP): con node_modules salvo que se pida lo contrario.
  fs.mkdirSync(path.join(dir, 'app', o.sinModulos ? '' : 'node_modules'), { recursive: true });
  escribir('npm', `apuntar() { ${apuntar}; }\napuntar "npm $(basename "$PWD") $*"\n${o.fallaNpm ? 'exit 1' : 'exit 0'}\n`);
  const deno = escribir('deno-todas', `apuntar() { ${apuntar}; }\napuntar deno-todas\necho "ok | 5 passed | 0 failed (1s)"\necho "ok | 4 passed | 0 failed | 1 ignored (1s)"\n`);
  const h1 = escribir(
    'historia1',
    `apuntar() { ${apuntar}; }\napuntar "historia1 DENTRO=\${MCLIPS_CANDADO_DENTRO:-}"\necho "      Tests  9 passed (9)"\n`,
  );
  const o2 = escribir(
    'oleada2',
    `apuntar() { ${apuntar}; }\napuntar "oleada2 DENTRO=\${MCLIPS_CANDADO_DENTRO:-}"\necho "      Tests  7 passed (7)"\n`,
  );
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`,
    MCLIPS_CANDADO: candado,
    MCLIPS_TODAS_DENO: deno,
    MCLIPS_TODAS_HISTORIA1: h1,
    MCLIPS_TODAS_OLEADA2: o2,
    MCLIPS_TODAS_PAUSA: '0',
    MCLIPS_TODAS_APP: path.join(dir, 'app'),
  };
  delete env.MCLIPS_CANDADO_DENTRO;
  delete env.MCLIPS_CENTRAL_URL;
  delete env.MCLIPS_CENTRAL_ANON;
  const r = spawnSync('bash', [SCRIPT], { env, encoding: 'utf8' });
  const lineas = fs.existsSync(registro) ? fs.readFileSync(registro, 'utf8').trim().split('\n') : [];
  return { ...r, lineas, salida: r.stdout + r.stderr };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'todas-'));
  registro = path.join(dir, 'registro');
});

describe('todas.sh', () => {
  it('con el local arrancado: todo bajo el candado, en orden, con db reset antes, entre archivos y después', () => {
    const r = correr();
    expect(r.status, r.salida).toBe(0);
    expect(r.lineas.every((l) => l.endsWith('#candado')), r.lineas.join('\n')).toBe(true);
    const pasos = r.lineas
      .map((l) => l.replace(/ #candado$/, ''))
      .filter((l) => !l.startsWith('supabase status'));
    const esperado = [
      'supabase db reset',
      'npx central vitest run URL= ANON=',
      ...ARCHIVOS_APP.flatMap((f) => ['supabase db reset', `npx app vitest run pruebas/central/${f} URL=http://127.0.0.1:54321 ANON=anon-falsa`]),
      'deno-todas',
      'historia1 DENTRO=1',
      // Auditoría 18-dic: la Historia 5 (MCP de punta a punta) con las funciones servidas.
      'oleada2 DENTRO=1',
      'supabase db reset',
    ];
    expect(pasos).toEqual(esperado);
    // No arranca ni para lo que ya estaba arrancado.
    expect(r.lineas.some((l) => /supabase (start|stop)/.test(l))).toBe(false);
  });

  it('al final resume las cifras de cada parte', () => {
    const r = correr();
    const n = ARCHIVOS_APP.length;
    expect(r.stdout).toMatch(/central \(vitest\): 212 pasan, 0 fallan, 0 se omiten/);
    expect(r.stdout).toContain(`app/pruebas/central (${n} archivos, uno a uno): ${3 * n} pasan, 0 fallan, ${n} se omiten`);
    expect(r.stdout).toMatch(/deno \(funciones\): 9 pasan, 0 fallan, 1 se omiten/);
    expect(r.stdout).toMatch(/historia1: 9 pasan, 0 fallan, 0 se omiten/);
    expect(r.stdout).toMatch(/oleada2 con funciones \(MCP\): 7 pasan, 0 fallan, 0 se omiten/);
    expect(r.stdout).toMatch(/Todo en verde/);
  });

  it('si un archivo de la app falla, sigue con los demás y sale con error diciendo cuál', () => {
    const malo = ARCHIVOS_APP[0];
    const r = correr({ fallaApp: malo });
    expect(r.status).not.toBe(0);
    expect(r.lineas.some((l) => l.startsWith(`npx app vitest run pruebas/central/${ARCHIVOS_APP.at(-1)}`))).toBe(true);
    expect(r.lineas.some((l) => l.startsWith('historia1'))).toBe(true);
    expect(r.stdout).toContain(malo);
    expect(r.stdout).toMatch(/Fallan/);
  });

  it('si el local estaba parado, lo arranca y lo para al terminar', () => {
    const r = correr({ parado: true });
    expect(r.status, r.salida).toBe(0);
    const ss = r.lineas.filter((l) => /supabase (start|stop)/.test(l)).map((l) => l.replace(/ #candado$/, ''));
    expect(ss).toEqual(['supabase start', 'supabase stop']);
    expect(r.lineas.at(-1)).toMatch(/^supabase stop/);
  });

  it('si el reset falla con supabase_storage_admin: stop --no-backup de este proyecto, start y otra vez', () => {
    const r = correr({ storageEn: 'reset' });
    expect(r.status, r.salida).toBe(0);
    const pasos = r.lineas.map((l) => l.replace(/ #candado$/, '')).filter((l) => l.startsWith('supabase') && !l.startsWith('supabase status'));
    expect(pasos.slice(0, 4)).toEqual(['supabase db reset', 'supabase stop --no-backup', 'supabase start', 'supabase db reset']);
  });

  it('si el start falla con supabase_storage_admin, también: stop --no-backup y start', () => {
    const r = correr({ parado: true, storageEn: 'start' });
    expect(r.status, r.salida).toBe(0);
    const pasos = r.lineas.map((l) => l.replace(/ #candado$/, '')).filter((l) => /supabase (start|stop)/.test(l));
    expect(pasos).toEqual(['supabase start', 'supabase stop --no-backup', 'supabase start', 'supabase stop']);
  });

  it('sin app/node_modules, primero npm ci en app/ (bajo el candado) y luego lo de siempre', () => {
    const r = correr({ sinModulos: true });
    expect(r.status, r.salida).toBe(0);
    const pasos = r.lineas.filter((l) => !l.startsWith('supabase status'));
    expect(pasos[0]).toBe('npm app ci #candado');
    expect(pasos[1]).toMatch(/^supabase db reset/);
  });

  it('con app/node_modules no llama a npm', () => {
    expect(correr().lineas.some((l) => l.startsWith('npm'))).toBe(false);
  });

  it('si falta app/node_modules y npm ci falla, para antes de tocar la base y dice la causa', () => {
    const r = correr({ sinModulos: true, fallaNpm: true });
    expect(r.status).not.toBe(0);
    expect(r.salida).toMatch(/app\/node_modules/);
    expect(r.salida).toMatch(/npm ci/);
    expect(r.lineas.some((l) => l.startsWith('supabase db') || l.startsWith('npx'))).toBe(false);
  });

  it('solo contra el local: con otra URL no corre las pruebas de la app', () => {
    const r = correr({ api: 'https://abc.supabase.co' });
    expect(r.status).not.toBe(0);
    expect(r.lineas.some((l) => l.startsWith('npx app'))).toBe(false);
  });
});
