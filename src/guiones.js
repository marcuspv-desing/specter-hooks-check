// Localiza y lee los guiones que usa un hook. Solo lee: nunca ejecuta.
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, relative, resolve } from 'node:path';
import { leerJs } from './lectores/js.js';
import { leerPython } from './lectores/python.js';
import { leerShell } from './lectores/shell.js';

const MAX_BYTES = 1024 * 1024;
const LECTORES = { shell: leerShell, python: leerPython, js: leerJs };

function lenguajeDe(nombre) {
  const n = nombre.split('/').pop();
  if (/^(?:ba|z|da|k)?sh$|\.(?:sh|bash|zsh)$/.test(n)) return 'shell';
  if (/^python[\d.]*$|\.py$/.test(n)) return 'python';
  if (/^(?:node|bun|deno)$|\.[cm]?js$/.test(n)) return 'js';
  return null;
}
const esInterprete = (n) => /^(?:(?:ba|z|da|k)?sh|python[\d.]*|node|bun|deno|ruby|perl|php)$/.test(n.split('/').pop());

/** Sustituye las variables conocidas; null si queda alguna sin resolver. */
function expandir(palabra, raiz, conShell) {
  let s = palabra.replace(/\$\{CLAUDE_PROJECT_DIR(?::-[^}]*)?\}/g, () => raiz);
  if (conShell) {
    s = s.replace(/\$CLAUDE_PROJECT_DIR\b/g, () => raiz).replace(/\$\{HOME\}|\$HOME\b/g, homedir).replace(/^~(?=\/)/, homedir);
  }
  return /[$`*?\u0001]/.test(s) ? null : s;
}

/**
 * Identifica el guion de una orden: { ruta, directa, lenguaje, fijo, interprete }
 * o { codigo, lenguaje } si va en línea (`bash -c`, `node -e`). null si no hay.
 */
export function guionDe(palabras, raiz, conShell = true) {
  let w = [...palabras];
  for (;;) { // prefijos que solo lanzan otra orden
    if (['env', 'nice', 'nohup', 'time'].includes(w[0])) { w.shift(); while (/^-|^\w+=/.test(w[0] ?? '')) w.shift(); }
    else if (w[0] === 'timeout') { w.shift(); while (/^-/.test(w[0] ?? '')) w.shift(); w.shift(); } else break;
  }
  if (!w.length) return null;
  let palabra = w[0];
  let interprete = null;
  if (esInterprete(w[0])) {
    interprete = w[0].split('/').pop();
    const i = w.findIndex((a, k) => k > 0 && a !== 'run' && !/^-/.test(a));
    const c = w.findIndex((a, k) => k > 0 && /^-\w*[ce]$/.test(a));
    if (c > 0 && (i < 0 || c < i) && lenguajeDe(w[0])) {
      const enLinea = lenguajeDe(w[0]) !== 'shell' || /c$/.test(w[c]);
      if (enLinea) return { codigo: w[c + 1] ?? '', lenguaje: lenguajeDe(w[0]) };
    }
    if (i < 0 || w.slice(1, i).includes('-m')) return null;
    palabra = w[i];
  } else if (!/\//.test(palabra)) return null; // un programa del PATH
  const ruta = expandir(palabra, raiz, conShell);
  if (ruta === null) return null;
  const abs = resolve(raiz, ruta);
  const rel = relative(raiz, abs).replace(/\\/g, '/');
  const dentro = !rel.startsWith('..') && !isAbsolute(rel);
  return {
    ruta: abs, visible: dentro ? rel : ruta, dentro, interprete, directa: !interprete,
    relativa: !isAbsolute(ruta), lenguaje: lenguajeDe(ruta) ?? (interprete && lenguajeDe(interprete)),
  };
}

export function estado(ruta) {
  try { return statSync(ruta); } catch { return null; }
}

/** Nodos del guion, o null si no existe, es muy grande o no se sabe leer. */
export function leerGuion(g) {
  if (g.codigo !== undefined) return LECTORES[g.lenguaje](g.codigo);
  const info = estado(g.ruta);
  if (!info?.isFile() || info.size > MAX_BYTES) return null;
  const src = readFileSync(g.ruta, 'utf8').replace(/^\uFEFF/, '');
  const shebang = /^#!.*?([\w.]+)(?:\s+-\S+)*\s*$/m.exec(src.split('\n', 1)[0]);
  const lenguaje = g.interprete ? lenguajeDe(g.interprete) : (shebang && lenguajeDe(shebang[1])) || g.lenguaje || (src.includes('\0') ? null : 'shell');
  if (!lenguaje || src.includes('\0')) return null;
  return LECTORES[lenguaje](src);
}
