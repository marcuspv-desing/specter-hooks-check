// Lector parcial de Python: bloques por sangría, print, sys.exit y funciones.
import { argumentos, codigoDe, partir, textoDe } from './comun.js';
import { marcarAveria } from '../caminos.js';

/** Une las líneas físicas en líneas lógicas y quita los comentarios. */
function lineasLogicas(src) {
  const out = [];
  let i = 0, linea = 1, prof = 0, buf = '', ini = 1;
  const cierra = () => { if (buf.trim()) out.push({ sangria: /^[ \t]*/.exec(buf)[0].replace(/\t/g, '        ').length, s: buf.trim(), linea: ini }); buf = ''; };
  while (i < src.length) {
    const c = src[i];
    if (!buf.trim() && c !== '\n') ini = linea;
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    const q = /^("""|'''|"|')/.exec(src.slice(i, i + 3))?.[0];
    if (q) {
      let j = i + q.length;
      while (j < src.length && !src.startsWith(q, j)) { if (src[j] === '\\') j++; if (q.length === 1 && src[j] === '\n') break; j++; }
      const s = src.slice(i, j + q.length);
      linea += (s.match(/\n/g) ?? []).length;
      buf += s; i = j + q.length;
      continue;
    }
    if (c === '\\' && src[i + 1] === '\n') { i += 2; linea++; buf += ' '; continue; }
    if ('([{'.includes(c)) prof++;
    if (')]}'.includes(c)) prof = Math.max(0, prof - 1);
    if (c === '\n') { linea++; if (prof === 0) cierra(); else buf += ' '; i++; continue; }
    if (c !== '\r') buf += c;
    i++;
  }
  cierra();
  return out;
}

/** Posición de los dos puntos que abren el bloque. */
function dosPuntos(s) {
  let prof = 0, q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if ('([{'.includes(c)) prof++;
    else if (')]}'.includes(c)) prof--;
    else if (c === ':' && prof === 0 && s[i + 1] !== '=') return i;
  }
  return -1;
}

export function leerPython(src) {
  const L = lineasLogicas(src.replace(/\r\n/g, '\n'));
  const funciones = new Set(L.map((l) => /^(?:async\s+)?def\s+(\w+)/.exec(l.s)?.[1]).filter(Boolean));
  let p = 0;

  function bloque(sangria, enTry) {
    const out = [];
    while (p < L.length && L[p].sangria >= sangria) out.push(...sentencia(L[p].sangria, enTry));
    return out;
  }

  function cuerpo(sangria, enTry) { // tras una cabecera terminada en ':'
    const l = L[p++];
    const resto = l.s.slice(dosPuntos(l.s) + 1).trim();
    if (resto) return partir(resto, ';').flatMap((s) => simple(s, l.linea, enTry));
    return p < L.length && L[p].sangria > sangria ? bloque(L[p].sangria, enTry) : [];
  }

  const es = (re, sangria) => p < L.length && L[p].sangria === sangria && re.test(L[p].s);

  function sentencia(sangria, enTry) {
    const { s, linea } = L[p];
    if (/^if\s+__name__\s*==/.test(s)) return cuerpo(sangria, enTry);
    if (/^if\b/.test(s)) {
      const ramas = [cuerpo(sangria, enTry)];
      while (es(/^elif\b/, sangria)) ramas.push(cuerpo(sangria, enTry));
      const exhaustiva = es(/^else\b/, sangria);
      if (exhaustiva) ramas.push(cuerpo(sangria, enTry));
      return [{ t: 'ramas', ramas, exhaustiva }];
    }
    if (/^try\b/.test(s)) {
      const prueba = cuerpo(sangria, true);
      const ramas = [prueba];
      while (es(/^except\b/, sangria)) ramas.push(marcarAveria(cuerpo(sangria, enTry)));
      if (es(/^else\b/, sangria)) prueba.push(...cuerpo(sangria, enTry));
      const final = es(/^finally\b/, sangria) ? cuerpo(sangria, enTry) : [];
      return [{ t: 'ramas', ramas, exhaustiva: true }, ...final];
    }
    const def = /^(?:async\s+)?def\s+(\w+)/.exec(s);
    if (def) {
      const params = partir(argumentos(s, 0).dentro, ',').map((a) => a.split(/[:=]/)[0].trim());
      return [{ t: 'def', nombre: def[1], params, cuerpo: cuerpo(sangria, false) }];
    }
    if (/^(?:async\s+)?(?:for|while)\b/.test(s)) {
      const c = cuerpo(sangria, enTry);
      const sino = es(/^else\b/, sangria) ? cuerpo(sangria, enTry) : [];
      return [{ t: 'ramas', ramas: [c], exhaustiva: false }, ...sino];
    }
    if (/^(?:async\s+)?with\b/.test(s)) return cuerpo(sangria, enTry);
    if (/^match\b.*:$/.test(s)) {
      p++;
      const ramas = [];
      while (p < L.length && L[p].sangria > sangria) ramas.push(cuerpo(L[p].sangria, enTry));
      return [{ t: 'ramas', ramas, exhaustiva: false }];
    }
    if (/^class\b/.test(s)) { cuerpo(sangria, false); return []; }
    p++;
    return partir(s, ';').flatMap((x) => simple(x, linea, enTry));
  }

  function llamadas(s, linea) {
    const m = /^(?:await\s+)?(\w+)\s*\(/.exec(s);
    if (!m || !funciones.has(m[1])) return null;
    const args = partir(argumentos(s, 0).dentro, ',').map((a) => textoDe(a.replace(/^\w+\s*=(?!=)\s*/, '')).texto);
    return { t: 'llamada', nombre: m[1], args, linea };
  }

  function salir(expr, linea) {
    const e = expr.trim();
    const ll = llamadas(e, linea);
    if (ll) return [ll, { t: 'exit', codigo: { ultimo: true }, linea }];
    // sys.exit("texto") escribe el texto en stderr y sale con 1.
    if (/^[rfbu]{0,2}["']/i.test(e)) return [{ t: 'out', canal: 'stderr', ...textoDe(e), linea }, { t: 'exit', codigo: 1, linea }];
    return [{ t: 'exit', codigo: codigoDe(e), linea }];
  }

  function simple(s, linea, enTry) {
    const sal = /^(?:(?:sys|os)\.)?_?(?:exit|quit)\s*\(/.exec(s) ?? /^raise\s+SystemExit\b/.exec(s);
    if (sal) return salir(s.includes('(') ? argumentos(s, 0).dentro : '', linea);
    if (/^raise\b/.test(s)) {
      if (enTry) return [{ t: 'exit', codigo: null, linea }];
      const texto = s.includes('(') ? argumentos(s, 0).dentro : '';
      return [{ t: 'out', canal: 'stderr', ...textoDe(texto), linea }, { t: 'exit', codigo: 1, linea }];
    }
    if (/^print\s*\(/.test(s)) {
      const args = partir(argumentos(s, 0).dentro, ',');
      const file = args.find((a) => /^file\s*=/.test(a));
      const canal = !file || /stdout/.test(file) ? 'stdout' : /stderr/.test(file) ? 'stderr' : 'nada';
      const textos = args.filter((a) => !/^(file|end|sep|flush)\s*=/.test(a)).map(textoDe);
      return [{ t: 'out', canal, texto: textos.map((t) => t.texto).join(' '), estructura: textos.some((t) => t.estructura), linea }];
    }
    const w = /^sys\.(stdout|stderr)\.write\s*\(/.exec(s);
    if (w) return [{ t: 'out', canal: w[1], ...textoDe(argumentos(s, 0).dentro), linea }];
    if (/^json\.dump\s*\(.*sys\.stdout/s.test(s)) return [{ t: 'out', canal: 'stdout', ...textoDe(partir(argumentos(s, 0).dentro, ',')[0]), estructura: true, linea }];
    if (/^return\b/.test(s)) {
      const ll = llamadas(s.slice(6).trim(), linea);
      return ll ? [ll, { t: 'return', codigo: { ultimo: true }, linea: undefined }] : [{ t: 'return', codigo: codigoDe(s.slice(6)), linea }];
    }
    const ll = llamadas(s, linea);
    if (ll) return [ll];
    const a = /^(\w+)(?:\s*:[^=]+)?\s*=(?!=)\s*([\s\S]+)$/.exec(s);
    if (a) {
      const dentro = llamadas(a[2], linea);
      return [...(dentro ? [dentro] : []), { t: 'set', nombre: a[1], texto: textoDe(a[2]).texto }];
    }
    return [];
  }

  const nodos = L.length ? bloque(0, false) : [];
  nodos.lenguaje = 'python';
  return nodos;
}
