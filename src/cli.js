import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ErrorHerramienta } from './config.js';
import { anotaciones, informePlan, informeScan, informeTest, limpio } from './informe.js';
import { escanear } from './scan.js';

const AYUDA = `Uso:
  specter-hooks scan [ruta] [--json] [--github]
      Analiza los hooks sin ejecutarlos.
      Con --github añade anotaciones para GitHub Actions.
  specter-hooks test [ruta] --yes [--json] [--limite segundos]
      EJECUTA los hooks PreToolUse con eventos simulados.
      Sin --yes solo muestra qué comandos ejecutaría.
      En repos ajenos, úsalo solo dentro de un contenedor.

Códigos de salida: 0 sin problemas, 1 con problemas, 2 error o ejecución sin confirmar.
Proyecto independiente de Specter Control, no afiliado a Anthropic.`;

export async function principal(argv, { log = console.log, error = console.error } = {}) {
  let json = argv.includes('--json');
  const imprime = (o) => log(JSON.stringify(o, null, 2));
  try {
    let a;
    try {
      a = parseArgs({ args: argv, allowPositionals: true, options: { json: { type: 'boolean' }, github: { type: 'boolean' }, yes: { type: 'boolean' }, limite: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
    } catch (e) { throw new ErrorHerramienta(`${e.message}\n\n${AYUDA}`); }
    json = !!a.values.json;
    const [orden, ruta = '.', ...resto] = a.positionals;
    if (a.values.help) { log(AYUDA); return 0; }
    if (!['scan', 'test'].includes(orden) || resto.length) throw new ErrorHerramienta(AYUDA);
    const raiz = resolve(ruta);

    if (orden === 'scan') {
      if (a.values.yes || a.values.limite) throw new ErrorHerramienta('--yes y --limite solo sirven con test.');
      const r = escanear(raiz);
      if (json) imprime({ comando: 'scan', ...r }); else log(informeScan(r));
      if (a.values.github && !json && r.avisos.length) {
        const base = process.env.GITHUB_WORKSPACE || process.cwd();
        log(anotaciones(r.avisos, (f) => relative(base, join(raiz, f)).replace(/\\/g, '/')));
      }
      return r.avisos.length ? 1 : 0;
    }

    if (a.values.github) throw new ErrorHerramienta('--github solo sirve con scan.');
    const limite = Number(a.values.limite ?? 10);
    if (!(limite > 0 && limite <= 600)) throw new ErrorHerramienta('--limite debe ser un número de segundos entre 0 y 600.');
    const { planificar, probar } = await import('./prueba.js');
    const p = planificar(raiz);
    const comandos = p.plan.map((x) => ({ archivo: x.archivo, linea: x.linea, comando: x.comando, eventos: x.eventos.length }));
    if (process.platform === 'win32') error('Aviso: Windows no está soportado en esta versión; los resultados pueden no ser fiables.');
    if (!p.plan.length) {
      if (json) imprime({ comando: 'test', ejecutado: false, comandos, hooks: [], avisos: [], notas: p.notas });
      else log(['No hay hooks PreToolUse de tipo command que probar.', ...p.notas.map((n) => `Nota: ${limpio(`${n.archivo}:${n.linea}: ${n.texto}`)}`)].join('\n'));
      return 0;
    }
    // Se muestra siempre antes de ejecutar; con --json va por stderr.
    (json ? error : log)(informePlan(p));
    if (!a.values.yes) {
      if (json) imprime({ comando: 'test', ejecutado: false, comandos, notas: p.notas });
      error('No se ha ejecutado nada. Si confías en estos comandos, repite con --yes.');
      return 2;
    }
    const { matarTodos } = await import('./ejecutar.js');
    for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { matarTodos(); process.exit(2); });
    const r = await probar(raiz, p.plan, limite);
    if (json) imprime({ comando: 'test', ejecutado: true, comandos, ...r, notas: p.notas }); else log(informeTest(r));
    return r.avisos.length ? 1 : 0;
  } catch (e) {
    const texto = e instanceof ErrorHerramienta ? e.message : `Error interno: ${e.stack}`;
    if (json) imprime({ error: texto }); else error(texto);
    return 2;
  }
}
