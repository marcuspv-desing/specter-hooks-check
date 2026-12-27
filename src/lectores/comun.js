// Utilidades compartidas por los lectores de Python y JavaScript.

/** Separa por un carácter al nivel cero de paréntesis, fuera de comillas. */
export function partir(texto, sep) {
  const partes = [];
  let prof = 0, ini = 0, q = null;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') q = c;
    else if ('([{'.includes(c)) prof++;
    else if (')]}'.includes(c)) prof--;
    else if (c === sep && prof === 0) { partes.push(texto.slice(ini, i)); ini = i + 1; }
  }
  partes.push(texto.slice(ini));
  return partes.map((s) => s.trim()).filter(Boolean);
}

/** Si `texto` empieza por `nombre(`, devuelve los argumentos de esa llamada. */
export function argumentos(texto, desde) {
  const abre = texto.indexOf('(', desde);
  let prof = 0, q = null;
  for (let i = abre; i < texto.length; i++) {
    const c = texto[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') q = c;
    else if ('([{'.includes(c)) prof++;
    else if (')]}'.includes(c) && --prof === 0) return { dentro: texto.slice(abre + 1, i), fin: i + 1 };
  }
  return { dentro: texto.slice(abre + 1), fin: texto.length };
}

/** Texto de una expresión: literales sin comillas y variables marcadas. */
export function textoDe(expr) {
  const e = expr.trim();
  const lit = /^[rfbu]{0,2}("""|'''|"|'|`)([\s\S]*)\1$/i.exec(e);
  if (lit && !lit[2].replace(/\\./g, '').includes(lit[1])) {
    const texto = lit[2].replace(/\\n/g, '\n').replace(/\\(["'`\\])/g, '$1');
    return { texto, estructura: false };
  }
  // Marca los identificadores sueltos para poder sustituir su valor conocido.
  let r = '', q = null;
  for (let i = 0; i < e.length; i++) {
    const c = e[i];
    if (q) { r += c; if (c === '\\') r += e[++i] ?? ''; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; r += c; continue; }
    const id = /^[A-Za-z_]\w*/.exec(e.slice(i));
    if (id && !/[\w.]/.test(e[i - 1] ?? '')) {
      const clave = /^\s*:/.test(e.slice(i + id[0].length));
      r += clave ? id[0] : `\u0001${id[0]}\u0002`;
      i += id[0].length - 1;
    } else r += c;
  }
  return { texto: r, estructura: /[{]|dumps|stringify/.test(e) || /^\w+$/.test(e) };
}

export const codigoDe = (expr) => {
  const e = (expr ?? '').trim();
  if (e === '' || e === 'None' || e === 'undefined' || e === 'False') return 0;
  if (e === 'True') return 1;
  if (/^\d+$/.test(e)) return Number(e) & 255;
  if (/^[A-Za-z_]\w*$/.test(e)) return { variable: e };
  return null;
};
