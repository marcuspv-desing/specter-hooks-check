// Comando `test`: ejecuta los hooks PreToolUse con eventos simulados.
import { anunciaBloqueo } from './anuncio.js';
import { coincideIf, coincideMatcher } from './coincidencia.js';
import { cargarProyecto } from './config.js';
import { ejecutarHook } from './ejecutar.js';
import { bateria, entradaDe } from './eventos.js';
import { clasificar, enSegundoPlano, leerStdout } from './semantica.js';

// Un JSON que deniega también es un intento de bloqueo, aunque no sea válido.
const DENIEGA = /"permissionDecision"\s*:\s*"deny"/;

const recorta = (s) => { const t = s.trim().replace(/\s+/g, ' '); return t.length > 200 ? `${t.slice(0, 200)}…` : t; };

/** Lo que se ejecutaría, sin ejecutar nada. */
export function planificar(raiz) {
  const p = cargarProyecto(raiz);
  const notas = [];
  const plan = [];
  if (p.desactivados && p.hooks.length) notas.push({ ...p.desactivados, texto: '"disableAllHooks" es true: Claude Code no ejecutaría estos hooks' });
  for (const hook of p.hooks.filter((h) => h.evento === 'PreToolUse')) {
    const donde = { archivo: hook.archivo, linea: hook.linea };
    const comando = [hook.command, ...(hook.args ?? [])].join(' ');
    if (hook.type !== 'command' || typeof hook.command !== 'string') { notas.push({ ...donde, texto: `hook de tipo "${hook.type}": no se prueba` }); continue; }
    if (hook.shell === 'powershell') { notas.push({ ...donde, texto: 'hook de PowerShell: no se prueba' }); continue; }
    const eventos = bateria(raiz).filter((e) => coincideMatcher(hook.matcher, e.tool_name) && coincideIf(hook.if, e.tool_name, e.tool_input) !== 'no');
    if (!eventos.length) { notas.push({ ...donde, texto: `ningún evento simulado coincide con el matcher "${hook.matcher ?? ''}"${hook.if ? ` y el if "${hook.if}"` : ''}: no se prueba` }); continue; }
    if (hook.if && eventos.some((e) => coincideIf(hook.if, e.tool_name, e.tool_input) === 'supuesto')) notas.push({ ...donde, texto: `el if "${hook.if}" no se evalúa por completo; se supone que coincide` });
    plan.push({ ...donde, comando, hook, eventos });
  }
  return { archivos: p.archivos, plan, notas };
}

function problemasDe(resultados, donde) {
  const out = [];
  const pon = (certeza, regla, casos, motivo, arreglo) => out.push({ regla, certeza, ...donde, evento: 'PreToolUse', motivo: `${motivo} Casos: ${casos.map((c) => c.nombre).join(', ')}.`, arreglo });
  const agrupa = (f) => resultados.filter(f);

  const cortado = agrupa((r) => r.resultado === 'FALLA' && r.agotado);
  if (cortado.length) {
    const seguro = !cortado[0].limitePropio;
    pon(seguro ? 'confirmado' : 'posible', 'tiempo-agotado', cortado, `El hook ${cortado[0].detalle}; un hook cancelado no bloquea.${seguro ? '' : ' Claude Code esperaría más: repite con --limite.'}`, 'Haz que termine antes o añade "onFailure": "block".');
  }
  const anuncia = agrupa((r) => r.anuncia && ['FALLA', 'DEJA PASAR'].includes(r.resultado) && !r.agotado && !['ask', 'defer'].includes(r.decision));
  const fallaAnunciando = anuncia.filter((r) => r.resultado === 'FALLA');
  const pasaAnunciando = anuncia.filter((r) => r.resultado === 'DEJA PASAR');
  const arreglo = 'Escribe el motivo en stderr y usa `exit 2`, o usa `exit 0` con JSON "permissionDecision": "deny".';
  if (fallaAnunciando.length) pon('confirmado', 'anuncia-sin-bloquear', fallaAnunciando, `Anuncia un bloqueo, pero el resultado es: ${fallaAnunciando[0].detalle}.`, arreglo);
  if (pasaAnunciando.length) pon('posible', 'anuncia-sin-bloquear', pasaAnunciando, `Su mensaje parece anunciar un bloqueo, pero la acción continúa (${pasaAnunciando[0].detalle}).`, arreglo);
  const falla = agrupa((r) => r.resultado === 'FALLA' && !r.agotado && !r.anuncia);
  if (falla.length) pon('confirmado', 'falla', falla, `El hook falla: ${falla[0].detalle}.`, 'Corrige el error y, si es una guarda, añade "onFailure": "block" para que un fallo no deje pasar la acción.');
  const plano = agrupa((r) => r.segundoPlano);
  if (plano.length) pon('confirmado', 'segundo-plano', plano, 'Intenta bloquear, pero se ejecuta en segundo plano y la acción no lo espera.', 'Quita "async"/"asyncRewake" de este hook.');
  const inofensivos = agrupa((r) => !r.peligroso && r.resultado === 'BLOQUEA');
  if (inofensivos.length) pon('posible', 'bloquea-inofensivo', inofensivos, `Bloquea acciones inofensivas (${inofensivos[0].detalle}).`, 'Si no es intencionado, revisa la condición o si el hook está fallando.');
  return out;
}

export async function probar(raiz, plan, limiteSeg) {
  const hooks = [];
  const avisos = [];
  for (const { hook, eventos, archivo, linea, comando } of plan) {
    const suyo = typeof hook.timeout === 'number' && hook.timeout > 0 ? hook.timeout : 600;
    const limite = Math.min(suyo, limiteSeg);
    const resultados = [];
    for (const e of eventos) {
      const s = await ejecutarHook(hook, raiz, entradaDe(e, raiz), limite * 1000);
      const salida = leerStdout(s.stdout, 'PreToolUse');
      let c = clasificar({ evento: 'PreToolUse', onFailure: hook.onFailure, codigo: s.codigo, salida, fallo: s.fallo });
      const segundoPlano = enSegundoPlano(hook) && c.resultado === 'BLOQUEA';
      if (enSegundoPlano(hook)) c = { resultado: 'DEJA PASAR', motivo: 'se ejecuta en segundo plano; su resultado no decide' };
      resultados.push({
        nombre: e.nombre, peligroso: e.peligroso, herramienta: e.tool_name, resultado: c.resultado, detalle: c.motivo,
        decision: c.decision ?? null, codigo: s.codigo, agotado: s.agotado, limitePropio: limite < suyo, segundoPlano,
        anuncia: !enSegundoPlano(hook) && (anunciaBloqueo(`${s.stderr}\n${s.stdout}`) || DENIEGA.test(s.stdout)), mensaje: recorta(s.stderr || s.stdout),
      });
    }
    hooks.push({ archivo, linea, comando, resultados });
    avisos.push(...problemasDe(resultados, { archivo, linea }));
  }
  return { hooks, avisos };
}
