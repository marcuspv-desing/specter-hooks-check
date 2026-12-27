import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { lineasDeJson } from '../src/config.js';
import { escanear } from '../src/scan.js';
import { conGuion, proyecto, REPO } from './ayuda.js';

const DENY = '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Blocked"}}';

// Variantes distintas de los ejemplos: [descripción, lenguaje, guion, extra].
const MAL = [
  ['cadena con &&', 'sh', 'grep -q foo && echo "Denied!" >&2 && exit 1\nexit 0'],
  ['mensaje y código en variables', 'sh', 'MSG="BLOCKED: no"\nRC=1\nif x; then\n  echo "$MSG" >&2\n  exit $RC\nfi'],
  ['heredoc', 'sh', 'if x; then\ncat >&2 <<EOF\nOperation blocked.\nEOF\nexit 1\nfi'],
  ['función que devuelve 1', 'sh', 'f() { if x; then echo "Blocked" >&2; return 1; fi; return 0; }\nf || exit 1'],
  ['mensaje por tee', 'sh', 'echo "Blocked" | tee -a /tmp/l >&2\nexit 1'],
  ['JSON sin hookEventName', 'sh', 'echo \'{"hookSpecificOutput":{"permissionDecision":"deny"}}\''],
  ['continue:false no bloquea', 'sh', 'echo \'{"continue": false, "stopReason": "Blocked"}\''],
  ['raise SystemExit con texto', 'py', 'if x:\n    raise SystemExit("Blocked: nope")'],
  ['excepción sin capturar', 'py', 'if x:\n    raise ValueError("command not allowed")'],
  ['función flecha', 'js', 'const no = (m) => {\n  console.error(`BLOCKED: ${m}`);\n  process.exit(1);\n};\nif (/x\\/"/.test(a)) no("rm");'],
  ['hookEventName de otro evento', 'js', 'console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", permissionDecision: "deny" } }))'],
  ['exit 2 en PermissionRequest', 'sh', 'echo "Denied" >&2; exit 2', { evento: 'PermissionRequest' }],
  ['exit 2 en SessionStart', 'sh', 'exit 2', { evento: 'SessionStart' }],
  ['deny en PostToolUse', 'sh', `echo '${DENY.replace('PreToolUse', 'PostToolUse')}'`, { evento: 'PostToolUse' }],
  ['onFailure no afecta a Stop', 'sh', 'echo "Blocked" >&2; exit 1', { evento: 'Stop', onFailure: 'block' }],
  ['asyncRewake', 'sh', 'exit 2', { asyncRewake: true }],
];
const BIEN = [
  ['función que devuelve 1 y || exit 2', 'sh', 'f() { if x; then echo "Blocked" >&2; return 1; fi; }\nf || exit 2'],
  ['grupo redirigido', 'sh', 'if x; then { echo "Blocked"; echo "fin"; } >&2; exit 2; fi'],
  ['JSON hecho con jq', 'sh', 'deny() { jq -n --arg r "$1" \'{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$r}}\'; exit 0; }\nif x; then deny "Blocked"; fi'],
  ['JSON guardado en variable', 'sh', `OUT='${DENY}'\necho "$OUT"\necho "Blocked" >&2`],
  ['JSON válido con exit 1', 'sh', `echo '${DENY}'\nexit 1`],
  ['ask', 'sh', `echo '${DENY.replace('deny', 'ask')}'`],
  ['registro en archivo', 'sh', 'log() { echo "$1" >> "$F"; }\nlog "blocked rm"\nexit 0'],
  ['dependencia ausente', 'sh', 'command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }'],
  ['decision block obsoleto', 'py', 'import json\nout = {"decision": "block", "reason": "Blocked"}\nprint(json.dumps(out))'],
  ['decisión calculada', 'py', 'd = "deny" if x else "allow"\nprint(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": d, "permissionDecisionReason": "Blocked"}}))'],
  ['main asíncrono', 'js', 'function no(r) { process.stderr.write(r); process.exit(2); }\nasync function main() {\n  if (await leer()) { no("Blocked"); }\n  process.exit(0);\n}\nmain().catch((e) => { console.error(e); process.exit(1); });'],
  ['if sin llaves', 'js', 'if (a) console.log("ok")\nelse if (b) { console.error("Blocked"); process.exit(2) }\nelse process.exit(0)'],
  ['exit 1 en WorktreeCreate', 'sh', 'echo "Blocked" >&2; exit 1', { evento: 'WorktreeCreate' }],
  ['exit 2 informativo en PostToolUse', 'sh', 'echo "lint: 3 errores" >&2; exit 2', { evento: 'PostToolUse' }],
];
for (const [n, ext, src, extra] of MAL) test(`avisa: ${n}`, (t) => assert.equal(escanear(conGuion(t, ext, src, extra)).avisos.length, 1));
for (const [n, ext, src, extra] of BIEN) test(`no avisa: ${n}`, (t) => assert.deepEqual(escanear(conGuion(t, ext, src, extra)).avisos, []));

