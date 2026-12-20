// F10 · scripts de Windows (windows/*.ps1 y los .cmd de doble clic). En este Mac no hay PowerShell (ni se instala):
// se comprueban estáticamente (cabecera, modo estricto, sin rutas de macOS, datos en %LOCALAPPDATA%, sin claves, copia
// antes de actualizar, .cmd con CRLF, la misma lista de requisitos que la app, paréntesis y llaves cuadrados) y se ejecuta
// de verdad copia-base.cjs (con el better-sqlite3 de la app, si está). Sin probar en un PC real (decisión del dueño).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WINDOWS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(WINDOWS, '..');
const leer = (f: string) => readFileSync(path.join(WINDOWS, f), 'utf8');
const SCRIPTS = ['comun.ps1', 'instalar.ps1', 'lanzar.ps1', 'actualizar.ps1'];
const PRINCIPALES = ['instalar.ps1', 'lanzar.ps1', 'actualizar.ps1'];
const CMD: Record<string, string> = {
  'Instalar Maestria Clips.cmd': 'instalar.ps1',
  'Abrir Maestria Clips.cmd': 'lanzar.ps1',
  'Actualizar Maestria Clips.cmd': 'actualizar.ps1',
};
const SIN_PROBAR = 'Sin probar en un PC real (decisión del dueño)';
const SIN_PROBAR_ASCII = 'Sin probar en un PC real (decision del duenio)';

// Quita comentarios y el contenido de las cadenas de un .ps1 (deja '' y ""), para mirar solo el código.
function soloCodigo(texto: string): string {
  let fuera = '';
  let i = 0;
  while (i < texto.length) {
    const c = texto[i];
    if (c === '#') {
      while (i < texto.length && texto[i] !== '\n') i++;
    } else if (c === "'") {
      i++;
      while (i < texto.length) {
        if (texto[i] === "'" && texto[i + 1] === "'") { i += 2; continue; }
        if (texto[i] === "'") break;
        i++;
      }
      i++;
      fuera += "''";
    } else if (c === '"') {
      // Dentro de "…" puede haber $( … ) con cadenas de comillas simples: se salta hasta la " que cierra.
      i++;
      let nivel = 0;
      while (i < texto.length) {
        if (texto[i] === '`') { i += 2; continue; }
        if (texto[i] === '$' && texto[i + 1] === '(') { nivel++; i += 2; continue; }
        if (nivel > 0 && texto[i] === ')') { nivel--; i++; continue; }
        if (nivel > 0 && texto[i] === "'") { i++; while (i < texto.length && texto[i] !== "'") i++; i++; continue; }
        if (nivel === 0 && texto[i] === '"') break;
        i++;
      }
      i++;
      fuera += '""';
    } else if (c === '`') {
      fuera += texto.slice(i, i + 2);
      i += 2;
    } else {
      fuera += c;
      i++;
    }
  }
  return fuera;
}

