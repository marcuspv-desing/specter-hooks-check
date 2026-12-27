// Análisis estático. Este módulo no debe poder ejecutar nada.
import { anunciaBloqueo, anunciaFuerte, pareceRechazo } from './anuncio.js';
import { cambioDeCodigo, cambioDeComando } from './cambio.js';
import { caminos } from './caminos.js';
import { cargarProyecto } from './config.js';
import { estado, guionDe, leerGuion } from './guiones.js';
import { leerShell } from './lectores/shell.js';
import { clasificar, enSegundoPlano, EVENTOS, leerStdout, puedeBloquear } from './semantica.js';

const CAMPOS = /hookSpecificOutput|permissionDecision|\bdecision\b|\bcontinue\b|systemMessage|additionalContext|suppressOutput/;
const valor = (t, campo) => new RegExp(`\\b${campo}\\b["'\\\\]*\\s*[:=]\\s*["'\\\\]*(\\w+)`).exec(t)?.[1];

/** Interpreta lo que el guion escribiría en stdout; 'desconocido' si no se sabe. */
function salidaEstatica(outs, evento) {
  const o = outs.filter((x) => x.canal === 'stdout' && x.texto.trim());
  if (!o.length) return { tipo: 'nada' };
  const junto = o.map((x) => x.texto).join('\n').trim();
  const variable = (x) => (x.estructura && /^\w+$/.test(x.texto)) || /^\$(?:\{?\w+\}?|\([\s\S]*\))$/.test(x.texto.trim());
  if (!CAMPOS.test(junto)) {
    return o.some(variable) ? { tipo: 'desconocido' } : leerStdout(junto, evento);
  }
  const dinamico = o.some((x) => x.estructura) || /\$[\w{(]/.test(junto);
  if (!dinamico) return leerStdout(junto, evento);
  // Texto suelto junto al JSON: Claude Code lo lee todo como texto.
  if (o.some((x) => !x.estructura && !CAMPOS.test(x.texto) && !/^[\s{}[\],":]*$/.test(x.texto) && !variable(x)) && !/^\{[\s\S]*\}$/.test(junto)) {
    return { tipo: 'texto', mezcla: true };
  }
  const h = {};
  for (const [campo, admite] of [['permissionDecision', ['deny', 'allow', 'ask', 'defer']], ['behavior', ['deny', 'allow']], ['action', ['accept', 'decline', 'cancel']]]) {
    if (!new RegExp(`\\b${campo}\\b`).test(junto)) continue;
    const v = valor(junto, campo);
    if (!admite.includes(v)) return { tipo: 'desconocido' };
    if (campo === 'behavior') h.decision = { behavior: v }; else h[campo] = v;
  }
  const obj = {};
  if (valor(junto, 'decision') === 'block') obj.decision = 'block';
  if (Object.keys(h).length) {
    const nombre = valor(junto, 'hookEventName');
    if (nombre && EVENTOS[nombre] && nombre !== evento) return { tipo: 'invalido', error: `"hookEventName" es "${nombre}" y el evento es "${evento}"` };
    obj.hookSpecificOutput = { hookEventName: evento, ...h };
  }
  return { tipo: 'json', obj };
}

const deniega = (outs) => {
  const t = outs.filter((o) => o.canal === 'stdout').map((o) => o.texto).join('\n');
  return valor(t, 'permissionDecision') === 'deny' || valor(t, 'behavior') === 'deny';
};

function cmds(nodos, out = []) {
  for (const n of nodos) {
    if (n.t === 'cmd') out.push(n);
    for (const l of [n.items, n.cuerpo, ...(n.ramas ?? [])]) if (l) cmds(l, out);
  }
  return out;
}

const SUGERENCIA = {
  permiso: 'Escribe el motivo en stderr y usa `exit 2`, o usa `exit 0` con JSON "permissionDecision": "deny".',
  behavior: 'Usa `exit 0` y devuelve JSON con hookSpecificOutput.decision.behavior: "deny".',
};
const arregloDe = (evento) => SUGERENCIA[EVENTOS[evento].json] ?? 'Escribe el motivo en stderr y usa `exit 2`.';

function analizarHook(hook, raiz, { avisa, nota }) {
  const { evento } = hook;
  const donde = { archivo: hook.archivo, linea: hook.linea };
  if (hook.type !== 'command') {
    nota({ ...donde, texto: `hook de tipo "${hook.type}" en ${evento}: esta versión solo analiza los de tipo "command"` });
    return;
  }
  if (typeof hook.command !== 'string' || !hook.command.trim()) return;
  if (!EVENTOS[evento]) {
    avisa({ ...donde, regla: 'evento-desconocido', certeza: 'posible', motivo: `"${evento}" no figura entre los eventos documentados, así que el hook no se ejecutaría.`, arreglo: 'Revisa el nombre: distingue mayúsculas y minúsculas (por ejemplo, PreToolUse).' });
    return;
  }

  const exec = Array.isArray(hook.args);
  if (hook.shell === 'powershell') { nota({ ...donde, texto: 'hook de PowerShell: no se analiza' }); return; }
  const nodos = exec
    ? Object.assign([{ t: 'cmd', palabras: [hook.command, ...hook.args.map(String)], redir: {}, linea: hook.linea, exec }], { lenguaje: 'shell' })
    : leerShell(hook.command, hook.linea);
  // Dentro del JSON todo el comando está en una sola línea.
  const fija = (n) => { if (n.linea) n.linea = hook.linea; [n.items, n.cuerpo, ...(n.ramas ?? [])].forEach((l) => l?.forEach(fija)); };
  nodos.forEach(fija);

  // 1. Guiones que no existen o no se pueden ejecutar.
  const comprobada = /(?:\[|\btest)\s+-[efrsx]\s/.test(hook.command);
  for (const n of cmds(nodos)) {
    const g = guionDe(n.palabras, raiz, !exec);
    if (!g?.ruta) continue;
    const info = estado(g.ruta);
    if (!info) {
      if (comprobada) continue;
      const python = /^python/.test(g.interprete ?? '');
      const efecto = !puedeBloquear(evento) ? 'El hook no hace nada.'
        : python ? 'Python sale con 2 si no encuentra el archivo, así que se bloquearía todo.'
          : hook.onFailure === 'block' ? 'Con "onFailure": "block" se bloquearía todo.'
            : g.interprete && /sh$/.test(g.interprete) ? 'Según la shell, el hook falla sin bloquear (127) o sale con 2 y lo bloquea todo.'
            : 'El hook falla sin bloquear y la acción continúa.';
      avisa({ ...donde, regla: 'guion-inexistente', certeza: g.dentro && !g.relativa ? 'confirmado' : 'posible', motivo: `No existe ${g.visible}${g.dentro ? '' : ' en esta máquina'}. ${efecto}`, arreglo: 'Corrige la ruta en "command" o añade el archivo.' });
    } else if (info.isFile() && g.directa && process.platform !== 'win32' && !(info.mode & 0o111)) {
      avisa({ ...donde, regla: 'guion-sin-permiso', certeza: 'confirmado', motivo: `${g.visible} se ejecuta directamente pero no tiene permiso de ejecución.${puedeBloquear(evento) && hook.onFailure !== 'block' ? ' El hook falla sin bloquear y la acción continúa.' : ''}`, arreglo: `chmod +x ${g.visible} (y en git: git update-index --chmod=+x ${g.visible}).` });
    }
  }

  // 2. Qué pasa en cada camino posible.
  let sinLeer = null;
  const abiertos = [];
  const guion = (n) => {
    const g = guionDe(n.palabras, raiz, !n.exec);
    if (!g) return null;
    const clave = g.ruta ?? g.codigo;
    if (abiertos.includes(clave) || abiertos.length > 3) return null;
    const cuerpo = leerGuion(g);
    if (!cuerpo) { if (g.ruta && estado(g.ruta)) sinLeer = g.visible; return null; }
    abiertos.push(clave);
    const r = caminos(cuerpo, { archivo: g.visible ?? hook.archivo, guion });
    abiertos.pop();
    if (g.codigo !== undefined) r.caminos.forEach((c) => { c.lineaSalida = hook.linea; c.outs = c.outs.map((o) => (o.archivo === hook.archivo ? { ...o, linea: hook.linea } : o)); });
    if (r.parcial) parcial = true;
    return r.caminos;
  };
  let parcial = false;
  const todos = caminos(nodos, { archivo: hook.archivo, guion });
  if (sinLeer) nota({ ...donde, texto: `${sinLeer}: lenguaje o tamaño no analizable` });
  if (parcial || todos.parcial) nota({ ...donde, texto: 'el guion tiene demasiados caminos; el análisis es parcial' });

  const evaluados = todos.caminos.map((c) => {
    const salida = salidaEstatica(c.outs, evento);
    // El JSON válido o `exit 2` deciden aunque el resto no se conozca.
    const seSabe = typeof c.codigo === 'number' && (salida.tipo !== 'desconocido' || c.codigo === 2);
    const r = seSabe ? clasificar({ evento, onFailure: hook.onFailure, codigo: c.codigo, salida }) : { resultado: 'DESCONOCIDO' };
    return { ...c, ...r, salida, literal: c.explicito || c.origen?.codigo === c.codigo, sale: c.explicito ? c.lineaSalida : c.origen?.linea };
  });

  // Agrupa por mensaje: si algún camino con ese mensaje sí bloquea, o no se
  // sabe cómo termina, no se avisa.
  const grupos = new Map();
  for (const c of evaluados) {
    for (const o of c.outs) {
      const llamadas = o.pila.map((p) => p.linea);
      if (!anunciaBloqueo(o.texto) && !(o.canal === 'stdout' && deniega([o]))) continue;
      const clave = JSON.stringify([o.archivo, o.linea, llamadas]);
      if (!grupos.has(clave)) {
        const deLlamada = !anunciaBloqueo(o.propio) && [...o.pila].reverse().find((p) => anunciaBloqueo(p.texto));
        grupos.set(clave, { archivo: o.archivo, linea: deLlamada ? deLlamada.linea : o.linea, texto: o.texto, cs: [], deniega: false });
      }
      const g = grupos.get(clave);
      g.cs.push(c);
      g.deniega ||= deniega(c.outs);
    }
  }

  if (enSegundoPlano(hook) && puedeBloquear(evento)) {
    const g = [...grupos.values()][0];
    const c = evaluados.find((x) => x.resultado === 'BLOQUEA');
    if (g || c) {
      avisa({ ...donde, regla: 'segundo-plano', certeza: c ? 'confirmado' : 'posible', motivo: `El hook intenta bloquear, pero se ejecuta en segundo plano ("${hook.async ? 'async' : 'asyncRewake'}": true) y la acción no lo espera.`, arreglo: 'Quita "async"/"asyncRewake" del hook que debe bloquear.' });
    }
    return;
  }

  if (!puedeBloquear(evento)) {
    const informa = EVENTOS[evento].salida2 === 'informa';
    const antes = 'Mueve la comprobación a PreToolUse, que se ejecuta antes de la acción.';
    let avisado = false;
    for (const g of grupos.values()) {
      // Informar a Claude es legítimo: un linter, o el "decision": "block" documentado.
      if (informa && !g.deniega && (!anunciaFuerte(g.texto) || g.cs.every((c) => c.salida.obj?.decision === 'block'))) continue;
      const seguro = g.deniega || g.cs.some((c) => c.codigo === 2);
      avisado = true;
      avisa({ archivo: g.archivo, linea: g.linea, regla: 'evento-no-bloquea', certeza: seguro ? 'confirmado' : 'posible', motivo: `Anuncia un bloqueo en ${evento}, que no puede bloquear: ${EVENTOS[evento].nota}.`, arreglo: antes });
    }
    const c = !informa && !avisado && evaluados.find((x) => x.codigo === 2 && x.literal);
    if (c) avisa({ archivo: c.origen?.archivo ?? c.archivoSalida ?? hook.archivo, linea: c.sale, regla: 'evento-no-bloquea', certeza: 'posible', motivo: `Sale con 2 en ${evento}, que no puede bloquear: ${EVENTOS[evento].nota}.`, arreglo: `Si querías impedir una acción, usa un evento que pueda bloquear. ${antes}` });
    return;
  }

  // 3. El guion sale con 2, pero el comando de settings tapa ese código.
  const conDos = evaluados.filter((c) => c.oculto);
  if (EVENTOS[evento].salida2 === 'bloquea' && conDos.length && conDos.every((c) => ['FALLA', 'DEJA PASAR'].includes(c.resultado))) {
    const o = conDos[0].oculto;
    avisa({ ...donde, regla: 'codigo-tapado', certeza: 'confirmado', cambio: cambioDeComando(raiz, hook), motivo: `${o.archivo}${o.linea ? `:${o.linea}` : ''} sale con 2, pero "command" lo convierte en ${conDos[0].codigo} y la acción continúa.`, arreglo: 'Quita de "command" lo que cambia el código de salida (por ejemplo `|| true`, `; exit 0` o `| tee`).' });
    return;
  }

  // 4. Anuncia un bloqueo y no bloquea.
  const cambioPara = (propios) => {
    if (EVENTOS[evento].salida2 !== 'bloquea') return null;
    const archivoDe = (c) => (c.explicito ? c.archivoSalida : c.origen?.archivo);
    const [c] = propios;
    const mismaSalida = (x) => x.sale === c.sale && archivoDe(x) === archivoDe(c);
    // Solo se propone si por esa línea no pasa ningún camino ajeno al aviso.
    if (!c.sale || !propios.every((x) => x.literal && x.codigo === c.codigo && mismaSalida(x))) return null;
    if (evaluados.some((x) => mismaSalida(x) && x.codigo === c.codigo && !propios.includes(x))) return null;
    return cambioDeCodigo(raiz, archivoDe(c), c.sale, c.codigo);
  };
  for (const g of grupos.values()) {
    if (g.cs.some((c) => c.resultado === 'BLOQUEA' || c.resultado === 'DESCONOCIDO' || c.decision === 'ask' || c.decision === 'defer')) continue;
    const c = g.cs.find((x) => x.resultado === 'FALLA') ?? g.cs[0];
    const seguro = g.cs.every((x) => x.resultado === 'FALLA' && (x.literal || x.salida.tipo === 'invalido'));
    const mezcla = c.salida.mezcla || (c.salida.tipo === 'texto' && g.deniega);
    const motivo = mezcla ? 'Devuelve un JSON que deniega, pero hay más texto en stdout; Claude Code lo lee todo como texto y la acción continúa.'
      : c.resultado === 'FALLA' ? `Anuncia un bloqueo, pero el resultado es: ${c.motivo}.${c.sale && c.literal ? ` Sale en la línea ${c.sale}.` : ''}`
        : `Anuncia un bloqueo, pero termina con ${c.motivo} y la acción continúa.`;
    avisa({
      archivo: g.archivo, linea: g.linea, regla: 'anuncia-sin-bloquear', certeza: seguro ? 'confirmado' : 'posible', motivo,
      arreglo: mezcla ? 'Deja solo el JSON en stdout y manda el resto de mensajes a stderr.' : arregloDe(evento),
      cambio: g.deniega ? null : cambioPara(g.cs),
    });
  }

  // 5. Sale con un código que no bloquea sin decir "bloqueado". Si el guion
  // bloquea bien en otro camino, su autor conoce la diferencia: no se avisa.
  if (EVENTOS[evento].salida2 !== 'bloquea' || evaluados.some((c) => c.resultado === 'BLOQUEA' || (c.resultado === 'DESCONOCIDO' && c.explicito))) return;
  const silenciosas = new Map();
  for (const c of evaluados) {
    if (c.resultado !== 'FALLA' || !c.literal || c.averia || !c.sale || c.salida.tipo === 'invalido') continue;
    const texto = c.outs.map((o) => o.texto).join('\n');
    if (anunciaBloqueo(texto) || (texto.trim() ? !pareceRechazo(texto) : c.codigo !== 1)) continue;
    const archivo = c.explicito ? c.archivoSalida : c.origen.archivo;
    const clave = `${archivo}:${c.sale}`;
    if (!silenciosas.has(clave)) silenciosas.set(clave, { archivo, linea: c.sale, conTexto: !!texto.trim(), cs: [] });
    silenciosas.get(clave).cs.push(c);
  }
  for (const g of silenciosas.values()) {
    avisa({
      archivo: g.archivo, linea: g.linea, regla: 'salida-sin-bloqueo', certeza: 'posible',
      motivo: `Sale con ${g.cs[0].codigo}${g.conTexto ? ' después de dar un motivo' : ''}, y ese código no bloquea. Si quería impedir la acción, la acción continúa.`,
      arreglo: `Si es una guarda: ${arregloDe(evento)} Si solo es un error del hook, no hace falta cambiarlo.`, cambio: cambioPara(g.cs),
    });
  }
}

export function escanear(raiz) {
  const p = cargarProyecto(raiz);
  const avisos = [];
  const notas = [];
  const vistos = new Set();
  const unico = (lista) => (x) => {
    const clave = JSON.stringify(x);
    if (!vistos.has(clave)) { vistos.add(clave); lista.push(x); }
  };
  const avisa = (x) => unico(avisos)({ regla: x.regla, certeza: x.certeza, archivo: x.archivo, linea: x.linea ?? null, evento: x.evento, motivo: x.motivo, arreglo: x.arreglo, cambio: x.cambio ?? null });
  if (p.desactivados && p.hooks.length) {
    avisa({ ...p.desactivados, regla: 'hooks-desactivados', certeza: 'confirmado', evento: null, motivo: '"disableAllHooks" es true: ninguno de estos hooks se ejecuta.', arreglo: 'Quita "disableAllHooks" o ponlo en false.' });
  }
  for (const h of p.hooks) analizarHook(h, raiz, { avisa: (x) => avisa({ ...x, evento: h.evento }), nota: unico(notas) });
  return { archivos: p.archivos, hooks: p.hooks.length, avisos, notas };
}
