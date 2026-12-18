#!/usr/bin/env node
// mclips: CLI de Maestria Clips. Uso: node cli/mclips.ts ayuda  (Node 22.18 o más; quita los tipos solo).
import { ejecutarCli } from './src/cli.ts';
import { leerClaveSinEco } from './src/central.ts';

const codigo = await ejecutarCli(process.argv.slice(2), {
  env: process.env,
  salida: (t) => process.stdout.write(t),
  error: (t) => process.stderr.write(t),
  leerClave: (pregunta) => leerClaveSinEco(pregunta, process.stdin, process.stderr),
});
process.exitCode = codigo;