describe('windows/*.ps1: forma', () => {
  for (const f of SCRIPTS) {
    it(`${f}: UTF-8 con BOM (PowerShell 5.1 lee sin BOM como ANSI) y CRLF`, () => {
      const bytes = readFileSync(path.join(WINDOWS, f));
      expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      expect(bytes.toString('utf8').replace(/\r\n/g, '')).not.toContain('\n');
    });

    it(`${f}: cabecera «sin probar», StrictMode Latest y Stop antes de cualquier otra cosa`, () => {
      const texto = leer(f);
      expect(texto.split('\r\n').slice(0, 3).join('\n')).toContain(SIN_PROBAR);
      const codigo = soloCodigo(texto).split('\r\n').map((l) => l.trim()).filter(Boolean);
      const sinParam = codigo.filter((l) => !/^\[CmdletBinding\(\)\]$|^param\(/.test(l));
      expect(sinParam[0]).toBe('Set-StrictMode -Version Latest');
      expect(sinParam[1]).toBe("$ErrorActionPreference = ''");
      expect(texto).toContain("$ErrorActionPreference = 'Stop'");
    });

    it(`${f}: paréntesis, llaves y corchetes cuadrados (fuera de cadenas y comentarios)`, () => {
      const codigo = soloCodigo(leer(f));
      const pila: string[] = [];
      const pareja: Record<string, string> = { ')': '(', '}': '{', ']': '[' };
      codigo.split('\r\n').forEach((linea, n) => {
        for (const c of linea) {
          if ('({['.includes(c)) pila.push(c);
          else if (c in pareja) expect(pila.pop(), `${f}:${n + 1}: «${c}» sin abrir`).toBe(pareja[c]);
        }
      });
      expect(pila).toEqual([]);
    });

    it(`${f}: nada que solo exista en PowerShell 7 (&&, ||, ??, ?., ternario, $IsWindows…)`, () => {
      const codigo = soloCodigo(leer(f));
      for (const malo of ['&&', '||', '??', '?.', '$IsWindows', '-AdditionalChildPath', '-AsHashtable', '-Parallel', 'ForEach-Object -Parallel']) {
        expect(codigo, malo).not.toContain(malo);
      }
      expect(codigo).not.toMatch(/\)\s*\?\s*[^\s]+\s*:/); // (cond) ? a : b
    });

    it(`${f}: sin nada de macOS`, () => {
      const texto = leer(f);
      for (const malo of ['/Users', '~/Library', '.command', 'pbcopy', 'osascript', 'launchctl', 'xcode', 'ditto', '/bin/', 'zsh', 'brew ', 'Homebrew', 'sqlite3 ']) {
        expect(texto, malo).not.toContain(malo);
      }
      expect(texto).not.toMatch(/(^|\s)security\s/m);
      expect(texto).not.toMatch(/(^|[\s;(])open\s/m);
    });

    it(`${f}: nunca pide ni guarda claves, contraseñas ni tokens`, () => {
      const texto = leer(f);
      for (const malo of ['AsSecureString', 'ConvertFrom-SecureString', 'ConvertTo-SecureString', 'cmdkey', 'CredentialManager', 'Get-Credential',
        'SetEnvironmentVariable', 'Set-Content', 'Add-Content', 'Out-File', 'Export-Clixml']) {
        expect(texto, malo).not.toContain(malo);
      }
      expect(soloCodigo(texto)).not.toMatch(/\$\w*(clave|token|password|contrase|secret|api_?key)\w*\s*=/i);
      // Read-Host solo para sí/no.
      for (const m of texto.matchAll(/Read-Host ['"]([^'"]*)['"]/g)) expect(m[1]).toMatch(/\(s\/n\)|\(S\/n\)/);
    });

    it(`${f}: ninguna orden de git que fuerce o suba nada`, () => {
      const texto = leer(f);
      for (const malo of ["'--hard'", "'--force'", "'rebase'", '-f origin']) expect(texto, malo).not.toContain(malo);
      // El único «push» es el stash con nombre de la vuelta atrás (como mac/actualizar.sh): nunca un git push.
      expect(texto.replaceAll("'stash', 'push'", '')).not.toContain("'push'");
    });
  }

  it('cada función que se usa está definida en el script, en comun.ps1 o es de PowerShell', () => {
    const propias = new Set<string>();
    for (const f of SCRIPTS) for (const m of leer(f).matchAll(/^\s*function ([\w-]+)/gm)) propias.add(m[1]);
    const dePowerShell = new Set(['Get-Command', 'Get-Content', 'Get-ChildItem', 'Get-Item', 'Get-Date', 'Test-Path', 'Start-Transcript',
      'Stop-Transcript', 'Start-Process', 'Start-Sleep', 'Start-Job', 'Invoke-WebRequest', 'Invoke-RestMethod', 'Invoke-Expression',
      'Remove-Item', 'New-Item', 'Move-Item', 'Write-Host', 'Split-Path', 'Join-Path', 'Out-Host', 'Out-Null', 'Select-Object', 'Select-String',
      'Where-Object', 'ForEach-Object', 'Sort-Object', 'New-Object', 'Push-Location', 'Pop-Location', 'Set-StrictMode', 'Read-Host']);
    for (const f of SCRIPTS) {
      for (const m of soloCodigo(leer(f)).matchAll(/\b([A-Z][a-z]+-[A-Z]\w+)\b/g)) {
        expect(propias.has(m[1]) || dePowerShell.has(m[1]), `${f}: ${m[1]} no está definida`).toBe(true);
      }
    }
  });

  it('los tres scripts principales cargan comun.ps1 de su misma carpeta', () => {
    for (const f of PRINCIPALES) expect(leer(f)).toContain(". (Join-Path $PSScriptRoot 'comun.ps1')");
  });
});

describe('datos y registros en %LOCALAPPDATA%', () => {
  it('comun.ps1 pone la carpeta propia en %LOCALAPPDATA%\\MaestriaClips con datos y registros dentro', () => {
    const comun = leer('comun.ps1');
    expect(comun).toContain("$Script:CarpetaUsuario = Join-Path $env:LOCALAPPDATA 'MaestriaClips'");
    expect(comun).toContain("Join-Path $Script:CarpetaUsuario 'datos'");
    expect(comun).toContain("$Script:Registros = Join-Path $Script:CarpetaUsuario 'registros'");
    // MCLIPS_DATOS manda y luego .mclips-datos (regla 21, igual que en Mac).
    expect(comun.indexOf('if ($env:MCLIPS_DATOS)')).toBeLessThan(comun.indexOf("'.mclips-datos'"));
  });

  it('los tres usan Get-CarpetaDatos y dejan registro; lanzar.ps1 le pasa los datos y el Python a la app', () => {
    for (const f of PRINCIPALES) {
      expect(leer(f)).toContain('Get-CarpetaDatos');
      expect(leer(f)).toMatch(/Start-Registro '\w+'/);
    }
    const lanzar = leer('lanzar.ps1');
    expect(lanzar).toContain('$env:MCLIPS_DATOS = Get-CarpetaDatos');
    expect(lanzar).toContain('$env:MCLIPS_PYTHON = $py');
  });

  // Auditoría 20-dic §6.9, como mac/lanzar.sh y mac/actualizar.sh (3cdc6d8b): datos movidos a un disco sin conectar no
  // se crean vacíos (la app empezaría de cero) ni se actualiza sin copia de la base.
  it('lanzar.ps1 y actualizar.ps1 se paran si la carpeta de .mclips-datos no existe, antes de usarla (y también al simular)', () => {
    const comun = leer('comun.ps1');
    const guarda = comun.slice(comun.indexOf('function Assert-CarpetaDatos'));
    expect(guarda).toContain('Test-Path -LiteralPath $datos -PathType Container');
    expect(guarda).toContain('No encuentro la carpeta de datos');
    expect(guarda).toContain('conecta el disco');
    expect(guarda.slice(0, guarda.indexOf('\r\n}'))).toContain('exit 1');
    for (const [f, uso] of [['lanzar.ps1', '$env:MCLIPS_DATOS = Get-CarpetaDatos'], ['actualizar.ps1', '$Datos = Get-CarpetaDatos']]) {
      const texto = leer(f);
      expect(texto.indexOf('Assert-CarpetaDatos'), f).toBeGreaterThan(-1);
      expect(texto.indexOf('Assert-CarpetaDatos'), f).toBeLessThan(texto.indexOf(uso));
      // Fuera de cualquier bloque (sin sangría): se para también con -Simular.
      expect(texto, f).toMatch(/\r\nAssert-CarpetaDatos\r\n/);
    }
  });

  it('lanzar.ps1: next start solo en 127.0.0.1, puerto 4317 por defecto (como mac/lanzar.sh) y abre el navegador', () => {
    const lanzar = leer('lanzar.ps1');
    expect(lanzar).toContain("@('next', 'start', '--hostname', '127.0.0.1', '--port', \"$Puerto\")");
    expect(lanzar).toContain('Start-Process $Url');
    expect(leer('comun.ps1')).toContain("else { '4317' }");
    expect(readFileSync(path.join(REPO, 'mac', 'lanzar.sh'), 'utf8')).toContain('PUERTO="${MCLIPS_PUERTO:-4317}"');
  });
});

describe('actualizar.ps1', () => {
  const texto = leer('actualizar.ps1');
  it('copia la base (y lo instalado) antes de bajar la versión nueva, instalar dependencias o compilar', () => {
    const copiaBase = texto.indexOf("'copia-base.cjs'");
    const copiaInstalado = texto.indexOf("'robocopy.exe'");
    expect(copiaBase).toBeGreaterThan(0);
    expect(copiaInstalado).toBeGreaterThan(copiaBase);
    for (const despues of ["'pull'", "'npm.cmd'", "@('next', 'build')"]) expect(texto.indexOf(despues), despues).toBeGreaterThan(copiaInstalado);
    // Si la copia falla, se para.
    expect(texto).toMatch(/No se pudo copiar la base\. No actualizo para no arriesgar tus datos\.'; exit 1/);
  });
  it('C7-3: precalienta la versión de HyperFrames del comun.ps1 nuevo y su navegador, y sin red solo avisa', () => {
    expect(texto).toContain("Join-Path $PSScriptRoot 'comun.ps1') -Pattern \"VersionHyperframes = '([^']+)'\"");
    expect(texto).toContain(`@('--yes', "hyperframes@$hfNueva", '--version')`);
    expect(texto).toContain(`@('--yes', "hyperframes@$hfNueva", 'browser', 'ensure')`);
    expect(texto.indexOf('hyperframes@$hfNueva')).toBeLessThan(texto.indexOf("@('next', 'build')"));
    expect(texto).toMatch(/no se pudo dejar HyperFrames \$hfNueva preparado/);
  });
  it('no actualiza con la app encendida ni con cambios locales; solo avance rápido; vuelve atrás con reset --keep', () => {
    expect(texto).toContain('Test-PuertoOcupado $Puerto');
    expect(texto).toContain("@('status', '--porcelain')");
    expect(texto).toContain("'--ff-only'");
    expect(texto).toContain("@('reset', '-q', '--keep', $Antes)");
  });
});

describe('lanzadores .cmd de doble clic', () => {
  for (const [cmd, ps1] of Object.entries(CMD)) {
    it(`${cmd}: CRLF, solo ASCII, «sin probar» y llama a powershell -ExecutionPolicy Bypass -File con ${ps1} junto al .cmd`, () => {
      const bytes = readFileSync(path.join(WINDOWS, cmd));
      const texto = bytes.toString('latin1');
      expect([...bytes].every((b) => b < 0x80), 'solo ASCII (cmd.exe no lee UTF-8 de serie)').toBe(true);
      expect(texto.replace(/\r\n/g, '')).not.toContain('\n');
      expect(texto.endsWith('\r\n')).toBe(true);
      expect(texto).toContain(SIN_PROBAR_ASCII);
      expect(texto.split('\r\n')[0]).toBe('@echo off');
      expect(texto).toContain(`powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0${ps1}" %*`);
      expect(existsSync(path.join(WINDOWS, ps1))).toBe(true);
      expect(texto).toContain('exit /b %ESTADO%');
    });
  }
  it('.gitattributes guarda .cmd y .ps1 tal cual (sin convertir los fines de línea)', () => {
    const attr = leer('.gitattributes');
    expect(attr).toMatch(/^\*\.cmd -text$/m);
    expect(attr).toMatch(/^\*\.ps1 -text$/m);
  });
  it('LEEME.md dice que está sin probar en un PC real', () => {
    expect(leer('LEEME.md')).toContain(SIN_PROBAR);
  });
});

describe('requisitos: la misma lista que la app y que Mac', () => {
  const requisitosApp = readFileSync(path.join(REPO, 'app', 'src', 'lib', 'requisitos.ts'), 'utf8');
  const instalarMac = readFileSync(path.join(REPO, 'mac', 'instalar.sh'), 'utf8');
  const comun = leer('comun.ps1');

  it('comun.ps1 tiene cada IdRequisito de app/src/lib/requisitos.ts, y solo añade node, git, exiftool y yunet', () => {
    const union = /export type IdRequisito = ([^;]+);/.exec(requisitosApp)?.[1] ?? '';
    const deLaApp = [...union.matchAll(/"(\w+)"/g)].map((m) => m[1]);
    expect(deLaApp.length).toBeGreaterThanOrEqual(8);
    const deWindows = [...comun.matchAll(/@\{ Id = '(\w+)'/g)].map((m) => m[1]);
    expect(new Set(deWindows).size).toBe(deWindows.length);
    for (const id of deLaApp) expect(deWindows, id).toContain(id);
    const extra = deWindows.filter((id) => !deLaApp.includes(id)).sort();
    expect(extra).toEqual(['exiftool', 'git', 'node', 'yunet']);
  });

  it('cada requisito dice cómo instalarlo y ninguno lo instala con winget/choco sin preguntar', () => {
    const bloques = comun.split('@{ Id = ').slice(1);
    for (const b of bloques) expect(b, b.slice(0, 20)).toMatch(/ComoInstalar = /);
    for (const f of SCRIPTS) {
      const codigo = soloCodigo(leer(f));
      expect(codigo, f).not.toMatch(/\b(winget|choco|scoop)\b/);
      expect(leer(f), f).not.toMatch(/Invoke-Programa '(winget|choco|scoop)/);
    }
  });

  it('las mismas versiones y modelos que la app y mac/instalar.sh', () => {
    const v = /VERSION_HYPERFRAMES = "([^"]+)"/.exec(requisitosApp)?.[1];
    expect(comun).toContain(`$Script:VersionHyperframes = '${v}'`);
    expect(instalarMac).toContain(`HYPERFRAMES_VERSION="${v}"`);
    const modelo = /MODELO_WHISPER = "([^"]+)"/.exec(requisitosApp)?.[1];
    expect(comun).toContain(`$Script:ModeloWhisper = '${modelo}'`);
    expect(comun).toContain(`$Script:NodeMinimo = '${/NODE_MINIMO="([^"]+)"/.exec(instalarMac)?.[1]}'`);
    expect(comun).toContain(`$Script:YuNet = '${/YUNET="([^"]+)"/.exec(instalarMac)?.[1]}'`);
    const paquetes = JSON.parse(/PAQUETES_PYTHON = (\[[^\]]+\])/.exec(requisitosApp)?.[1] ?? '[]') as string[];
    expect(comun).toContain(`import ${paquetes.join(', ')}`);
  });
});

