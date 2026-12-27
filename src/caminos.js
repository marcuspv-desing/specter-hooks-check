// Recorre los caminos posibles de un guion ya leído, sin ejecutarlo.
//
// Nodos: {t:'out',canal,texto,estructura,linea}  {t:'set',nombre,texto}
//        {t:'exit',codigo,linea}  {t:'return',codigo}  {t:'ramas',ramas,exhaustiva}
//        {t:'cadena',items,ops}  {t:'llamada',nombre,args,linea}  {t:'def',...}
//        {t:'sub',cuerpo}  {t:'bloque',cuerpo,nuevo}  {t:'cmd',palabras,...}
//        {t:'codigoFinal',codigo}  {t:'opaco'}
// Un código es un número, null (desconocido), {ultimo:true} o {variable:'X'}.

const MAX_ESTADOS = 400;
const MAX_PROFUNDIDAD = 6;

const nuevo = (extra = {}) => ({ outs: [], vars: {}, ultimo: 0, final: 0, oculto: null, ...extra });

function sustituir(texto, vars) {
  return texto.replace(/\$\{(\w+)\}|\$(\w+)|\u0001(\w+)\u0002/g, (todo, a, b, c) => {
    const v = vars[a ?? b ?? c];
    return v === undefined ? (c ?? todo) : v;
  });
}

function compactar(estados, ctx) {
  const vistos = new Map();
  for (const e of estados) vistos.set(JSON.stringify(e), e);
  const unicos = [...vistos.values()];
  if (unicos.length > MAX_ESTADOS) { ctx.parcial = true; unicos.length = MAX_ESTADOS; }
  return unicos;
}

const resolver = (codigo, e) => {
  if (codigo?.ultimo) return typeof e.ultimo === 'number' ? e.ultimo : null;
  if (codigo?.variable) {
    const v = e.vars[codigo.variable];
    return v !== undefined && /^\d+$/.test(v) ? Number(v) : null;
  }
  return codigo ?? null;
};

function ejecutar(lista, entrada, ctx) {
  let vivos = entrada;
  const fin = [];
  const ret = [];
  for (const nodo of lista) {
    const siguientes = [];
    for (const e of vivos) {
      const r = paso(nodo, e, ctx);
      siguientes.push(...r.vivos);
      fin.push(...r.fin);
      ret.push(...r.ret);
    }
    vivos = compactar(siguientes, ctx);
    if (!vivos.length) break;
  }
  return { vivos, fin: compactar(fin, ctx), ret: compactar(ret, ctx) };
}

const sigue = (...vivos) => ({ vivos, fin: [], ret: [] });

function paso(n, e, ctx) {
  switch (n.t) {
    case 'out': {
      const out = {
        canal: n.canal, texto: sustituir(n.texto, e.vars), propio: n.texto,
        estructura: !!n.estructura, archivo: ctx.archivo, linea: n.linea, pila: ctx.pila,
      };
      return sigue({ ...e, outs: [...e.outs, out], ultimo: 0 });
    }
    case 'set':
      return sigue({ ...e, vars: { ...e.vars, [n.nombre]: sustituir(n.texto, e.vars) }, ultimo: n.estado ?? 0 });
    case 'codigoFinal': return sigue({ ...e, final: n.codigo });
    case 'opaco': return sigue({ ...e, ultimo: null });
    case 'exit':
      return { vivos: [], ret: [], fin: [{ ...e, codigo: resolver(n.codigo, e), explicito: true, lineaSalida: (n.codigo?.ultimo && e.retorno) || n.linea, archivoSalida: ctx.archivo, averia: !!n.averia }] };
    case 'return':
      return { vivos: [], fin: [], ret: [{ ...e, ultimo: resolver(n.codigo, e), retorno: n.linea ?? e.retorno }] };
    case 'ramas': {
      const r = n.exhaustiva ? sigue() : sigue({ ...e, ultimo: 0 });
      for (const rama of n.ramas) {
        const x = ejecutar(rama, [e], ctx);
        r.vivos.push(...x.vivos); r.fin.push(...x.fin); r.ret.push(...x.ret);
      }
      return r;
    }
    case 'cadena': return cadena(n, 0, e, ctx);
    case 'def': ctx.defs.set(n.nombre, n); return sigue({ ...e, ultimo: 0 });
    case 'llamada': {
      const d = ctx.defs.get(n.nombre);
      if (!d || ctx.pila.length >= MAX_PROFUNDIDAD) return sigue({ ...e, ultimo: null });
      const args = {};
      const textos = n.args.map((a) => sustituir(a, e.vars));
      d.params?.forEach((p, i) => { if (textos[i] !== undefined) args[p] = textos[i]; });
      if (!d.params) { textos.forEach((a, i) => { args[i + 1] = a; }); }
      const dentro = { ...ctx, pila: [...ctx.pila, { linea: n.linea, texto: textos.join(' ') }] };
      const x = ejecutar(d.cuerpo, [{ ...e, vars: { ...e.vars, ...args }, ultimo: 0 }], dentro);
      if (dentro.parcial) ctx.parcial = true;
      const volver = (s) => (d.params ? { ...s, ultimo: s.ultimo } : s);
      // En Python y JS, terminar sin `return` equivale a devolver nada (código 0).
      const alFinal = d.params ? x.vivos.map((s) => ({ ...s, ultimo: 0 })) : x.vivos;
      return { vivos: [...alFinal, ...x.ret.map(volver)], fin: x.fin, ret: [] };
    }
    case 'sub': {
      const x = ejecutar(n.cuerpo, [e], ctx);
      const deFin = x.fin.map(({ codigo, explicito, lineaSalida, archivoSalida, averia, ...s }) => ({ ...s, ultimo: codigo }));
      return { vivos: [...x.vivos, ...deFin], fin: [], ret: x.ret };
    }
    case 'bloque': { // función anónima: `return` solo sale de ella
      const x = ejecutar(n.cuerpo, [e], ctx);
      return { vivos: [...x.vivos, ...x.ret], fin: x.fin, ret: [] };
    }
    case 'cmd': return externo(n, e, ctx);
    default: throw new Error(`nodo desconocido: ${n.t}`);
  }
}

