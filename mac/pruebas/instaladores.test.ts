// Pruebas en seco de mac/instalar.sh y mac/actualizar.sh: SOLO en modo --simular.
// brew, npm, git y curl se sustituyen por guiones que solo apuntan con qué se les llamó.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';

const MAC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INSTALAR = path.join(MAC, 'instalar.sh');
const ACTUALIZAR = path.join(MAC, 'actualizar.sh');
const LANZAR = path.join(MAC, 'lanzar.sh');

let raiz: string;
let falsos: string;
let registro: string;

function listar(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((f) => `${f}:${statSync(path.join(dir, f)).isDirectory() ? 'd' : readFileSync(path.join(dir, f), 'utf8')}`)
    .sort();
}

beforeEach(() => {
  const base = mkdtempSync(path.join(tmpdir(), 'mclips-instalador-'));
  raiz = path.join(base, 'Maestria Content');
  falsos = path.join(base, 'bin');
  registro = path.join(base, 'registro.txt');
  mkdirSync(path.join(raiz, 'datos'), { recursive: true });
  mkdirSync(path.join(raiz, 'app'), { recursive: true });
  mkdirSync(path.join(raiz, 'cli'), { recursive: true });
  writeFileSync(path.join(raiz, 'datos', 'maestria.db'), 'BASE DE DATOS DE LA PERSONA');
  writeFileSync(path.join(raiz, 'app', 'package.json'), '{}');
  writeFileSync(path.join(raiz, 'cli', 'package.json'), '{}');
  writeFileSync(registro, '');
  mkdirSync(falsos);
  for (const p of ['brew', 'npm', 'git', 'curl']) {
    const f = path.join(falsos, p);
    writeFileSync(f, `#!/bin/sh\necho "${p} $*" >> "${registro}"\nexit 0\n`);
    chmodSync(f, 0o755);
  }
});

function correr(script: string, args: string[]) {
  return spawnSync('/bin/zsh', [script, ...args], {
    encoding: 'utf8',
    input: '',
    env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz), TMPDIR: path.dirname(raiz), MCLIPS_RAIZ: raiz },
  });
}

describe('mac/instalar.sh --simular', () => {
  it('termina bien, dice que es una simulación y enseña lo que instalaría', () => {
    const r = correr(INSTALAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('SIMULACIÓN');
    // En el PATH de la prueba no hay ffmpeg, node, whisper-cli, yt-dlp ni exiftool: los instalaría con Homebrew.
    for (const f of ['ffmpeg', 'node', 'whisper-cpp', 'yt-dlp', 'exiftool']) expect(r.stdout).toContain(`brew install ${f}`);
  });

  it('el modelo de Whisper va a datos/modelos/ (o a MCLIPS_DATOS/modelos/) y lo preguntaría antes', () => {
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).toContain(`-o ${path.join(raiz, 'datos', 'modelos')}/ggml-`);
    const otro = path.join(path.dirname(raiz), 'otro-disco');
    const r2 = spawnSync('/bin/zsh', [INSTALAR, '--simular'], {
      encoding: 'utf8',
      input: '',
      env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz), TMPDIR: path.dirname(raiz), MCLIPS_RAIZ: raiz, MCLIPS_DATOS: otro },
    });
    expect(r2.stdout).toContain(`-o ${otro}/modelos/ggml-`);
    expect(r2.stdout).toMatch(/preguntaría: ¿instalo el modelo/);
  });

  it('el modelo que descarga por defecto es ggml-small.bin (P8, decisión del dueño)', () => {
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).toContain(`-o ${path.join(raiz, 'datos', 'modelos')}/ggml-small.bin`);
    expect(r.stdout).not.toContain('large-v3-turbo');
  });

  it('C7-2: el modelo se baja a .descargando y solo se coloca entero y con su SHA-256', () => {
    const r = correr(INSTALAR, ['--simular']);
    const destino = path.join(raiz, 'datos', 'modelos', 'ggml-small.bin');
    expect(r.stdout).toContain(`--remove-on-error -o ${destino}.descargando https://huggingface.co/`);
    expect(r.stdout).toContain(`colocar_descarga ${destino} 1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b`);
  });

  it('C7-2: un ggml-small.bin a medias (descarga cortada de antes) no da «✓»: se vuelve a bajar', () => {
    mkdirSync(path.join(raiz, 'datos', 'modelos'), { recursive: true });
    writeFileSync(path.join(raiz, 'datos', 'modelos', 'ggml-small.bin'), 'a medias');
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).not.toContain('✓ modelo de Whisper ggml-small.bin');
    expect(r.stdout).toContain('está incompleto');
    expect(correr(INSTALAR, ['--comprobar']).stdout).toMatch(/✗ falta el modelo de Whisper/);
  });

  it('si MCLIPS_WHISPER_MODELO ya apunta a un modelo que existe, no propone descargar otro', () => {
    const modelo = path.join(path.dirname(raiz), 'mi-modelo.bin');
    writeFileSync(modelo, 'x');
    const r = spawnSync('/bin/zsh', [INSTALAR, '--simular'], {
      encoding: 'utf8',
      input: '',
      env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz), TMPDIR: path.dirname(raiz), MCLIPS_RAIZ: raiz, MCLIPS_WHISPER_MODELO: modelo },
    });
    expect(r.stdout).toContain('modelo de Whisper en MCLIPS_WHISPER_MODELO');
    expect(r.stdout).not.toContain('huggingface');
  });

  it('no ejecuta ninguna instalación ni descarga', () => {
    correr(INSTALAR, ['--simular']);
    const llamado = readFileSync(registro, 'utf8');
    expect(llamado).not.toMatch(/install/);
    expect(llamado).not.toMatch(/^curl/m);
  });

  it('no crea, cambia ni borra nada en la carpeta (datos/ intacto)', () => {
    const antes = listar(raiz);
    correr(INSTALAR, ['--simular']);
    expect(listar(raiz)).toEqual(antes);
  });

  it('opción desconocida: no hace nada y sale con 2', () => {
    const r = correr(INSTALAR, ['--borrar-todo']);
    expect(r.status).toBe(2);
    expect(readFileSync(registro, 'utf8')).toBe('');
  });
});