describe('empaquetado', () => {
  it('windows/ va al cliente: mac/entrega-excluir.txt no lo quita', () => {
    const lineas = readFileSync(path.join(REPO, 'mac', 'entrega-excluir.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    for (const l of lineas) expect(l.startsWith('!') || !('windows'.startsWith(l) || l.startsWith('windows')), l).toBe(true);
    expect(readFileSync(path.join(REPO, 'mac', 'empaquetar.sh'), 'utf8')).toContain('«Actualizar Maestria Clips.cmd»');
  });
  it('todos los archivos de windows/ (salvo las pruebas) están en la lista conocida', () => {
    const archivos = readdirSync(WINDOWS).filter((f) => f !== 'pruebas').sort();
    expect(archivos).toEqual(['.gitattributes', 'Abrir Maestria Clips.cmd', 'Actualizar Maestria Clips.cmd', 'Instalar Maestria Clips.cmd',
      'LEEME.md', 'actualizar.ps1', 'comun.ps1', 'copia-base.cjs', 'instalar.ps1', 'lanzar.ps1']);
  });
});

// copia-base.cjs sí se ejecuta: con el better-sqlite3 de app/node_modules (si no está, se salta).
const APP = path.join(REPO, 'app');
let hayBetterSqlite = false;
try {
  createRequire(path.join(APP, 'package.json')).resolve('better-sqlite3');
  hayBetterSqlite = true;
} catch {
  hayBetterSqlite = false;
}

describe.skipIf(!hayBetterSqlite)('copia-base.cjs (de verdad, con better-sqlite3)', () => {
  const COPIA = path.join(WINDOWS, 'copia-base.cjs');
  const Database = hayBetterSqlite ? createRequire(path.join(APP, 'package.json'))('better-sqlite3') : null;
  const correr = (...args: string[]) => spawnSync(process.execPath, [COPIA, ...args], { encoding: 'utf8' });

  it('copia también lo que solo está en el WAL y comprueba la copia', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mclips-copia-win-'));
    const origen = path.join(dir, 'maestria.db');
    const db = new Database(origen);
    db.pragma('journal_mode = WAL');
    db.pragma('wal_autocheckpoint = 0');
    db.exec("CREATE TABLE t (x TEXT); INSERT INTO t VALUES ('dato de la persona')");
    const destino = path.join(dir, 'copias', "maestria-20261215-120000 o'brien.db");
    const r = correr(APP, origen, destino);
    db.close();
    expect(r.status, r.stderr).toBe(0);
    const copia = new Database(destino, { readonly: true });
    expect(copia.prepare('SELECT x FROM t').all()).toEqual([{ x: 'dato de la persona' }]);
    copia.close();
  });

  it('no pisa una copia que ya existe ni sigue sin base', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mclips-copia-win-'));
    const destino = path.join(dir, 'ya.db');
    writeFileSync(destino, 'NO TOCAR');
    expect(correr(APP, path.join(dir, 'maestria.db'), destino).status).not.toBe(0);
    expect(readFileSync(destino, 'utf8')).toBe('NO TOCAR');
    expect(correr(APP, path.join(dir, 'no-existe.db'), path.join(dir, 'otra.db')).status).not.toBe(0);
    expect(existsSync(path.join(dir, 'otra.db'))).toBe(false);
  });
});