test('un guion ejecutado directamente sin permiso se avisa', { skip: process.platform === 'win32' && 'Windows no tiene permiso de ejecución' }, (t) => {
  const raiz = proyecto(t, { hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR"/g.sh' }] }] }, archivos: { 'g.sh': '#!/bin/sh\nexit 0\n' } });
  assert.deepEqual(escanear(raiz).avisos, []);
  chmodSync(join(raiz, 'g.sh'), 0o644);
  const { avisos } = escanear(raiz);
  assert.deepEqual(avisos.map((a) => [a.regla, a.certeza]), [['guion-sin-permiso', 'confirmado']]);
});

test('un guion sin permiso lanzado con un intérprete no se avisa', (t) => {
  const raiz = conGuion(t, 'sh', 'exit 0');
  chmodSync(join(raiz, 'h.sh'), 0o644);
  assert.deepEqual(escanear(raiz).avisos, []);
});

test('lee los dos archivos y cuenta una vez el hook repetido', (t) => {
  const h = { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'true' }] }] };
  assert.equal(escanear(proyecto(t, { hooks: h, local: { hooks: h } })).hooks, 1);
});

test('avisa si disableAllHooks deja los hooks sin efecto', (t) => {
  const h = { PreToolUse: [{ hooks: [{ type: 'command', command: 'exit 2' }] }] };
  assert.equal(escanear(proyecto(t, { hooks: h, local: { disableAllHooks: true } })).avisos[0].regla, 'hooks-desactivados');
  assert.deepEqual(escanear(proyecto(t, { hooks: h, ajustes: { disableAllHooks: true }, local: { disableAllHooks: false } })).avisos, []);
});

test('scan nunca ejecuta el hook', (t) => {
  const raiz = proyecto(t, { hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'touch "$CLAUDE_PROJECT_DIR/EJECUTADO"; echo Blocked; exit 1' }] }] } });
  assert.equal(escanear(raiz).avisos.length, 1);
  assert.equal(existsSync(join(raiz, 'EJECUTADO')), false);
});

test('scan no carga ningún módulo capaz de lanzar procesos', () => {
  const vistos = new Set();
  const recorre = (f) => {
    if (vistos.has(f)) return;
    vistos.add(f);
    const s = readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /child_process|worker_threads|node:vm|\beval\(|new Function/);
    for (const m of s.matchAll(/from '(\.[^']+)'/g)) recorre(join(f, '..', m[1]));
  };
  recorre(join(REPO, 'src/scan.js'));
  assert.ok(vistos.size >= 9);
});

test('las líneas del JSON son correctas', () => {
  const l = lineasDeJson('{\n "a": [\n  1,\n  {"b": "x{,"}\n ],\n "c": {}\n}');
  assert.equal(l.get('a.1.b'), 4);
  assert.equal(l.get('c'), 6);
});