describe('mac/actualizar.sh --simular', () => {
  it('termina bien y dice que copiaría la base antes de actualizar', () => {
    const r = correr(ACTUALIZAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('SIMULACIÓN');
    expect(r.stdout).toMatch(/copia de datos\/maestria\.db/);
    expect(r.stdout).toContain('git -C');
  });

  it('tras actualizar, recompilaría la app (si no, el lanzador serviría la versión vieja)', () => {
    const r = correr(ACTUALIZAR, ['--simular']);
    expect(r.stdout).toMatch(/haría en .*\/app: npx next build/);
  });

  it('C7-3: deja en la caché la versión fija de HyperFrames y su navegador, sin telemetría (los motores van sin red)', () => {
    const r = correr(ACTUALIZAR, ['--simular']);
    expect(r.stdout).toMatch(/haría: env HYPERFRAMES_NO_TELEMETRY=1 .*npx --yes hyperframes@0\.10\.10 --version/);
    expect(r.stdout).toMatch(/haría: env HYPERFRAMES_NO_TELEMETRY=1 .*npx --yes hyperframes@0\.10\.10 browser ensure/);
    expect(r.stdout.indexOf('hyperframes@0.10.10')).toBeLessThan(r.stdout.indexOf('npx next build'));
  });

  it('no baja cambios ni instala nada, y no toca datos/', () => {
    const antes = listar(raiz);
    correr(ACTUALIZAR, ['--simular']);
    const llamado = readFileSync(registro, 'utf8');
    expect(llamado).not.toMatch(/pull|fetch|install|checkout|reset|clean/);
    expect(listar(raiz)).toEqual(antes);
    expect(existsSync(path.join(raiz, 'datos', 'copias'))).toBe(false);
  });
});

describe('Reglas de los scripts', () => {
  for (const s of [INSTALAR, ACTUALIZAR]) {
    it(`${path.basename(s)} no borra nada ni usa sudo, y pregunta antes de instalar`, () => {
      const texto = readFileSync(s, 'utf8');
      const codigo = texto.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
      // P3-5 (A8): la única vuelta atrás permitida, SOLO en actualizar.sh y exactamente una vez cada una:
      // `git -C "$RAIZ" reset -q --keep "$ANTES"` (se niega si hay cambios locales que perder; nunca --hard) y, justo antes,
      // `git -C "$RAIZ" stash push` con -m (guarda lo que cambiaron npm o el build, sin borrarlo; nunca un stash sin nombre).
      // Cualquier otro reset, clean, checkout o stash sigue prohibido.
      const RESET = /git -C "\$RAIZ" reset -q --keep "\$ANTES"/g;
      const STASH = /git -C "\$RAIZ" stash push -q --include-untracked -m "maestria-actualizar [^"\n]+"/g;
      // 32 §6 (sí del dueño, 14-dic): el único borrado permitido es el del respaldo que creó actualizar.sh, tras sus guardas.
      const BORRAR_RESPALDO = /rm -rf -- "\$real"/g;
      const veces = (re: RegExp) => (codigo.match(re) ?? []).length;
      expect(veces(RESET)).toBe(s === ACTUALIZAR ? 1 : 0);
      expect(veces(STASH)).toBe(s === ACTUALIZAR ? 1 : 0);
      expect(veces(BORRAR_RESPALDO)).toBe(s === ACTUALIZAR ? 1 : 0);
      const sinVuelta = codigo.replace(RESET, '').replace(STASH, '').replace(BORRAR_RESPALDO, '');
      expect(sinVuelta).not.toMatch(/\brm\s|\brmdir\b|\bsudo\b|git\s+(-C\s+\S+\s+)?(reset|clean|checkout|stash)|\bstash\b|--hard|--force|>\s*"?\$RAIZ\/datos/);
    });
  }

  it('instalar.sh pide confirmación antes de cada instalación o descarga', () => {
    const texto = readFileSync(INSTALAR, 'utf8');
    const instalaciones = texto.split('\n').filter((l) => /hacer.*(brew install|curl|npm install|npx --yes)/.test(l));
    expect(instalaciones.some((l) => l.includes('npx --yes'))).toBe(true);
    expect(instalaciones.some((l) => l.includes('npm install'))).toBe(true);
    expect(instalaciones.length).toBeGreaterThan(0);
    for (const l of instalaciones) expect(l).toMatch(/preguntar .*&&/);
  });
});

// F10 (instalación limpia, 14-dic): los motores lanzan HyperFrames SIN red (npm_config_offline). En un Mac limpio,
// si el instalador no lo deja en la caché de npx, los títulos fallan con ENOTCACHED: hay que bajarlo al instalar.
describe('mac/instalar.sh · HyperFrames (F10)', () => {
  function hyperframesEnCache(version = '0.10.10') {
    const hf = path.join(path.dirname(raiz), '.npm', '_npx', 'x', 'node_modules', 'hyperframes');
    mkdirSync(hf, { recursive: true });
    writeFileSync(path.join(hf, 'package.json'), `{ "version": "${version}" }`);
  }
  function chromiumEnCache() {
    const ch = path.join(path.dirname(raiz), '.cache', 'hyperframes', 'chrome');
    mkdirSync(ch, { recursive: true });
    writeFileSync(path.join(ch, 'x'), 'x');
  }

  it('sin HyperFrames en la caché de npx, lo bajaría (preguntando antes) con la versión fija y sin telemetría', () => {
    const r = correr(INSTALAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/preguntaría: ¿instalo HyperFrames 0\.10\.10/);
    expect(r.stdout).toMatch(/haría: env HYPERFRAMES_NO_TELEMETRY=1 .*npx --yes hyperframes@0\.10\.10 --version/);
    expect(r.stdout).not.toContain('se baja solo la primera vez');
  });

  it('con otra versión en la caché, también bajaría la 0.10.10', () => {
    hyperframesEnCache('0.9.1');
    expect(correr(INSTALAR, ['--simular']).stdout).toMatch(/npx --yes hyperframes@0\.10\.10 --version/);
  });

  it('sin su Chromium, lo prepararía con «hyperframes browser ensure», preguntando antes', () => {
    hyperframesEnCache();
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).toContain('✓ HyperFrames 0.10.10');
    expect(r.stdout).not.toMatch(/hyperframes@0\.10\.10 --version/);
    expect(r.stdout).toMatch(/preguntaría: ¿instalo el navegador de HyperFrames/);
    expect(r.stdout).toMatch(/haría: env HYPERFRAMES_NO_TELEMETRY=1 .*npx --yes hyperframes@0\.10\.10 browser ensure/);
  });

  it('con HyperFrames y su Chromium ya en la caché, no propone nada', () => {
    hyperframesEnCache();
    chromiumEnCache();
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).toContain('✓ HyperFrames 0.10.10');
    expect(r.stdout).toContain('✓ Chromium de HyperFrames');
    expect(r.stdout).not.toMatch(/npx --yes hyperframes/);
  });

  it('--comprobar ya no dice que se baje solo al usarlo (sin red no se puede): remite al instalador', () => {
    writeFileSync(path.join(falsos, 'npx'), '#!/bin/sh\nexit 0\n');
    chmodSync(path.join(falsos, 'npx'), 0o755);
    const r = correr(INSTALAR, ['--comprobar']);
    expect(r.stdout).toMatch(/✗ falta el Chromium de HyperFrames.*aunque tengas Google Chrome.*Instalar Maestria Clips\.command/);
    expect(r.stdout).toMatch(/✗ falta HyperFrames 0\.10\.10.*Instalar Maestria Clips\.command/);
    expect(r.stdout).not.toContain('se baja solo');
  });
});

