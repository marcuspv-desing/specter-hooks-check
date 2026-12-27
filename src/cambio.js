// Propone el cambio exacto de una línea. Solo lo muestra: nunca escribe.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function editar(raiz, archivo, linea, re, por) {
  let fuente;
  try { fuente = readFileSync(resolve(raiz, archivo), 'utf8').split('\n')[linea - 1]; } catch { return null; }
  // Con cero o varias coincidencias no se sabe cuál cambiar.
  if (!fuente || [...fuente.matchAll(re)].length !== 1) return null;
  return { archivo, linea, antes: fuente.trim(), despues: fuente.replace(re, por).trim() };
}

/** `exit 1`, `sys.exit(1)`, `process.exit(1)`, `return 1`... con código 2. */
export const cambioDeCodigo = (raiz, archivo, linea, codigo) =>
  editar(raiz, archivo, linea, new RegExp(`\\b((?:exit|SystemExit)(?:\\s+|\\s*\\(\\s*)|return\\s+)${codigo}\\b`, 'g'), (_, antes) => `${antes}2`);

/** Quita del final de "command" lo que tapa el código del guion. */
export const cambioDeComando = (raiz, hook) =>
  (Array.isArray(hook.args) ? null : editar(raiz, hook.archivo, hook.linea, /\s*(?:\|\|\s*(?:true|:)|;\s*exit 0)\s*(?="\s*[,}]?)/g, ''));
