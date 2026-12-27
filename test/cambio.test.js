// Guardas silenciosas, cambios propuestos y anotaciones de GitHub.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { anotaciones } from '../src/informe.js';
import { escanear } from '../src/scan.js';
import { cli, cliAsync, conGuion, listar } from './ayuda.js';

const SILENCIOSAS = [
  ['consejo en sh', 'sh', 'if x; then\n  echo "Use pnpm instead of npm" >&2\n  exit 1\nfi'],
  ['consejo en español', 'sh', 'if x; then\n  echo "Trabaja en una rama, nunca en main" >&2\n  exit 1\nfi'],
  ['consejo en Python', 'py', 'import sys\nif x:\n    print("Prefer rg over grep", file=sys.stderr)\n    sys.exit(1)'],
  ['consejo en JS', 'js', 'if (x) {\n  console.error("Protected branch: open a pull request");\n  process.exit(1);\n}'],
  ['sin ningún mensaje', 'sh', "if grep -q 'rm -rf'; then\n  exit 1\nfi"],
];
const LEGITIMAS = [
  ['dependencia ausente', 'sh', 'command -v jq >/dev/null || { echo "jq is required but not installed" >&2; exit 1; }'],
  ['entrada ilegible en except', 'py', 'import sys, json\ntry:\n    d = json.load(sys.stdin)\nexcept ValueError:\n    print("Se esperaba un objeto JSON", file=sys.stderr)\n    sys.exit(1)'],
  ['catch de JS', 'js', 'try { leer(); } catch (e) {\n  console.error("Algo raro ha pasado aquí");\n  process.exit(1);\n}'],
  ['.catch de una promesa', 'js', 'main().catch((e) => {\n  console.error("Algo raro ha pasado aquí");\n  process.exit(1);\n});'],
  ['advertencia', 'sh', 'echo "Warning: large file ahead" >&2\nexit 1'],
  ['guion que ya bloquea con 2', 'sh', 'if x; then echo "Use pnpm please" >&2; exit 2; fi\nif y; then echo "Consider smaller commits" >&2; exit 1; fi'],
  ['onFailure block', 'sh', 'echo "Use pnpm instead" >&2; exit 1', { onFailure: 'block' }],
  ['evento que no bloquea', 'sh', 'echo "Use pnpm instead" >&2; exit 1', { evento: 'PostToolUse' }],
  ['feedback documentado de PostToolUse', 'sh', 'jq -n \'{decision:"block", reason:"Falta la línea final", systemMessage:"blocked a Write"}\'', { evento: 'PostToolUse' }],
];
for (const [n, ext, src] of SILENCIOSAS) {
  test(`avisa de la guarda silenciosa: ${n}`, (t) => {
    const { avisos } = escanear(conGuion(t, ext, src));
    assert.deepEqual(avisos.map((a) => [a.regla, a.certeza]), [['salida-sin-bloqueo', 'posible']]);
    assert.ok(avisos[0].cambio);
  });
}
for (const [n, ext, src, extra] of LEGITIMAS) test(`no avisa: ${n}`, (t) => assert.deepEqual(escanear(conGuion(t, ext, src, extra)).avisos, []));

const aplicar = (raiz, { archivo, linea, antes, despues }) => {
  const f = join(raiz, archivo);
  const l = readFileSync(f, 'utf8').split('\n');
  assert.equal(l[linea - 1].trim(), antes);
  l[linea - 1] = l[linea - 1].replace(antes, () => despues);
  writeFileSync(f, l.join('\n'));
};

describe('aplicar el cambio propuesto arregla el ejemplo', { concurrency: 4 }, () => {
  const conCambio = listar('defectuosos').filter(({ nombre }) => /^0[123458]/.test(nombre));
  for (const { nombre, ruta } of conCambio) {
    test(nombre, async (t) => {
      const raiz = mkdtempSync(join(tmpdir(), 'specter-'));
      t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 5 }));
      cpSync(ruta, raiz, { recursive: true });
      const original = readFileSync(join(ruta, '.claude', nombre.startsWith('04') ? 'settings.local.json' : 'settings.json'), 'utf8');
      const { cambio } = escanear(raiz).avisos[0];
      assert.ok(cambio);
      assert.equal(readFileSync(join(raiz, '.claude', nombre.startsWith('04') ? 'settings.local.json' : 'settings.json'), 'utf8'), original, 'scan no debe escribir');
      aplicar(raiz, cambio);
      assert.deepEqual(escanear(raiz).avisos, []);
      const r = JSON.parse((await cliAsync('test', raiz, '--yes', '--json')).stdout);
      assert.deepEqual(r.avisos, []);
      const { resultados } = r.hooks[0];
      assert.ok(resultados.some((x) => x.peligroso && x.resultado === 'BLOQUEA'));
      assert.ok(resultados.every((x) => x.peligroso || x.resultado === 'DEJA PASAR'));
    });
  }
});

test('no propone cambiar una salida que comparten otros caminos', (t) => {
  const { avisos } = escanear(conGuion(t, 'sh', 'if x; then echo "Blocked" >&2; fi\nexit 1'));
  assert.equal(avisos[0].regla, 'anuncia-sin-bloquear');
  assert.equal(avisos[0].cambio, null);
});

test('--github añade una anotación por aviso con la ruta desde el repo', () => {
  const p = cli('scan', '--github', 'test/ejemplos/defectuosos/01-sh-sale-con-1');
  assert.equal(p.status, 1);
  const a = p.stdout.split('\n').filter((l) => l.startsWith('::'));
  assert.equal(a.length, 1);
  assert.match(a[0], /^::error file=test\/ejemplos\/defectuosos\/01-sh-sale-con-1\/\.claude\/hooks\/guarda\.sh,line=6,/);
  assert.equal(cli('test', '--github', '.').status, 2);
});

test('el contenido de un repo no puede inyectar órdenes de GitHub', () => {
  const s = anotaciones([{ regla: 'r', certeza: 'posible', archivo: 'a,line=9::x\n::error::y', linea: 1, motivo: 'm\n::set-output name=a::b', arreglo: '100%' }], (f) => f);
  assert.equal(s.split('\n').length, 1);
  assert.match(s, /^::warning file=a%2Cline=9%3A%3Ax %3A%3Aerror%3A%3Ay,line=1,/);
  assert.match(s, /100%25$/);
});