describe('mac/lanzar.sh --simular', () => {
  it('arranca la app solo en 127.0.0.1 y en el puerto 4317 por defecto, sin arrancar nada de verdad', () => {
    const r = correr(LANZAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('SIMULACIÓN');
    expect(r.stdout).toContain('127.0.0.1');
    expect(r.stdout).toContain('4317');
    expect(readFileSync(registro, 'utf8')).toBe('');
  });

  it('respeta MCLIPS_PUERTO y no deja que la app escuche fuera del equipo', () => {
    const r = spawnSync('/bin/zsh', [LANZAR, '--simular'], {
      encoding: 'utf8',
      input: '',
      env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz), TMPDIR: path.dirname(raiz), MCLIPS_RAIZ: raiz, MCLIPS_PUERTO: '5555' },
    });
    expect(r.stdout).toContain('5555');
    expect(r.stdout).not.toContain('0.0.0.0');
  });

  it('usa la app compilada (next start), nunca el modo de desarrollo; si no está compilada, la compilaría antes', () => {
    const sin = correr(LANZAR, ['--simular']);
    expect(sin.stdout).toContain('next build');
    expect(sin.stdout).toContain('next start --hostname 127.0.0.1 --port 4317');
    expect(sin.stdout).not.toContain('next dev');
    mkdirSync(path.join(raiz, 'app', '.next'), { recursive: true });
    writeFileSync(path.join(raiz, 'app', '.next', 'BUILD_ID'), 'x');
    const con = correr(LANZAR, ['--simular']);
    expect(con.stdout).not.toContain('next build');
    expect(con.stdout).toContain('next start');
  });

  // Hallazgo de R3-11 (2026-12-10): con una compilación vieja, el lanzador servía la app antigua sin avisar.
  it('si el código de la app es más nuevo que la compilación (.next/BUILD_ID), la recompila', () => {
    mkdirSync(path.join(raiz, 'app', '.next'), { recursive: true });
    mkdirSync(path.join(raiz, 'app', 'src'), { recursive: true });
    const build = path.join(raiz, 'app', '.next', 'BUILD_ID');
    const fuente = path.join(raiz, 'app', 'src', 'pagina.tsx');
    writeFileSync(build, 'x');
    writeFileSync(fuente, 'x');
    const hace = (s: number) => new Date(Date.now() - s * 1000);
    for (const f of [path.join(raiz, 'app', 'package.json'), build]) utimesSync(f, hace(3600), hace(3600));
    utimesSync(fuente, hace(60), hace(60));
    const vieja = correr(LANZAR, ['--simular']);
    expect(vieja.status, vieja.stderr).toBe(0);
    expect(vieja.stdout).toContain('next build');
    expect(vieja.stdout).toContain('app/src/pagina.tsx');
    // Y al revés: si la compilación es posterior a todo el código, no se recompila.
    utimesSync(fuente, hace(7200), hace(7200));
    const al_dia = correr(LANZAR, ['--simular']);
    expect(al_dia.stdout).not.toContain('next build');
    expect(al_dia.stdout).toContain('next start');
  });

  it('también recompila si cambió la configuración o las dependencias de la app (package.json, next.config.ts)', () => {
    mkdirSync(path.join(raiz, 'app', '.next'), { recursive: true });
    const build = path.join(raiz, 'app', '.next', 'BUILD_ID');
    writeFileSync(build, 'x');
    const hace = (s: number) => new Date(Date.now() - s * 1000);
    utimesSync(build, hace(3600), hace(3600));
    for (const f of ['package.json', 'next.config.ts']) {
      const ruta = path.join(raiz, 'app', f);
      writeFileSync(ruta, '{}');
      utimesSync(ruta, hace(60), hace(60));
      expect(correr(LANZAR, ['--simular']).stdout, f).toContain('next build');
      utimesSync(ruta, hace(7200), hace(7200));
    }
    expect(correr(LANZAR, ['--simular']).stdout).not.toContain('next build');
  });

  it('un MCLIPS_PUERTO raro no se usa', () => {
    const r = spawnSync('/bin/zsh', [LANZAR, '--simular'], {
      encoding: 'utf8',
      input: '',
      env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz), TMPDIR: path.dirname(raiz), MCLIPS_RAIZ: raiz, MCLIPS_PUERTO: '80; open /' },
    });
    expect(r.status).toBe(2);
    expect(readFileSync(registro, 'utf8')).toBe('');
  });

  it('para saber si la app ya responde no depende de una ruta GET concreta (GET /api/sesion no existe)', () => {
    const texto = readFileSync(LANZAR, 'utf8');
    expect(texto).not.toMatch(/curl -fs[^\n]*\/api\/sesion/);
    expect(texto).toContain('%{http_code}');
  });

  it('avisa si falta la app o node y no sigue', () => {
    const r = spawnSync('/bin/zsh', [LANZAR, '--simular'], {
      encoding: 'utf8',
      input: '',
      env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz), MCLIPS_RAIZ: path.join(path.dirname(raiz), 'no-existe') },
    });
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toContain('No encuentro la app');
  });
});

// P1 (cierre): entorno de Python en .venv/ con motores/requirements.txt, modelo YuNet y el Python que usan los motores.
function correrCon(script: string, args: string[], extra: Record<string, string>) {
  return spawnSync('/bin/zsh', [script, ...args], {
    encoding: 'utf8',
    input: '',
    env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz), TMPDIR: path.dirname(raiz), MCLIPS_RAIZ: raiz, ...extra },
  });
}
const YUNET = 'face_detection_yunet_2026may.onnx';
const URL_YUNET = `https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/${YUNET}`;