function cadena(n, i, e, ctx) {
  const r = paso(n.items[i], e, ctx);
  const total = { vivos: [], fin: r.fin, ret: r.ret };
  for (const s of r.vivos) {
    const verdades = s.ultimo === 0 ? [true] : s.ultimo === null ? [true, false] : [false];
    for (const ok of verdades) {
      let j = i + 1;
      while (j < n.items.length && (n.ops[j - 1] === '&&') !== ok) j++;
      const s2 = { ...s, ultimo: s.ultimo ?? (ok ? 0 : 'fallo') };
      if (j >= n.items.length) { total.vivos.push(s2); continue; }
      const x = cadena(n, j, s2, ctx);
      total.vivos.push(...x.vivos); total.fin.push(...x.fin); total.ret.push(...x.ret);
    }
  }
  return total;
}

function externo(n, e, ctx) {
  const caminos = ctx.pila.length < MAX_PROFUNDIDAD ? ctx.guion?.(n) : null;
  if (!caminos) return sigue({ ...e, ultimo: null });
  return sigue(...caminos.map((c) => {
    const outs = c.outs.flatMap((o) => {
      const canal = n.redir?.[o.canal] ?? o.canal;
      return canal === 'nada' ? [] : [{ ...o, canal }];
    });
    const codigo = n.tapado ? 0 : c.codigo;
    return {
      ...e, outs: [...e.outs, ...outs], ultimo: codigo,
      averia: !!c.averia,
      oculto: c.codigo === 2 ? { archivo: c.archivoSalida, linea: c.lineaSalida } : e.oculto,
      origen: c.explicito ? { archivo: c.archivoSalida, linea: c.lineaSalida, codigo: c.codigo } : e.origen,
    };
  }));
}

/** Marca las salidas de un `except` o `catch`: son averías del hook, no decisiones. */
export function marcarAveria(nodos) {
  for (const n of nodos) {
    if (n.t === 'exit') n.averia = true;
    for (const l of [n.items, n.cuerpo, ...(n.ramas ?? [])]) if (l) marcarAveria(l);
  }
  return nodos;
}

/** Caminos terminales: [{ outs, codigo, explicito, lineaSalida, oculto, origen }]. */
export function caminos(nodos, { archivo, guion }) {
  const defs = new Map();
  // Las funciones se conocen aunque se definan después de usarlas (JS).
  const recoge = (l) => l.forEach((n) => {
    if (n.t === 'def') { defs.set(n.nombre, n); recoge(n.cuerpo); }
    if (n.t === 'bloque') recoge(n.cuerpo);
  });
  recoge(nodos);
  const ctx = { archivo, guion, defs, pila: [], parcial: false };
  const r = ejecutar(nodos, [nuevo()], ctx);
  const alFinal = [...r.vivos, ...r.ret].map((e) => ({
    ...e, explicito: false,
    codigo: nodos.lenguaje === 'shell' ? resolver({ ultimo: true }, e) : e.final,
  }));
  return { caminos: [...r.fin, ...alFinal], parcial: ctx.parcial };
}
