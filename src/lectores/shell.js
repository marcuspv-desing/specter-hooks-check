// Lector parcial de sh/bash: lo justo para seguir mensajes y códigos de salida.

const RESERVADAS = new Set(['if', 'then', 'elif', 'else', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac', '{', '}', 'function', 'select']);

function tokens(src, lineaBase) {
  const toks = [];
  const pendientes = [];
  let i = 0;
  let linea = lineaBase;

  // Salta un tramo equilibrado `$( ... )` o `${ ... }` y devuelve su texto.
  const equilibrado = (abre, cierra) => {
    const ini = i;
    let prof = 0;
    while (i < src.length) {
      const c = src[i];
      if (c === '\n') linea++;
      if (c === '\\') { i += 2; continue; }
      if (c === "'") { i++; while (i < src.length && src[i] !== "'") { if (src[i] === '\n') linea++; i++; } i++; continue; }
      if (c === abre) prof++;
      if (c === cierra && --prof === 0) { i++; break; }
      i++;
    }
    return src.slice(ini, i);
  };

  while (i < src.length) {
    const c = src[i];
    if (c === '\\' && src[i + 1] === '\n') { i += 2; linea++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '\n') {
      toks.push({ t: 'op', v: '\n', linea });
      i++; linea++;
      while (pendientes.length) {
        const h = pendientes.shift();
        const cuerpo = [];
        while (i < src.length) {
          let f = src.indexOf('\n', i);
          if (f < 0) f = src.length;
          const l = src.slice(i, f).replace(/\r$/, '');
          i = f + 1; linea++;
          if ((h.tab ? l.replace(/^\t+/, '') : l) === h.fin) break;
          cuerpo.push(l);
        }
        h.tok.texto = cuerpo.join('\n');
      }
      continue;
    }
    const redir = /^(\d?|&)(<<<|<<-?|<|>>|>\||>)(&?)/.exec(src.slice(i, i + 5));
    if (redir && !(redir[1] === '&' && !redir[2].startsWith('>')) && !/^<\(|^>\(/.test(src.slice(i, i + 2))) {
      i += redir[0].length;
      toks.push({ t: 'redir', fd: redir[1], op: redir[2], dup: !!redir[3], linea });
      continue;
    }
    if (src.startsWith('((', i)) { equilibrado('(', ')'); toks.push({ t: 'word', v: '((', linea, raw: '((' }); continue; }
    const op = /^(;;&?|;&|&&|\|\||\|&|[;&|()])/.exec(src.slice(i, i + 3));
    if (op) { toks.push({ t: 'op', v: op[0], linea }); i += op[0].length; continue; }
    if (/^\[\[\s/.test(src.slice(i, i + 3))) {
      const f = src.indexOf(']]', i);
      const tramo = src.slice(i, f < 0 ? src.length : f + 2);
      toks.push({ t: 'word', v: '[[', raw: '[[', linea });
      linea += (tramo.match(/\n/g) ?? []).length;
      i += tramo.length;
      continue;
    }

    // Palabra, posiblemente con comillas y expansiones.
    const l0 = linea;
    let v = '';
    let citada = false;
    const ini = i;
    while (i < src.length && !/[\s;&|()<>]/.test(src[i])) {
      const d = src[i];
      if (d === "'" || (d === '$' && src[i + 1] === "'")) {
        const ansi = d === '$';
        citada = true; i += ansi ? 2 : 1;
        while (i < src.length && src[i] !== "'") { if (src[i] === '\n') linea++; if (ansi && src[i] === '\\') { v += src[i + 1] === 'n' ? '\n' : src[i + 1]; i += 2; } else v += src[i++]; }
        i++;
      } else if (d === '"') {
        citada = true; i++;
        while (i < src.length && src[i] !== '"') {
          if (src[i] === '\\' && /["\\$`\n]/.test(src[i + 1] ?? '')) { if (src[i + 1] !== '\n') v += src[i + 1]; else linea++; i += 2; }
          else if (src[i] === '$' && src[i + 1] === '(') { i++; v += `$${equilibrado('(', ')')}`; }
          else { if (src[i] === '\n') linea++; v += src[i++]; }
        }
        i++;
      } else if (d === '$' && (src[i + 1] === '(' || src[i + 1] === '{')) {
        i++;
        v += `$${src[i] === '(' ? equilibrado('(', ')') : equilibrado('{', '}')}`;
      } else if (d === '`') {
        const f = src.indexOf('`', i + 1);
        const fin = f < 0 ? src.length : f + 1;
        v += src.slice(i, fin); i = fin;
      } else if (d === '\\') { v += src[i + 1] ?? ''; i += 2; } else { v += d; i++; }
    }
    if (i === ini) { i++; continue; }
    const tok = { t: 'word', v, raw: src.slice(ini, i), citada, linea: l0 };
    toks.push(tok);
    const prev = toks.at(-2);
    if (prev?.t === 'redir' && prev.op.startsWith('<<') && prev.op !== '<<<') {
      pendientes.push({ tok: prev, fin: v, tab: prev.op === '<<-' });
    }
  }
  return toks;
}

export function leerShell(src, lineaBase = 1) {
  const T = tokens(src, lineaBase);
  let p = 0;
  const es = (v) => T[p] && !T[p].citada && T[p].t !== 'redir' && T[p].v === v;
  const saltos = () => { while (T[p]?.t === 'op' && ['\n', ';', '&'].includes(T[p].v)) p++; };

  function lista(...fines) {
    const out = [];
    for (;;) {
      saltos();
      if (p >= T.length || fines.some(es)) return out;
      const antes = p;
      const n = cadena();
      if (n) out.push(n);
      if (p === antes) p++; // Token inesperado: se ignora y se sigue.
    }
  }

  function cadena() {
    const items = [tuberia()];
    const ops = [];
    while (es('&&') || es('||')) {
      ops.push(T[p++].v);
      while (es('\n')) p++;
      items.push(tuberia());
    }
    return ops.length ? { t: 'cadena', items, ops } : items[0];
  }

  function tuberia() {
    let negada = false;
    if (es('!')) { negada = true; p++; }
    const partes = [orden()];
    while (es('|') || es('|&')) { p++; while (es('\n')) p++; partes.push(orden()); }
    if (negada) return { t: 'opaco' };
    if (partes.length === 1) return partes[0];
    const ultima = partes.at(-1);
    const nombre = ultima.palabras?.[0];
    if (['tee', 'cat'].includes(nombre) || (nombre === 'logger' && partes[0].t === 'cmd')) {
      // El código de una tubería es el de su última orden, no el del guion.
      if (partes[0].t === 'cmd') return { ...partes[0], tapado: !/pipefail/.test(src) };
      if (partes[0].t === 'out') return { ...partes[0], canal: ultima.redir?.stdout ?? 'stdout' };
    }
    return ultima.t === 'out' && ultima.estructura ? ultima : { t: 'opaco' };
  }

  function redirecciones(redir) {
    while (T[p]?.t === 'redir') {
      const r = T[p++];
      const destino = T[p]?.t === 'word' ? T[p++].v : '';
      if (r.op.startsWith('<')) { if (r.texto !== undefined) redir.heredoc = r.texto; else if (r.op === '<<<') redir.heredoc = destino; continue; }
      const canal = r.dup || /^&\d$/.test(destino)
        ? (destino.endsWith('2') ? (redir.stderr ?? 'stderr') : (redir.stdout ?? 'stdout'))
        : destino === '/dev/stderr' ? 'stderr' : destino === '/dev/stdout' ? 'stdout' : 'nada';
      if (r.fd === '&') { redir.stdout = canal; redir.stderr = canal; } else redir[r.fd === '2' ? 'stderr' : 'stdout'] = canal;
    }
    return redir;
  }

  const conRedir = (nodo) => {
    const redir = redirecciones({});
    if (!redir.stdout && !redir.stderr) return nodo;
    const aplica = (n) => {
      if (n.t === 'out') return { ...n, canal: redir[n.canal] ?? n.canal };
      if (n.ramas) return { ...n, ramas: n.ramas.map((r) => r.map(aplica)) };
      if (n.items) return { ...n, items: n.items.map(aplica) };
      if (n.cuerpo) return { ...n, cuerpo: n.cuerpo.map(aplica) };
      return n;
    };
    return aplica(nodo);
  };

  function orden() {
    const tok = T[p];
    if (!tok) return { t: 'opaco' };
    if (es('(')) { p++; const cuerpo = lista(')'); p++; return conRedir({ t: 'sub', cuerpo }); }
    if (es('{')) { p++; const cuerpo = lista('}'); p++; return conRedir({ t: 'ramas', ramas: [cuerpo], exhaustiva: true }); }
    if (es('if')) return conRedir(si());
    if (es('while') || es('until')) { p++; lista('do'); p++; const c = lista('done'); p++; return conRedir({ t: 'ramas', ramas: [c], exhaustiva: false }); }
    if (es('for') || es('select')) { while (p < T.length && !es('do')) p++; p++; const c = lista('done'); p++; return conRedir({ t: 'ramas', ramas: [c], exhaustiva: false }); }
    if (es('case')) return conRedir(caso());
    if (es('function')) { p++; const nombre = T[p++]?.v; if (es('(')) p += 2; return funcion(nombre); }
    if (tok.t === 'word' && T[p + 1]?.v === '(' && T[p + 1].t === 'op' && T[p + 2]?.v === ')') { p += 3; return funcion(tok.v); }
    return simple();
  }

  function funcion(nombre) {
    while (es('\n')) p++;
    const cuerpo = orden();
    return { t: 'def', nombre, cuerpo: [cuerpo] };
  }

  function si() {
    const ramas = [];
    let exhaustiva = false;
    p++;
    lista('then'); p++;
    ramas.push(lista('elif', 'else', 'fi'));
    while (es('elif')) { p++; lista('then'); p++; ramas.push(lista('elif', 'else', 'fi')); }
    if (es('else')) { p++; exhaustiva = true; ramas.push(lista('fi')); }
    p++;
    return { t: 'ramas', ramas, exhaustiva };
  }

  function caso() {
    const ramas = [];
    let exhaustiva = false;
    while (p < T.length && !es('in')) p++;
    p++;
    for (;;) {
      saltos();
      if (p >= T.length || es('esac')) break;
      if (es('(')) p++;
      const patron = [];
      while (p < T.length && !es(')')) patron.push(T[p++].v);
      p++;
      if (patron.join('') === '*') exhaustiva = true;
      ramas.push(lista(';;', ';&', ';;&', 'esac'));
      if (!es('esac')) p++;
    }
    p++;
    return { t: 'ramas', ramas, exhaustiva };
  }

  function simple() {
    const linea = T[p].linea;
    const w = [];
    const redir = {};
    while (p < T.length) {
      if (T[p].t === 'redir') { redirecciones(redir); continue; }
      if (T[p].t === 'op') break;
      if (!w.length && !T[p].citada && RESERVADAS.has(T[p].v)) break;
      w.push(T[p++]);
    }
    const asigna = [];
    while (w.length && /^\w+\+?=/.test(w[0].raw)) asigna.push(w.shift());
    if (!w.length) {
      const sets = asigna.map((a) => {
        const [, nombre, texto] = /^(\w+)\+?=(.*)$/s.exec(a.v);
        return { t: 'set', nombre, texto: texto || (redir.heredoc ?? ''), estado: /\$\(|`/.test(texto) ? null : 0 };
      });
      return sets.length === 1 ? sets[0] : { t: 'ramas', ramas: [sets], exhaustiva: true };
    }
    let palabras = w.map((x) => x.v);
    while (['command', 'builtin', 'exec'].includes(palabras[0]) && palabras.length > 1 && !palabras[1].startsWith('-')) palabras = palabras.slice(1);
    const [nombre, ...args] = palabras;
    const canal = redir.stdout ?? 'stdout';
    const out = (texto, estructura) => ({ t: 'out', canal, texto, estructura, linea });
    const numero = (a) => (a === undefined || a === '$?' ? { ultimo: true } : /^\d+$/.test(a) ? Number(a) & 255 : /^\$\{?\w+\}?$/.test(a) ? { variable: a.replace(/[${}]/g, '') } : null);

    if (['local', 'export', 'declare', 'readonly', 'typeset'].includes(nombre)) {
      const sets = args.filter((a) => /^\w+=/.test(a)).map((a) => ({ t: 'set', nombre: a.split('=')[0], texto: a.slice(a.indexOf('=') + 1) }));
      return { t: 'ramas', ramas: [sets], exhaustiva: true };
    }
    if (nombre === 'exit') return { t: 'exit', codigo: numero(args[0]), linea };
    if (nombre === 'return') return { t: 'return', codigo: numero(args[0]), linea };
    if (nombre === ':' || nombre === 'true') return { t: 'set', nombre: '_', texto: '' };
    if (nombre === 'false') return { t: 'sub', cuerpo: [{ t: 'exit', codigo: 1, linea }] };
    if (nombre === 'echo') return out(args.filter((a, i) => !(i === 0 && /^-[neE]+$/.test(a))).join(' '));
    if (nombre === 'printf') return out(/%/.test(args[0] ?? '') && args.length > 1 ? args.slice(1).join(' ') : (args[0] ?? '').replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/%%/g, '%'));
    if (nombre === 'cat' && redir.heredoc !== undefined && args.every((a) => a === '-')) return out(redir.heredoc);
    if (nombre === 'jq' && (args.some((a) => /^-\w*n/.test(a) || a === '--null-input') || args.some((a) => /permissionDecision|hookSpecificOutput/.test(a)))) return out(args.join(' '), true);
    if (nombre === '((' || nombre === '[[' || nombre === '[' || nombre === 'test') return { t: 'opaco' };
    if (/^[\w-]+$/.test(nombre) && definida(nombre)) return { t: 'llamada', nombre, args, linea };
    return { t: 'cmd', palabras, redir, linea };
  }

  const nombres = new Set(T.filter((t, i) => t.t === 'word' && (T[i - 1]?.v === 'function' || (T[i + 1]?.v === '(' && T[i + 2]?.v === ')'))).map((t) => t.v));
  function definida(n) { return nombres.has(n); }

  const nodos = lista();
  nodos.lenguaje = 'shell';
  return nodos;
}