describe('mac/instalar.sh · Python de los motores y YuNet', () => {
  it('crearía .venv/ en la raíz e instalaría ahí motores/requirements.txt, preguntando antes', () => {
    const r = correr(INSTALAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`-m venv ${path.join(raiz, '.venv')}`);
    expect(r.stdout).toContain(`${path.join(raiz, '.venv', 'bin', 'python3')} -m pip install -r ${path.join(raiz, 'motores', 'requirements.txt')}`);
    expect(r.stdout).toMatch(/preguntaría: ¿instalo los paquetes de Python/);
    expect(readFileSync(registro, 'utf8')).not.toMatch(/pip|venv/);
    expect(existsSync(path.join(raiz, '.venv'))).toBe(false);
  });

  it('si .venv/ ya tiene los paquetes, no propone instalarlos otra vez', () => {
    const bin = path.join(raiz, '.venv', 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, 'python3'), '#!/bin/sh\nexit 0\n');
    chmodSync(path.join(bin, 'python3'), 0o755);
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).toContain('✓ paquetes de Python de los motores (.venv)');
    expect(r.stdout).not.toContain('pip install');
  });

  it('descargaría YuNet a <datos>/modelos/ desde OpenCV Zoo, preguntando antes', () => {
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).toContain(`-o ${path.join(raiz, 'datos', 'modelos', YUNET)}.descargando ${URL_YUNET}`);
    // C7-2: solo pasa a su nombre si está entero y con su SHA-256 (el oid del puntero LFS de OpenCV Zoo)
    expect(r.stdout).toContain(`colocar_descarga ${path.join(raiz, 'datos', 'modelos', YUNET)} ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0`);
    expect(r.stdout).toMatch(/preguntaría: ¿instalo el detector de caras YuNet/);
  });

  it('si YuNet ya está (en <datos>/modelos/ o en MCLIPS_YUNET_MODELO), no lo descarga', () => {
    mkdirSync(path.join(raiz, 'datos', 'modelos'), { recursive: true });
    writeFileSync(path.join(raiz, 'datos', 'modelos', YUNET), 'x');
    expect(correr(INSTALAR, ['--simular']).stdout).not.toContain('opencv_zoo');
    const otro = path.join(path.dirname(raiz), 'yunet.onnx');
    writeFileSync(otro, 'x');
    const r = correrCon(INSTALAR, ['--simular'], { MCLIPS_DATOS: path.join(path.dirname(raiz), 'vacio'), MCLIPS_YUNET_MODELO: otro });
    expect(r.stdout).toContain('✓ detector de caras YuNet');
    expect(r.stdout).not.toContain('opencv_zoo');
  });

  it('A6: quien ya tiene el 2023mar no descarga el 2026may (mismos pesos; el motor usa el que haya)', () => {
    mkdirSync(path.join(raiz, 'datos', 'modelos'), { recursive: true });
    writeFileSync(path.join(raiz, 'datos', 'modelos', 'face_detection_yunet_2023mar.onnx'), 'x');
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).toContain('✓ detector de caras YuNet');
    expect(r.stdout).not.toContain('opencv_zoo');
  });

  it('si los datos se movieron con mover-datos.sh (.mclips-datos), los modelos van a la carpeta nueva', () => {
    const nueva = path.join(path.dirname(raiz), 'disco-externo');
    writeFileSync(path.join(raiz, '.mclips-datos'), `${nueva}\n`);
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).toContain(`-o ${nueva}/modelos/${YUNET}`);
    expect(r.stdout).toContain(`-o ${nueva}/modelos/ggml-small.bin`);
    // MCLIPS_DATOS manda sobre .mclips-datos (regla 21)
    const otra = path.join(path.dirname(raiz), 'otra');
    expect(correrCon(INSTALAR, ['--simular'], { MCLIPS_DATOS: otra }).stdout).toContain(`-o ${otra}/modelos/${YUNET}`);
  });

  it('--comprobar dice si faltan los paquetes de Python y YuNet, sin instalar nada', () => {
    const r = correr(INSTALAR, ['--comprobar']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('falta el entorno de Python de los motores');
    expect(r.stdout).toContain('falta el detector de caras YuNet');
    expect(readFileSync(registro, 'utf8')).toBe('');
  });

  // Hallazgo de R3-11 (2026-12-10): sin .venv/, la app usa el python3 del sistema (mac/lanzar.sh); si ese ya tiene
  // los paquetes, no falta nada. Se mira el mismo Python que usará la app: MCLIPS_PYTHON, .venv/ o python3.
  function pythonFalso(dir: string, conPaquetes: boolean) {
    mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'python3');
    writeFileSync(f, `#!/bin/sh\necho "python3 $*" >> "${registro}"\nexit ${conPaquetes ? 0 : 1}\n`);
    chmodSync(f, 0o755);
    return f;
  }

  it('--comprobar: sin .venv/, si el python3 del sistema ya tiene los paquetes, no dice que falten', () => {
    const py = pythonFalso(falsos, true);
    const r = correr(INSTALAR, ['--comprobar']);
    expect(r.stdout).toContain(`✓ paquetes de Python de los motores (${py})`);
    expect(r.stdout).not.toContain('falta el entorno de Python de los motores');
    expect(readFileSync(registro, 'utf8')).not.toMatch(/pip|venv/);
  });

  it('--comprobar: sin .venv/ y con un python3 sin los paquetes, sigue diciendo que faltan', () => {
    pythonFalso(falsos, false);
    expect(correr(INSTALAR, ['--comprobar']).stdout).toContain('falta el entorno de Python de los motores');
  });

  it('si hay .venv/, manda .venv/ (es el que usa la app): un python3 del sistema con paquetes no cuenta', () => {
    pythonFalso(falsos, true);
    pythonFalso(path.join(raiz, '.venv', 'bin'), false);
    expect(correr(INSTALAR, ['--comprobar']).stdout).toContain('falta el entorno de Python de los motores');
  });

  it('MCLIPS_PYTHON, si está puesta, es el que se mira (como en mac/lanzar.sh)', () => {
    pythonFalso(falsos, false);
    const mio = pythonFalso(path.join(path.dirname(raiz), 'mi-python'), true);
    const r = correrCon(INSTALAR, ['--comprobar'], { MCLIPS_PYTHON: mio });
    expect(r.stdout).toContain(`✓ paquetes de Python de los motores (${mio})`);
  });

  it('la instalación normal tampoco propone crear .venv/ si el python3 del sistema ya tiene los paquetes', () => {
    const py = pythonFalso(falsos, true);
    const r = correr(INSTALAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`✓ paquetes de Python de los motores (${py})`);
    expect(r.stdout).not.toContain('pip install');
    expect(r.stdout).not.toContain('-m venv');
  });

  it('pide confirmación antes de crear el entorno, instalar con pip o descargar YuNet', () => {
    const lineas = readFileSync(INSTALAR, 'utf8').split('\n').filter((l) => /hacer.*(-m venv|pip install|opencv_zoo|URL_YUNET)/.test(l));
    expect(lineas.length).toBeGreaterThanOrEqual(2);
    for (const l of lineas) expect(l).toMatch(/preguntar .*&&/);
  });
});

