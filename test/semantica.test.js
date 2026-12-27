// Casos de la tabla "Exit code output" de la documentación oficial.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coincideIf, coincideMatcher } from '../src/coincidencia.js';
import { clasificar, leerStdout } from '../src/semantica.js';

const json = (permissionDecision) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision } });
const r = (codigo, stdout = '', extra = {}) => {
  const evento = extra.evento ?? 'PreToolUse';
  return clasificar({ evento, codigo, salida: leerStdout(stdout, evento), ...extra }).resultado;
};

test('códigos y JSON en PreToolUse', () => {
  assert.equal(r(0), 'DEJA PASAR');
  assert.equal(r(1), 'FALLA');
  assert.equal(r(127), 'FALLA');
  assert.equal(r(2), 'BLOQUEA');
  assert.equal(r(0, json('deny')), 'BLOQUEA');
  assert.equal(r(1, json('deny')), 'BLOQUEA');
  assert.equal(r(1, json('allow')), 'DEJA PASAR');
  assert.equal(r(2, json('allow')), 'BLOQUEA');
  assert.equal(r(2, '{mal}'), 'BLOQUEA');
  assert.equal(r(0, '{mal}'), 'FALLA');
  assert.equal(r(0, json('quizá')), 'FALLA');
  assert.equal(r(0, `hola\n${json('deny')}`), 'DEJA PASAR');
  assert.equal(r(0, '{"continue": false}'), 'DEJA PASAR');
});
test('onFailure: "block" convierte los fallos en bloqueos', () => {
  const b = { onFailure: 'block' };
  assert.equal(r(1, '', b), 'BLOQUEA');
  assert.equal(r(1, json('allow'), b), 'BLOQUEA');
  assert.equal(r(null, '', { ...b, fallo: 'tiempo' }), 'BLOQUEA');
  assert.equal(r(0, '', b), 'DEJA PASAR');
  assert.equal(r(1, '', { ...b, evento: 'Stop' }), 'FALLA');
});
test('eventos con reglas propias', () => {
  assert.equal(r(2, '', { evento: 'PostToolUse' }), 'DEJA PASAR');
  assert.equal(r(2, '', { evento: 'PermissionRequest' }), 'DEJA PASAR');
  assert.equal(r(1, '', { evento: 'WorktreeCreate' }), 'BLOQUEA');
  assert.equal(r(0, '{"decision":"block"}', { evento: 'Stop' }), 'BLOQUEA');
});
test('matchers', () => {
  assert.equal(coincideMatcher(undefined, 'Bash'), true);
  assert.equal(coincideMatcher('*', 'Bash'), true);
  assert.equal(coincideMatcher('Edit, Write', 'Write'), true);
  assert.equal(coincideMatcher('Edit', 'NotebookEdit'), false);
  assert.equal(coincideMatcher('Edit.*', 'NotebookEdit'), true);
  assert.equal(coincideMatcher('bash', 'Bash'), false);
  assert.equal(coincideMatcher('(', 'Bash'), null);
});
test('campo if', () => {
  const c = (command) => ({ command });
  assert.equal(coincideIf('Bash(git *)', 'Bash', c('npm test && git push')), 'si');
  assert.equal(coincideIf('Bash(rm *)', 'Bash', c('ls -la')), 'no');
  assert.equal(coincideIf('Edit(*.ts)', 'Bash', c('ls')), 'no');
  assert.equal(coincideIf('Edit(*.ts)', 'Edit', {}), 'supuesto');
});
