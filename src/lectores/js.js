// Lector parcial de JavaScript: bloques por llaves, console, process.exit.
import { argumentos, codigoDe, partir, textoDe } from './comun.js';
import { marcarAveria } from '../caminos.js';

/** Sustituye los comentarios por espacios para conservar las líneas. */
function sinComentarios(src) {
  let r = '', q = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { r += c; if (c === '\\') r += src[++i] ?? ''; else if (c === q || (q !== '`' && c === '\n')) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; r += c; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; r += '\n'; continue; }
    if (c === '/' && src[i + 1] === '*') { const f = src.indexOf('*/', i + 2); const fin = f < 0 ? src.length : f + 2; r += src.slice(i, fin).replace(/[^\n]/g, ' '); i = fin - 1; continue; }
    if (c === '/' && /(?:^|[(,=:[!&|?{};\n]|return)\s*$/.test(r.slice(-12))) { // expresión regular literal
      let clase = false, j = i + 1;
      for (; j < src.length && src[j] !== '\n'; j++) {
        if (src[j] === '\\') j++; else if (src[j] === '[') clase = true; else if (src[j] === ']') clase = false; else if (src[j] === '/' && !clase) break;
      }
      r += `0${' '.repeat(Math.max(0, j - i))}`; i = j;
      continue;
    }
    r += c;
  }
  return r;
}

export function leerJs(fuente) {
  const src = sinComentarios(fuente.replace(/\r\n/g, '\n').replace(/^#!.*/, ''));
  const funciones = new Set([...src.matchAll(/\bfunction\s*\*?\s*(\w+)\s*\(|\b(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:function\b|\([^()]*\)\s*=>|\w+\s*=>)/g)].map((m) => m[1] ?? m[2]));
  let i = 0;
  const lineaEn = (pos) => src.slice(0, pos).split('\n').length;
  const blancos = () => { while (i < src.length && /[\s;]/.test(src[i])) i++; };
  const mira = (re) => re.exec(src.slice(i, i + 200));

  function parentesis() { const a = argumentos(src, i); i = a.fin; return a.dentro; }

  function bloque() { // tras '{'
    const out = [];
    for (;;) {
      blancos();
      if (i >= src.length) return out;
      if (src[i] === '}') { i++; return out; }
      const antes = i;
      out.push(...sentencia(false));
      if (i === antes) i++;
    }
  }

  let enTry = 0;
  function cuerpo() {
    blancos();
    if (src[i] === '{') { i++; return bloque(); }
    return sentencia();
  }

  function sentencia() {
    blancos();
    if (src[i] === '{') { i++; return bloque(); }
    let m;
    if (mira(/^if\s*\(/)) {
      parentesis();
      const ramas = [cuerpo()];
      blancosSino();
      if (mira(/^else\b/)) { i += 4; ramas.push(cuerpo()); return [{ t: 'ramas', ramas, exhaustiva: true }]; }
      return [{ t: 'ramas', ramas, exhaustiva: false }];
    }
    if (mira(/^(?:for|while)\b/)) { parentesis(); return [{ t: 'ramas', ramas: [cuerpo()], exhaustiva: false }]; }
    if (mira(/^switch\s*\(/)) {
      parentesis(); blancos(); i++;
      const ramas = [];
      let exhaustiva = false;
      for (;;) {
        blancos();
        if (i >= src.length || src[i] === '}') { i++; break; }
        if ((m = mira(/^(case\b[^:]*|default\s*):/))) { if (m[1].startsWith('default')) exhaustiva = true; i += m[0].length; ramas.push([]); continue; }
        const antes = i;
        (ramas.at(-1) ?? []).push(...sentencia());
        if (i === antes) i++;
      }
      return [{ t: 'ramas', ramas, exhaustiva }];
    }
    if (mira(/^try\s*\{/)) {
      i = src.indexOf('{', i) + 1;
      enTry++;
      const ramas = [bloque()];
      enTry--;
      blancos();
      if (mira(/^catch\b/)) { i += 5; blancos(); if (src[i] === '(') parentesis(); ramas.push(marcarAveria(cuerpo())); blancos(); }
      let final = [];
      if (mira(/^finally\b/)) { i += 7; final = cuerpo(); }
      return [{ t: 'ramas', ramas, exhaustiva: true }, ...final];
    }
    if ((m = mira(/^(?:export\s+)?(?:async\s+)?function\s*\*?\s*(\w+)\s*\(/))) {
      const params = nombres(parentesis());
      return [definir(m[1], params)];
    }
    if ((m = mira(/^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:function\s*\w*\s*(?=\()|(?=\([^()]*\)\s*=>)|(\w+)\s*=>)/))) {
      i += m[0].length;
      let params = m[2] ? [m[2]] : nombres(parentesis());
      const f = mira(/^\s*=>/);
      if (f) i += f[0].length;
      return [definir(m[1], params)];
    }
    return expresion();
  }
  const blancosSino = () => { const g = i; blancos(); if (!mira(/^else\b/)) i = g; };
  const nombres = (s) => partir(s, ',').map((a) => a.split('=')[0].trim());
  function definir(nombre, params) {
    const t = enTry; enTry = 0;
    const c = cuerpo();
    enTry = t;
    return { t: 'def', nombre, params, cuerpo: c };
  }

  /** Lee hasta el fin de la sentencia; las funciones anónimas se analizan dentro. */
  function expresion() {
    const ini = i;
    const linea = lineaEn(ini);
    const internos = [];
    let prof = 0, q = null;
    for (; i < src.length; i++) {
      const c = src[i];
      if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
      if (c === '"' || c === "'" || c === '`') { q = c; continue; }
      if (c === '{' && /(?:=>|\bfunction\s*\w*\s*\([^()]*\))\s*$/.test(src.slice(Math.max(ini, i - 200), i))) {
        i++;
        const enCatch = /\.catch\(\s*(?:async\s*)?[^()]*\(?[^()]*\)?[^()]*$/.test(src.slice(ini, i - 1));
        const c = bloque();
        internos.push({ t: 'bloque', cuerpo: enCatch ? marcarAveria(c) : c });
        i--;
        continue;
      }
      if ('([{'.includes(c)) prof++;
      else if (')]}'.includes(c)) { if (prof === 0) break; prof--; } else if (prof === 0 && c === ';') break;
      else if (prof === 0 && c === '\n' && !/^\s*[.?:&|+)\]}=]/.test(src.slice(i + 1, i + 80)) && !/[=,+&|?:(.]\s*$/.test(src.slice(ini, i))) break;
    }
    const s = src.slice(ini, i).trim();
    return internos.length ? internos : simple(s, linea);
  }

  const llamada = (s, linea) => {
    const m = /^(?:await\s+|void\s+)?(\w+)\s*\(/.exec(s);
    if (!m || !funciones.has(m[1])) return null;
    return { t: 'llamada', nombre: m[1], args: partir(argumentos(s, 0).dentro, ',').map((a) => textoDe(a).texto), linea };
  };

  function simple(s, linea) {
    let m = /^(?:return\s+)?process\.exit\s*\(/.exec(s);
    if (m) {
      const e = argumentos(s, 0).dentro.trim();
      const ll = llamada(e, linea);
      if (ll) return [ll, { t: 'exit', codigo: { ultimo: true }, linea }];
      return e ? [{ t: 'exit', codigo: codigoDe(e), linea }] : [{ t: 'exit', codigo: 0, linea }];
    }
    m = /^process\.exitCode\s*=\s*(.+)$/.exec(s);
    if (m) { const c = codigoDe(m[1]); return [{ t: 'codigoFinal', codigo: typeof c === 'number' ? c : null }]; }
    if (/^throw\b/.test(s)) {
      if (enTry) return [{ t: 'exit', codigo: null, linea }];
      return [{ t: 'out', canal: 'stderr', ...textoDe(s.includes('(') ? argumentos(s, 0).dentro : s.slice(5)), linea }, { t: 'exit', codigo: 1, linea }];
    }
    m = /^(?:console\.(log|info|debug|error|warn)|process\.(stdout|stderr)\.write)\s*\(/.exec(s);
    if (m) {
      const canal = m[2] ?? (['error', 'warn'].includes(m[1]) ? 'stderr' : 'stdout');
      const textos = partir(argumentos(s, 0).dentro, ',').map(textoDe);
      return [{ t: 'out', canal, texto: textos.map((t) => t.texto).join(' '), estructura: textos.some((t) => t.estructura), linea }];
    }
    if (/^return\b/.test(s)) {
      const e = s.slice(6).trim();
      const interna = /^(?:process|console)\./.test(e) ? simple(e, linea) : null;
      const ll = llamada(e, linea);
      return [...(interna ?? (ll ? [ll] : [])), { t: 'return', codigo: ll ? { ultimo: true } : codigoDe(e), linea: ll ? undefined : linea }];
    }
    const ll = llamada(s, linea);
    if (ll) return [ll];
    m = /^(?:(?:const|let|var)\s+)?(\w+)\s*=(?![=>])\s*([\s\S]+)$/.exec(s);
    if (m) {
      const dentro = llamada(m[2], linea);
      return [...(dentro ? [dentro] : []), { t: 'set', nombre: m[1], texto: textoDe(m[2]).texto }];
    }
    return [];
  }

  const nodos = [];
  while (i < src.length) {
    blancos();
    if (i >= src.length) break;
    const antes = i;
    nodos.push(...sentencia());
    if (i === antes) i++;
  }
  nodos.lenguaje = 'js';
  return nodos;
}