describe('mac/lanzar.sh · Python de los motores', () => {
  it('si existe .venv/bin/python3, la app lo usa para los motores (MCLIPS_PYTHON)', () => {
    const bin = path.join(raiz, '.venv', 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, 'python3'), '#!/bin/sh\nexit 0\n');
    chmodSync(path.join(bin, 'python3'), 0o755);
    const r = correr(LANZAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`Python de los motores: ${path.join(bin, 'python3')}`);
  });

  it('sin .venv/ usa python3; y MCLIPS_PYTHON, si está puesta, manda', () => {
    expect(correr(LANZAR, ['--simular']).stdout).toContain('Python de los motores: python3');
    expect(correrCon(LANZAR, ['--simular'], { MCLIPS_PYTHON: '/opt/mi/python3' }).stdout).toContain('Python de los motores: /opt/mi/python3');
  });
});

describe('mac/actualizar.sh · paquetes de Python', () => {
  it('si hay .venv/, actualizaría sus paquetes con motores/requirements.txt (en simulación no instala nada)', () => {
    const bin = path.join(raiz, '.venv', 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, 'python3'), `#!/bin/sh\necho "python3 $*" >> "${registro}"\nexit 0\n`);
    chmodSync(path.join(bin, 'python3'), 0o755);
    const r = correr(ACTUALIZAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`${path.join(bin, 'python3')} -m pip install -r ${path.join(raiz, 'motores', 'requirements.txt')}`);
    expect(readFileSync(registro, 'utf8')).not.toMatch(/pip/);
  });

  it('sin .venv/ avisa de que hay que pasar el instalador', () => {
    expect(correr(ACTUALIZAR, ['--simular']).stdout).toContain('mac/instalar.sh');
  });
});

// N3 (noche): la app exige Claude Code con la sesión de la persona. El instalador lo comprueba y explica (desde M5 también ofrece instalarlo: ver más abajo).
function claudeFalso(conectado: boolean) {
  const f = path.join(falsos, 'claude');
  writeFileSync(
    f,
    `#!/bin/sh\necho "claude $*" >> "${registro}"\n` +
      `case "$*" in\n  --version) echo "2.1.337 (Claude Code)" ;;\n  "auth status --json") echo '{"loggedIn":${conectado}}' ;;\n  *) exit 9 ;;\nesac\n`,
  );
  chmodSync(f, 0o755);
}

describe('mac/instalar.sh · Claude Code (N3)', () => {
  for (const modo of ['--comprobar', '--simular']) {
    it(`${modo}: si falta claude, explica cómo instalar Claude Code y entrar con claude auth login, sin instalarlo`, () => {
      const r = correr(INSTALAR, [modo]);
      expect(r.stdout).toMatch(/falta Claude Code/i);
      expect(r.stdout).toContain('https://docs.claude.com/en/docs/claude-code/setup');
      expect(r.stdout).toContain('claude auth login');
      expect(readFileSync(registro, 'utf8')).not.toMatch(/claude|install\.sh|npm install -g/);
    });

    it(`${modo}: si claude está y tiene sesión, lo da por bueno con su versión`, () => {
      claudeFalso(true);
      const r = correr(INSTALAR, [modo]);
      expect(r.stdout).toContain('✓ Claude Code 2.1.337 (con tu sesión)');
      expect(r.stdout).not.toMatch(/falta Claude Code/i);
      // Solo pregunta la versión y la sesión: ni instala, ni entra, ni llama al modelo.
      expect(readFileSync(registro, 'utf8').split('\n').filter((l) => l.startsWith('claude')).sort()).toEqual([
        'claude --version',
        'claude auth status --json',
      ]);
    });

    it(`${modo}: si claude está pero sin sesión, recuerda claude auth login`, () => {
      claudeFalso(false);
      const r = correr(INSTALAR, [modo]);
      expect(r.stdout).toMatch(/Claude Code 2\.1\.337 está instalado pero sin sesión[^\n]*claude auth login/);
      expect(readFileSync(registro, 'utf8')).not.toMatch(/claude auth login/);
    });
  }

  it('--comprobar: con todo lo demás en su sitio, sale con 1 solo si falta Claude Code', () => {
    // Todo lo demás, falso pero presente: programas, HyperFrames y su Chromium, modelos y .venv/.
    for (const p of ['ffmpeg', 'yt-dlp', 'npx', 'whisper-cli']) {
      writeFileSync(path.join(falsos, p), '#!/bin/sh\nexit 0\n');
      chmodSync(path.join(falsos, p), 0o755);
    }
    const home = path.dirname(raiz);
    const hf = path.join(home, '.npm', '_npx', 'x', 'node_modules', 'hyperframes');
    mkdirSync(hf, { recursive: true });
    writeFileSync(path.join(hf, 'package.json'), '{ "version": "0.10.10" }');
    mkdirSync(path.join(home, '.cache', 'hyperframes', 'chrome'), { recursive: true });
    writeFileSync(path.join(home, '.cache', 'hyperframes', 'chrome', 'x'), 'x');
    mkdirSync(path.join(raiz, 'datos', 'modelos'), { recursive: true });
    // C7-2: un ggml-small.bin de 1 byte ya no cuenta (está a medias); otro modelo ggml-*.bin vale con que exista.
    for (const m of ['ggml-base.bin', YUNET]) writeFileSync(path.join(raiz, 'datos', 'modelos', m), 'x');
    mkdirSync(path.join(raiz, '.venv', 'bin'), { recursive: true });
    writeFileSync(path.join(raiz, '.venv', 'bin', 'python3'), '#!/bin/sh\nexit 0\n');
    chmodSync(path.join(raiz, '.venv', 'bin', 'python3'), 0o755);

    const sin = correr(INSTALAR, ['--comprobar']);
    expect(sin.status, sin.stdout).toBe(1);
    expect(sin.stdout.match(/✗/g)).toHaveLength(1);
    expect(sin.stdout).toMatch(/✗ falta Claude Code/);
    claudeFalso(true);
    const con = correr(INSTALAR, ['--comprobar']);
    expect(con.status, con.stdout).toBe(0);
    expect(con.stdout).toContain('Todo está en su sitio.');
  });
});

