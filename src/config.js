// Lee los archivos de configuración del proyecto y localiza cada hook.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export class ErrorHerramienta extends Error {}

const ARCHIVOS = ['.claude/settings.json', '.claude/settings.local.json'];

/** Línea de cada valor de un JSON válido, indexada por su ruta ("hooks.Stop.0"). */
export function lineasDeJson(texto) {
  const lineas = new Map();
  const pila = [];
  let linea = 1;
  const ruta = () => pila.map((n) => n.clave).join('.');
  const anota = () => { if (!lineas.has(ruta())) lineas.set(ruta(), linea); };
  for (const [tok] of texto.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:\n]|[^\s{}[\],:"]+/g)) {
    const cima = pila.at(-1);
    if (tok === '\n') linea++;
    else if (tok === '{' || tok === '[') {
      if (cima) anota();
      pila.push({ lista: tok === '[', clave: tok === '[' ? 0 : null });
    } else if (tok === '}' || tok === ']') pila.pop();
    else if (tok === ',') { if (cima.lista) cima.clave++; else cima.clave = null; }
    else if (tok === ':') continue;
    else if (cima && !cima.lista && cima.clave === null) { cima.clave = JSON.parse(tok); anota(); }
    else if (cima) anota();
  }
  return lineas;
}

function leer(ruta) {
  try {
    return readFileSync(ruta, 'utf8').replace(/^\uFEFF/, '');
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null;
    throw new ErrorHerramienta(`No se pudo leer ${ruta}: ${e.message}`);
  }
}

/** Devuelve { archivos, hooks, desactivados, invalidos } del proyecto en `raiz`. */
export function cargarProyecto(raiz) {
  let info;
  try { info = statSync(raiz); } catch { throw new ErrorHerramienta(`No existe la ruta ${raiz}`); }
  if (!info.isDirectory()) throw new ErrorHerramienta(`${raiz} no es una carpeta`);

  const archivos = [];
  const hooks = [];
  const vistos = new Set();
  let desactivados = null;

  for (const archivo of ARCHIVOS) {
    const texto = leer(join(raiz, archivo));
    if (texto === null) continue;
    let datos;
    try { datos = JSON.parse(texto); } catch (e) {
      throw new ErrorHerramienta(`${archivo} no es JSON válido: ${e.message}`);
    }
    archivos.push(archivo);
    const lineas = lineasDeJson(texto);
    // El archivo local tiene prioridad sobre el del proyecto.
    if (typeof datos?.disableAllHooks === 'boolean') {
      desactivados = datos.disableAllHooks ? { archivo, linea: lineas.get('disableAllHooks') } : null;
    }
    for (const [evento, grupos] of Object.entries(datos?.hooks ?? {})) {
      if (!Array.isArray(grupos)) continue;
      grupos.forEach((grupo, i) => {
        if (!Array.isArray(grupo?.hooks)) return;
        grupo.hooks.forEach((h, j) => {
          if (h === null || typeof h !== 'object') return;
          const base = `hooks.${evento}.${i}.hooks.${j}`;
          const hook = { ...h, evento, matcher: grupo.matcher, archivo, linea: lineas.get(`${base}.command`) ?? lineas.get(base) };
          // El mismo hook en los dos archivos se ejecuta una sola vez.
          const clave = JSON.stringify([evento, grupo.matcher ?? '', h]);
          if (vistos.has(clave)) return;
          vistos.add(clave);
          hooks.push(hook);
        });
      });
    }
  }
  return { raiz, archivos, hooks, desactivados };
}
