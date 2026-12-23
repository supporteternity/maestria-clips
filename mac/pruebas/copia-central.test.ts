// mac/copia-central.py: la copia diaria del central con una CLI de Supabase, launchctl y osascript falsos (nada sale a la red).
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';

const GUION = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'copia-central.py');
const REF = 'abcdefghijklmnopqrst';
let base: string;
let falsos: string;
let copias: string;

function falso(nombre: string, cuerpo: string) {
  const f = path.join(falsos, nombre);
  writeFileSync(f, cuerpo);
  chmodSync(f, 0o755);
}
/** CLI falsa: contesta a cada consulta del guion y apunta sus argumentos. */
function supabase(personas: object[], recuento = personas.length, deAgente = false) {
  falso('supabase', `#!/usr/bin/env python3
import json, sys
open(${JSON.stringify(path.join(base, 'llamadas'))}, 'a').write(' '.join(sys.argv[1:6]) + '\\n')
q = sys.argv[-1]
if 'pg_class' in q: r = [{'s': 'public', 't': 'persona', 'cols': ['id', 'nombre']}, {'s': 'auth', 't': 'sessions', 'cols': ['id']}]
elif 'json_agg(x)' in q:
    assert 'sessions' not in q
    r = [{'tabla': 'public.persona', 'n': ${recuento}, 'filas': ${JSON.stringify(JSON.stringify(personas))}}]
elif 'schema_migrations' in q: r = [{'version': '1', 'name': 'uno', 'sql': 'select 1'}]
elif 'vault' in q: r = [{'name': 'clave'}]
else: r = [{'n': 0}]
print(json.dumps(${deAgente ? "{'boundary': 'x', 'rows': r}" : 'r'}))
`);
}
const correr = (...args: string[]) => spawnSync('python3', [GUION, ...args], { encoding: 'utf8', env: { PATH: `${falsos}:${process.env.PATH}`, HOME: base, MCLIPS_COPIAS: copias } });
const dias = () => readdirSync(copias).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort();
const vieja = (dia: string, personas = 1) => {
  mkdirSync(path.join(copias, dia), { recursive: true });
  writeFileSync(path.join(copias, dia, 'recuento.json'), JSON.stringify({ 'public.persona': personas }));
};

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), 'mclips-copia-'));
  falsos = path.join(base, 'bin');
  copias = path.join(base, 'copias');
  mkdirSync(falsos);
  falso('osascript', `#!/bin/sh\necho x >> '${base}/avisos'\n`);
  falso('launchctl', `#!/bin/sh\necho "$@" >> '${base}/launchctl'\n`);
});

describe('mac/copia-central.py', () => {
  it('copia una vez al día, solo leyendo, y nadie más puede abrirla', () => {
    supabase([{ id: 1, nombre: 'Ana $copia$ x' }]);
    expect(correr('--proyecto', REF).status).toBe(0);
    const [hoy] = dias();
    const dir = path.join(copias, hoy);
    expect(JSON.parse(readFileSync(path.join(dir, 'datos/public.persona.json'), 'utf8'))).toEqual([{ id: 1, nombre: 'Ana $copia$ x' }]);
    expect(readFileSync(path.join(dir, 'migraciones/1_uno.sql'), 'utf8')).toContain('select 1');
    expect(readFileSync(path.join(dir, 'restaurar.sql'), 'utf8')).toContain('$copiax$[{"id":1');
    expect(statSync(copias).mode & 0o077).toBe(0);
    expect(statSync(path.join(dir, 'restaurar.sql')).mode & 0o077).toBe(0);
    const llamadas = readFileSync(path.join(base, 'llamadas'), 'utf8').trim().split('\n');
    for (const l of llamadas) expect(l).toBe(`db query --remote=${REF} --read-only --output`);
    expect(correr('--proyecto', REF).status).toBe(0);
    expect(readFileSync(path.join(base, 'llamadas'), 'utf8').trim().split('\n')).toHaveLength(llamadas.length);
  });

  it('vale también la respuesta con sobre que da la CLI a los agentes de IA', () => {
    supabase([{ id: 1 }], 1, true);
    expect(correr('--proyecto', REF).status).toBe(0);
    expect(dias()).toHaveLength(1);
  });

  it('guarda las 30 últimas; si la base aparece sin personas, no borra ninguna y avisa', () => {
    for (let d = 1; d <= 31; d++) vieja(`2020-01-${String(d).padStart(2, '0')}`);
    supabase([]);
    expect(correr('--proyecto', REF).status).toBe(0);
    expect(dias()).toHaveLength(32);
    expect(existsSync(path.join(base, 'avisos'))).toBe(true);
    spawnSync('rm', ['-r', path.join(copias, dias().at(-1)!)]);
    supabase([{ id: 1 }]);
    expect(correr('--proyecto', REF).status).toBe(0);
    expect(dias()).toHaveLength(30);
    expect(dias()[0]).toBe('2020-01-03');
  });

  it('si falla o llega incompleta no deja media copia ni toca las buenas, y avisa una vez al día', () => {
    vieja('2020-01-01');
    supabase([{ id: 1 }], 5);
    expect(correr('--proyecto', REF).status).toBe(1);
    falso('supabase', '#!/bin/sh\necho sin red >&2\nexit 1\n');
    const r = correr('--proyecto', REF);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('sin red');
    expect(dias()).toEqual(['2020-01-01']);
    expect(existsSync(path.join(copias, '.en-curso'))).toBe(false);
    expect(readFileSync(path.join(base, 'avisos'), 'utf8')).toBe('x\n');
  });

  it('--instalar la deja automática y --quitar la apaga sin borrar copias', () => {
    supabase([{ id: 1 }]);
    vieja('2020-01-01');
    expect(correr('--proyecto', REF, '--instalar').status).toBe(0);
    const plist = path.join(base, 'Library/LaunchAgents/com.maestriaclips.copia-central.plist');
    const xml = readFileSync(plist, 'utf8');
    expect(xml).toContain(path.join(copias, 'copiar.py'));
    expect(xml).toContain(REF);
    expect(existsSync(path.join(copias, 'LEEME.md'))).toBe(true);
    expect(correr('--quitar').status).toBe(0);
    expect(existsSync(plist)).toBe(false);
    expect(dias()).toEqual(['2020-01-01']);
  });

  it('sin un proyecto válido no hace nada', () => {
    expect(correr('--proyecto', '../x').status).toBe(2);
    expect(existsSync(copias)).toBe(false);
  });
});