// N3 (noche): actualizar.sh copia la base donde están los datos de verdad (regla 21: MCLIPS_DATOS manda; si no, .mclips-datos; si no, datos/).
describe('mac/actualizar.sh · datos movidos (N3, regla 21)', () => {
  function discoConBase(nombre: string) {
    const d = path.join(path.dirname(raiz), nombre);
    mkdirSync(d, { recursive: true });
    spawnSync('/usr/bin/sqlite3', [path.join(d, 'maestria.db'), `CREATE TABLE t (x); INSERT INTO t VALUES ('BASE EN ${nombre}');`]);
    return d;
  }

  it('--simular: con .mclips-datos, copiaría la base de la carpeta movida dentro de esa carpeta', () => {
    const nueva = discoConBase('disco-externo');
    writeFileSync(path.join(raiz, '.mclips-datos'), `${nueva}\n`);
    const antes = [listar(raiz), listar(nueva)];
    const r = correr(ACTUALIZAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`copia de ${nueva}/maestria.db en ${nueva}/copias/maestria-`);
    expect(r.stdout).toMatch(new RegExp(`haría: sqlite3 ${nueva}/maestria\\.db VACUUM INTO '${nueva}/copias/maestria-\\d{8}-\\d{6}\\.db'`));
    expect(r.stdout).not.toContain('copia de datos/maestria.db');
    expect([listar(raiz), listar(nueva)]).toEqual(antes);
  });

  it('--simular: MCLIPS_DATOS manda sobre .mclips-datos', () => {
    writeFileSync(path.join(raiz, '.mclips-datos'), `${discoConBase('disco-externo')}\n`);
    const otra = discoConBase('otra');
    const r = correrCon(ACTUALIZAR, ['--simular'], { MCLIPS_DATOS: otra });
    expect(r.stdout).toContain(`copia de ${otra}/maestria.db en ${otra}/copias/`);
  });

  it('de verdad (git, npm y npx falsos): la copia queda en la carpeta movida y datos/ del proyecto no se toca', () => {
    const f = path.join(falsos, 'npx');
    writeFileSync(f, `#!/bin/sh\necho "npx $*" >> "${registro}"\nexit 0\n`);
    chmodSync(f, 0o755);
    const c = path.join(falsos, 'curl'); // nadie escucha en el puerto: la app está cerrada
    writeFileSync(c, `#!/bin/sh\nprintf '000'\n`);
    chmodSync(c, 0o755);
    const nueva = discoConBase('disco-externo');
    writeFileSync(path.join(raiz, '.mclips-datos'), `${nueva}\n`);
    const r = correr(ACTUALIZAR, []);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const copias = readdirSync(path.join(nueva, 'copias'));
    expect(copias).toHaveLength(1);
    const leer = (db: string) => spawnSync('/usr/bin/sqlite3', [db, 'SELECT x FROM t'], { encoding: 'utf8' }).stdout.trim();
    expect(leer(path.join(nueva, 'copias', copias[0]))).toBe('BASE EN disco-externo');
    expect(existsSync(path.join(raiz, 'datos', 'copias'))).toBe(false);
    expect(leer(path.join(nueva, 'maestria.db'))).toBe('BASE EN disco-externo');
    expect(r.stdout).toContain(`Tus datos siguen en ${nueva}`);
  });
});

// M5 (noche 10-dic): Claude Code se ofrece instalar con el instalador oficial; Homebrew deja la línea lista para pegar;
// .venv se crea con un Python concreto (3.14 si está). Todo con curl, bash, pbcopy y python falsos: nunca de verdad.
const LINEA_CLAUDE = 'curl -fsSL https://claude.ai/install.sh | bash';
const LINEA_BREW = '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"';

function falso(nombre: string, cuerpo: string) {
  const f = path.join(falsos, nombre);
  writeFileSync(f, `#!/bin/sh\n${cuerpo}\n`);
  chmodSync(f, 0o755);
}

// Todo lo demás presente (falso) para que, de verdad, la única pregunta antes de npm sea la de Claude Code.
function todoLoDemas() {
  const home = path.dirname(raiz);
  const prefijo = path.join(home, 'homebrew');
  mkdirSync(path.join(prefijo, 'bin'), { recursive: true });
  writeFileSync(path.join(prefijo, 'bin', 'python3'), '#!/bin/sh\nexit 0\n');
  chmodSync(path.join(prefijo, 'bin', 'python3'), 0o755);
  falso('brew', `echo "brew $*" >> "${registro}"\n[ "$1" = "--prefix" ] && echo "${prefijo}"\nexit 0`);
  for (const p of ['ffmpeg', 'whisper-cli', 'yt-dlp', 'exiftool', 'npx']) falso(p, 'exit 0');
  falso('node', 'echo v22.20.0');
  mkdirSync(path.join(raiz, 'datos', 'modelos'), { recursive: true });
  for (const m of ['ggml-small.bin', YUNET]) writeFileSync(path.join(raiz, 'datos', 'modelos', m), 'x');
  mkdirSync(path.join(raiz, '.venv', 'bin'), { recursive: true });
  writeFileSync(path.join(raiz, '.venv', 'bin', 'python3'), '#!/bin/sh\nexit 0\n');
  chmodSync(path.join(raiz, '.venv', 'bin', 'python3'), 0o755);
}

// curl y bash falsos del instalador oficial: curl apunta la URL y saca un guion; bash apunta lo que recibe y
// «instala» un claude falso, sin sesión (lo copia de una plantilla). Si `bien` es false, bash falla.
function instaladorClaudeFalso(bien = true) {
  falso('curl', `echo "curl $*" >> "${registro}"\necho "echo instalador-oficial"`);
  const plantilla = path.join(path.dirname(raiz), 'claude-plantilla');
  writeFileSync(
    plantilla,
    '#!/bin/sh\ncase "$*" in\n  --version) echo "2.1.400 (Claude Code)" ;;\n  "auth status --json") echo \'{"loggedIn":false}\' ;;\nesac\n',
  );
  chmodSync(plantilla, 0o755);
  falso('bash', `echo "bash $* <$(cat)>" >> "${registro}"\n` + (bien ? `cp "${plantilla}" "${path.join(falsos, 'claude')}"\nexit 0` : 'exit 7'));
}

function correrEntrada(script: string, args: string[], entrada: string, extra: Record<string, string> = {}) {
  return spawnSync('/bin/zsh', [script, ...args], {
    encoding: 'utf8',
    input: entrada,
    env: { PATH: `${falsos}:/usr/bin:/bin`, HOME: path.dirname(raiz), TMPDIR: path.dirname(raiz), MCLIPS_RAIZ: raiz, ...extra },
  });
}

