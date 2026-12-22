// docs/INSTALAR.md: la guía para el cliente. Dice cómo instalar, abrir y conectar el MCP a Claude Code, sin claves reales.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUIA = path.join(RAIZ, 'docs', 'INSTALAR.md');
const leer = () => readFileSync(GUIA, 'utf8');

describe('docs/INSTALAR.md', () => {
  it('existe', () => {
    expect(existsSync(GUIA)).toBe(true);
  });

  it('explica cómo instalar y abrir con doble clic (los .command que existen de verdad)', () => {
    const g = leer();
    for (const c of ['Instalar Maestria Clips.command', 'Abrir Maestria Clips.command', 'Actualizar Maestria Clips.command']) {
      expect(g).toContain(c);
      expect(existsSync(path.join(RAIZ, 'mac', c)), c).toBe(true);
    }
    expect(g).toContain('mac/instalar.sh --comprobar');
  });

  it('dice cómo conectar el MCP a Claude Code con claude mcp add, MCLIPS_CLAVE y cli/mcp.ts', () => {
    const g = leer();
    expect(g).toMatch(/claude mcp add [^\n]*maestria-clips[^\n]*-- node "[^"\n]*\/cli\/mcp\.ts"/);
    expect(g).toMatch(/-e MCLIPS_CLAVE=/);
    expect(g).toContain('claude mcp list');
    expect(existsSync(path.join(RAIZ, 'cli', 'mcp.ts'))).toBe(true);
  });

  it('dice dónde se crea la clave en la app (pantalla Sistema, «Claves de mclips y del MCP»)', () => {
    const g = leer();
    expect(g).toContain('Sistema');
    expect(g).toContain('Claves de mclips y del MCP');
    const textos = readFileSync(path.join(RAIZ, 'app', 'src', 'i18n', 'textos.ts'), 'utf8');
    expect(textos).toContain('"g.cla_titulo": "Claves de mclips y del MCP"');
  });

  it('no lleva ninguna clave real (las claves de la app empiezan por mclips_ y llevan 43 caracteres más)', () => {
    expect(leer()).not.toMatch(/mclips_[A-Za-z0-9_-]{20,}/);
  });

  it('explica qué hacer si falta Homebrew: la línea oficial, ya copiada, en otra ventana de Terminal, con la contraseña (M5)', () => {
    const g = leer();
    const m = g.match(/\n### Si te falta Homebrew\n([\s\S]*?)(?=\n##)/);
    expect(m, 'falta la sección «### Si te falta Homebrew»').not.toBeNull();
    const s = m![1];
    expect(s).toContain('/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"');
    expect(s).toMatch(/portapapeles/);
    expect(s).toMatch(/Cmd \+ V/);
    expect(s).toMatch(/contraseña/);
    expect(s).toContain('Instalar Maestria Clips.command');
    // B (11-dic): lo normal es instalarlo en la misma ventana con Intro; el portapapeles queda para el «no».
    expect(s).toMatch(/misma ventana/);
    expect(s).toMatch(/Pulsa Intro/);
  });

  it('tiene un paso «Conectar Claude»: instalar Claude Code (guía oficial), entrar con claude auth login y comprobarlo', () => {
    const g = leer();
    const m = g.match(/\n## \d+\. Conectar Claude\n([\s\S]*?)(?=\n## )/);
    expect(m, 'falta la sección «## … Conectar Claude»').not.toBeNull();
    const paso = m![1];
    expect(paso).toContain('https://docs.claude.com/en/docs/claude-code/setup');
    expect(paso).toContain('claude auth login');
    expect(paso).toContain('mac/instalar.sh --comprobar');
    // M5: el instalador ofrece instalarlo con el instalador oficial; la línea a mano también está.
    expect(paso).toContain('curl -fsSL https://claude.ai/install.sh | bash');
    expect(paso).toMatch(/Pulsa Intro para que lo instale/);
    // Va antes de abrir la app: sin Claude conectado, la app no deja seguir.
    expect(g.indexOf(m![0])).toBeLessThan(g.search(/\n## \d+\. Abrir la app/));
  });

  it('explica cómo instalar desde GitHub: clonar en ~/Maestria Clips, que no trae estilos y que Actualizar baja de GitHub', () => {
    const g = leer();
    const m = g.match(/\n### Si lo instalas desde GitHub\n([\s\S]*?)(?=\n## )/);
    expect(m, 'falta la sección «### Si lo instalas desde GitHub»').not.toBeNull();
    const paso = m![1];
    expect(paso).toContain('git clone https://github.com/supporteternity/maestria-clips.git ~/"Maestria Clips"');
    expect(paso).toContain('Instalar Maestria Clips.command');
    expect(paso).toMatch(/sin estilos/);
    expect(paso).toMatch(/Actualizar Maestria Clips\.command[^\n]*GitHub/);
    // Va antes del paso 1, como alternativa al .zip.
    expect(g.indexOf(m![0])).toBeLessThan(g.search(/\n## 1\. Instalar/));
  });
});
