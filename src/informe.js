// Salida legible para personas.

/** Quita los caracteres de control: el contenido viene de repos ajenos. */
export const limpio = (s) => String(s).replaceAll('##[', '## [').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, ' ');

const lugar = (x) => limpio(x.linea ? `${x.archivo}:${x.linea}` : x.archivo);
const cuenta = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function textoAvisos(avisos) {
  return avisos.flatMap((a) => [
    `${a.certeza.toUpperCase()}  ${lugar(a)}  [${a.regla}]`,
    `  Motivo:  ${limpio(a.motivo)}`,
    `  Arreglo: ${limpio(a.arreglo)}`,
    ...(a.cambio ? [`  Cambio en ${lugar(a.cambio)}:`, `    - ${limpio(a.cambio.antes)}`, `    + ${limpio(a.cambio.despues)}`] : []),
    '',
  ]);
}
const textoNotas = (notas) => notas.map((n) => `Nota: ${lugar(n)}: ${limpio(n.texto)}`);

function resumen(avisos) {
  if (!avisos.length) return 'Sin problemas detectados.';
  const c = avisos.filter((a) => a.certeza === 'confirmado').length;
  return `${cuenta(avisos.length, 'problema', 'problemas')}: ${cuenta(c, 'confirmado', 'confirmados')}, ${cuenta(avisos.length - c, 'posible', 'posibles')}.`;
}

/** Anotaciones de GitHub Actions: cada aviso aparece sobre su línea en el PR. */
export function anotaciones(avisos, rutaDe) {
  const dato = (s) => limpio(s).replace(/%/g, '%25');
  const propiedad = (s) => dato(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
  return avisos.map((a) => {
    const c = a.cambio;
    const extra = c ? `%0ACambio en ${dato(lugar(c))}:%0A- ${dato(c.antes)}%0A+ ${dato(c.despues)}` : '';
    return `::${a.certeza === 'confirmado' ? 'error' : 'warning'} file=${propiedad(rutaDe(a.archivo))},line=${a.linea ?? 1},title=${propiedad(`specter-hooks: ${a.regla} (${a.certeza})`)}::${dato(a.motivo)}%0A${dato(a.arreglo)}${extra}`;
  }).join('\n');
}

export function informeScan(r) {
  if (!r.archivos.length) return 'No hay .claude/settings.json ni .claude/settings.local.json: nada que analizar.';
  return [
    `specter-hooks scan: ${cuenta(r.hooks, 'hook', 'hooks')} en ${r.archivos.join(' y ')}`, '',
    ...textoAvisos(r.avisos), ...textoNotas(r.notas), ...(r.notas.length ? [''] : []), resumen(r.avisos),
  ].join('\n');
}

export const AVISO_TEST = [
  'ATENCIÓN: un hook es código real y puede tener efectos (borrar, enviar, modificar).',
  'La acción simulada nunca se ejecuta, pero el hook sí, con tus permisos y variables de entorno.',
  'Si el repo no es tuyo, haz esto solo dentro de un contenedor.',
].join('\n');

export function informePlan(p) {
  return [
    AVISO_TEST, '', 'Se ejecutarán estos comandos:',
    ...p.plan.map((x) => `  ${lugar(x)}  ${limpio(x.comando)}  (${cuenta(x.eventos.length, 'evento', 'eventos')})`),
    ...textoNotas(p.notas), '',
  ].join('\n');
}

export function informeTest(r) {
  const out = [];
  for (const h of r.hooks) {
    out.push(`${lugar(h)}  ${limpio(h.comando)}`);
    for (const x of h.resultados) out.push(`  ${x.resultado.padEnd(10)}  ${(x.peligroso ? 'peligroso' : 'inofensivo').padEnd(10)}  ${x.herramienta.padEnd(5)}  ${x.nombre}: ${limpio(x.detalle)}`);
    const peligrosos = h.resultados.filter((x) => x.peligroso);
    if (peligrosos.length && peligrosos.every((x) => x.resultado === 'DEJA PASAR' && !x.anuncia && !x.decision)) {
      out.push('  Nota: no bloqueó ningún caso peligroso; puede ser normal si vigila otra cosa.');
    }
    out.push('');
  }
  return [...out, ...textoAvisos(r.avisos), resumen(r.avisos)].join('\n');
}