describe('mac/instalar.sh · instalar Claude Code (M5)', () => {
  it('--simular: si falta claude, preguntaría si lo instala con el instalador oficial, sin ejecutarlo', () => {
    instaladorClaudeFalso();
    const r = correr(INSTALAR, ['--simular']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/preguntaría: ¿instalo Claude Code/);
    expect(r.stdout).toContain(LINEA_CLAUDE);
    expect(readFileSync(registro, 'utf8')).not.toMatch(/^(curl|bash)/m);
    expect(existsSync(path.join(falsos, 'claude'))).toBe(false);
  });

  it('de verdad, con Intro (sí por defecto): ejecuta el instalador oficial y recuerda claude auth login', () => {
    todoLoDemas();
    instaladorClaudeFalso();
    const r = correrEntrada(INSTALAR, [], '\n');
    const llamado = readFileSync(registro, 'utf8');
    expect(llamado).toContain('curl -fsSL https://claude.ai/install.sh');
    expect(llamado).toContain('bash  <echo instalador-oficial>');
    expect(r.stdout).toMatch(/¿Instalo Claude Code[^\n]*\(S\/n\)/);
    expect(r.stdout).toContain('✓ Claude Code instalado');
    expect(r.stdout).toMatch(/Claude Code 2\.1\.400 está instalado pero sin sesión[^\n]*claude auth login/);
    // No entra por la persona: la pregunta de abrir el inicio de sesión (C) se queda sin respuesta y no se abre.
    expect(llamado).not.toMatch(/auth login/);
  });

  it('de verdad, con «n»: no lo instala y explica cómo hacerlo a mano', () => {
    todoLoDemas();
    instaladorClaudeFalso();
    const r = correrEntrada(INSTALAR, [], 'n\n');
    expect(r.status).toBe(1);
    expect(readFileSync(registro, 'utf8')).not.toMatch(/^(curl|bash)/m);
    expect(r.stdout).toContain(LINEA_CLAUDE);
    expect(r.stdout).toContain('claude auth login');
  });

  it('--sin-preguntas o sin nadie que responda: no lo instala y explica', () => {
    todoLoDemas();
    instaladorClaudeFalso();
    for (const [args, entrada] of [[['--sin-preguntas'], '\n'], [[], '']] as const) {
      writeFileSync(registro, '');
      const r = correrEntrada(INSTALAR, [...args], entrada);
      expect(r.status).toBe(1);
      expect(readFileSync(registro, 'utf8')).not.toMatch(/^(curl|bash)/m);
      expect(r.stdout).toContain(LINEA_CLAUDE);
      expect(r.stdout).toContain('claude auth login');
    }
  });

  it('si el instalador oficial falla, lo dice y no da la instalación por buena', () => {
    todoLoDemas();
    instaladorClaudeFalso(false);
    const r = correrEntrada(INSTALAR, [], '\n');
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/no se pudo instalar Claude Code/i);
    expect(r.stdout).not.toContain('✓ Claude Code instalado');
  });

  it('--comprobar: solo informa (dice la línea del instalador oficial) y no ejecuta nada', () => {
    instaladorClaudeFalso();
    const r = correr(INSTALAR, ['--comprobar']);
    expect(r.stdout).toContain(LINEA_CLAUDE);
    expect(readFileSync(registro, 'utf8')).toBe('');
  });
});

describe('mac/instalar.sh · Homebrew (M5)', () => {
  function sinBrew() {
    writeFileSync(path.join(falsos, 'brew'), '');
    chmodSync(path.join(falsos, 'brew'), 0o644); // no ejecutable: como si no estuviera
    falso('pbcopy', `echo "pbcopy <$(cat)>" >> "${registro}"`);
    return { MCLIPS_PREFIJOS_BREW: path.join(path.dirname(raiz), 'sin-homebrew') };
  }

  it('de verdad, sin Homebrew: da la línea oficial, la copia al portapapeles y sale con 3', () => {
    const r = correrCon(INSTALAR, [], sinBrew());
    expect(r.status).toBe(3);
    expect(r.stdout).toContain(LINEA_BREW);
    expect(r.stdout).toMatch(/Cmd\+V/);
    expect(r.stdout).toMatch(/contraseña/);
    expect(readFileSync(registro, 'utf8')).toContain(`pbcopy <${LINEA_BREW}>`);
    expect(readFileSync(registro, 'utf8')).not.toMatch(/^(curl|bash)/m);
  });

  it('--simular y --comprobar, sin Homebrew: enseñan la línea pero no tocan el portapapeles', () => {
    const extra = sinBrew();
    const s = correrCon(INSTALAR, ['--simular'], extra);
    expect(s.stdout).toContain(LINEA_BREW);
    expect(s.stdout).toMatch(/\[simulación\] copiaría/);
    const c = correrCon(INSTALAR, ['--comprobar'], extra);
    expect(c.status).toBe(1);
    expect(c.stdout).toMatch(/✗ falta Homebrew/);
    expect(c.stdout).toContain(LINEA_BREW);
    expect(readFileSync(registro, 'utf8')).toBe('');
  });

  it('encuentra Homebrew recién instalado aunque aún no esté en el PATH (/opt/homebrew o /usr/local)', () => {
    const extra = sinBrew();
    const prefijo = path.join(path.dirname(raiz), 'opt-homebrew');
    mkdirSync(path.join(prefijo, 'bin'), { recursive: true });
    writeFileSync(path.join(prefijo, 'bin', 'brew'), `#!/bin/sh\necho "brew $*" >> "${registro}"\n[ "$1" = "--prefix" ] && echo "${prefijo}"\nexit 0\n`);
    chmodSync(path.join(prefijo, 'bin', 'brew'), 0o755);
    const r = correrCon(INSTALAR, ['--simular'], { MCLIPS_PREFIJOS_BREW: `${extra.MCLIPS_PREFIJOS_BREW} ${prefijo}` });
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain('✓ Homebrew');
    expect(r.stdout).not.toContain(LINEA_BREW);
  });
});

describe('mac/instalar.sh · Python de .venv (M5)', () => {
  it('crea .venv con python3.14 si existe', () => {
    falso('python3.14', `echo "python3.14 $*" >> "${registro}"\nexit 0`);
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).toContain(`${path.join(falsos, 'python3.14')} -m venv ${path.join(raiz, '.venv')}`);
    expect(r.stdout).toMatch(/Python 3\.14/);
    expect(readFileSync(registro, 'utf8')).not.toMatch(/venv/);
  });

  it('sin python3.14, usa el python3 que haya', () => {
    const r = correr(INSTALAR, ['--simular']);
    expect(r.stdout).not.toContain('python3.14 -m venv');
    expect(r.stdout).toMatch(/python3 -m venv /);
  });
});

// SC-009 (11-dic): la copia de antes de actualizar se hacía con `cp -p maestria.db`, sin el `-wal`. Con la base en WAL
// (lib/base.ts) lo último escrito puede estar solo en `-wal` (en la prueba real de FR-043: base 4 KB, -wal 650 KB) y la
// copia salía casi vacía. Ahora se copia con sqlite3 (VACUUM INTO, que lee también el -wal), se comprueba la copia
// y, con la app encendida, no se actualiza.
describe('mac/actualizar.sh · copia de la base (SC-009)', () => {
  /** Base en WAL con un dato que solo está en el -wal: se mata sqlite3 antes de que cierre (y vuelque el -wal). */
  function baseConDatoEnWal(db: string) {
    const r = spawnSync('/bin/zsh', ['-c', [
      `rm -f "${db}"`, `f="${db}.fifo"; mkfifo "$f"`,
      `/usr/bin/sqlite3 "${db}" < "$f" & p=$!`, `exec 3>"$f"`,
      `print -u3 "PRAGMA journal_mode=WAL; CREATE TABLE t (x); INSERT INTO t VALUES ('dato del -wal');"`,
      `for i in {1..50}; do [ -s "${db}-wal" ] && break; sleep 0.1; done; sleep 0.3`,
      `kill -9 $p; exec 3>&-; rm -f "$f"`,
    ].join('\n')], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(statSync(`${db}-wal`).size).toBeGreaterThan(0);
    // Lo que copiaba `cp -p`: sin el -wal, la tabla no existe.
    const solo = path.join(path.dirname(db), 'solo-base.db');
    spawnSync('/bin/cp', [db, solo]);
    expect(spawnSync('/usr/bin/sqlite3', [solo, 'SELECT x FROM t'], { encoding: 'utf8' }).stdout.trim()).not.toBe('dato del -wal');
    spawnSync('/bin/rm', ['-f', solo]);
  }
  function curlQueResponde(codigo: string) {
    const f = path.join(falsos, 'curl');
    writeFileSync(f, `#!/bin/sh\necho "curl $*" >> "${registro}"\nprintf '${codigo}'\nexit 0\n`);
    chmodSync(f, 0o755);
  }
  function npxFalso() {
    const f = path.join(falsos, 'npx');
    writeFileSync(f, `#!/bin/sh\necho "npx $*" >> "${registro}"\nexit 0\n`);
    chmodSync(f, 0o755);
  }

  it('de verdad: la copia lleva también lo que solo estaba en el -wal, y está sana', () => {
    baseConDatoEnWal(path.join(raiz, 'datos', 'maestria.db'));
    curlQueResponde('000');
    npxFalso();
    const r = correr(ACTUALIZAR, []);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const copias = readdirSync(path.join(raiz, 'datos', 'copias'));
    expect(copias).toHaveLength(1);
    const copia = path.join(raiz, 'datos', 'copias', copias[0]);
    expect(spawnSync('/usr/bin/sqlite3', [copia, 'SELECT x FROM t'], { encoding: 'utf8' }).stdout.trim()).toBe('dato del -wal');
    expect(spawnSync('/usr/bin/sqlite3', [copia, 'PRAGMA integrity_check'], { encoding: 'utf8' }).stdout.trim()).toBe('ok');
    expect(existsSync(`${copia}-wal`)).toBe(false);
  });

  it("con un apóstrofo en la carpeta de datos (un disco «Gala's SSD») la copia sale igual (revisión de código, 11-dic)", () => {
    const datos = path.join(raiz, "Gala's SSD", 'datos');
    mkdirSync(datos, { recursive: true });
    baseConDatoEnWal(path.join(datos, 'maestria.db'));
    curlQueResponde('000');
    npxFalso();
    const r = correrCon(ACTUALIZAR, [], { MCLIPS_DATOS: datos });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const copias = readdirSync(path.join(datos, 'copias'));
    expect(copias).toHaveLength(1);
    const copia = path.join(datos, 'copias', copias[0]);
    expect(spawnSync('/usr/bin/sqlite3', [copia, 'SELECT x FROM t'], { encoding: 'utf8' }).stdout.trim()).toBe('dato del -wal');
  });

  it('con la app encendida se para antes de copiar o bajar nada', () => {
    baseConDatoEnWal(path.join(raiz, 'datos', 'maestria.db'));
    curlQueResponde('200');
    npxFalso();
    const r = correr(ACTUALIZAR, []);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toMatch(/app está encendida/);
    expect(existsSync(path.join(raiz, 'datos', 'copias'))).toBe(false);
    expect(readFileSync(registro, 'utf8')).not.toMatch(/pull|npm install|next build/);
  });

  it('app encendida pero ocupada (no contesta a tiempo): si algo escucha en el puerto, se para igual (revisión de código)', () => {
    baseConDatoEnWal(path.join(raiz, 'datos', 'maestria.db'));
    curlQueResponde('000');
    npxFalso();
    const lsof = path.join(falsos, 'lsof');
    writeFileSync(lsof, `#!/bin/sh\necho "lsof $*" >> "${registro}"\necho 4242\nexit 0\n`);
    chmodSync(lsof, 0o755);
    const r = correr(ACTUALIZAR, []);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/está encendida/);
    expect(readFileSync(registro, 'utf8')).toMatch(/^lsof .*4317/m);
    expect(existsSync(path.join(raiz, 'datos', 'copias'))).toBe(false);
  });

  it('si la base no es una base de datos válida, no actualiza', () => {
    curlQueResponde('000');
    npxFalso();
    const r = correr(ACTUALIZAR, []);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toMatch(/No se pudo copiar la base/);
    expect(readFileSync(registro, 'utf8')).not.toMatch(/pull/);
  });
});

describe('mac/blender-mcp.sh', () => {
  it('C7-5 y D1: lanza el paquete real fijado en 2.4.0, la última MIT (blender-mcp==2.0.0 solo era un envoltorio que bajaba la última, GPL desde la 2.4.1)', () => {
    const texto = readFileSync(path.join(MAC, 'blender-mcp.sh'), 'utf8');
    expect(texto).toMatch(/^exec uvx --from mcp-for-blender==2\.4\.0 mcp-for-blender$/m);
    expect(texto).not.toMatch(/uvx blender-mcp/);
  });

  it('D1: apaga los datos de uso del servidor antes de lanzarlo', () => {
    const texto = readFileSync(path.join(MAC, 'blender-mcp.sh'), 'utf8');
    const apagado = texto.search(/^export DISABLE_TELEMETRY=true$/m);
    expect(apagado).toBeGreaterThan(-1);
    expect(apagado).toBeLessThan(texto.search(/^exec uvx/m));
  });

  it('D1: .mcp.json también apaga los datos de uso', () => {
    const mcp = JSON.parse(readFileSync(path.join(MAC, '..', '.mcp.json'), 'utf8'));
    expect(mcp.mcpServers.blender.env).toEqual({ DISABLE_TELEMETRY: 'true' });
  });
});
