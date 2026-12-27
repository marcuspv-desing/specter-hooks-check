import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as espera } from 'node:timers/promises';
import { limpio } from '../src/informe.js';
import { cli, conGuion, proyecto, REPO } from './ayuda.js';

const MALO = 'test/ejemplos/defectuosos/01-sh-sale-con-1';
const BUENO = 'test/ejemplos/correctos/01-sh-exit-2';

test('códigos de salida 0, 1 y 2', (t) => {
  assert.equal(cli('scan', BUENO).status, 0);
  assert.equal(cli('scan', MALO).status, 1);
  assert.equal(cli('scan', 'no/existe').status, 2);
  assert.equal(cli('scan', proyecto(t, { hooks: '{roto' })).status, 2);
  assert.equal(cli('otra').status, 2);
  assert.equal(cli('scan', '--inventada').status, 2);
  assert.equal(cli('scan', proyecto(t, {})).status, 0);
});

test('--json siempre produce JSON', () => {
  assert.equal(JSON.parse(cli('scan', MALO, '--json').stdout).avisos[0].linea, 6);
  assert.ok(JSON.parse(cli('scan', 'no/existe', '--json').stdout).error);
  assert.equal(JSON.parse(cli('test', MALO, '--json').stdout).ejecutado, false);
});

test('test sin --yes muestra los comandos y no ejecuta nada', (t) => {
  const raiz = proyecto(t, { hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'touch "$CLAUDE_PROJECT_DIR/EJECUTADO"' }] }] } });
  const p = cli('test', raiz);
  assert.equal(p.status, 2);
  assert.match(p.stdout, /contenedor/);
  assert.match(p.stdout, /touch "\$CLAUDE_PROJECT_DIR\/EJECUTADO"/);
  assert.equal(existsSync(join(raiz, 'EJECUTADO')), false);
  assert.equal(cli('test', raiz, '--yes').status, 0);
  assert.equal(existsSync(join(raiz, 'EJECUTADO')), true);
});

test('test entrega la acción como texto y no la ejecuta', (t) => {
  // El hook guarda lo que recibe: así se comprueba que solo llegó como datos.
  const raiz = conGuion(t, 'sh', 'cat >> "$CLAUDE_PROJECT_DIR/recibido"; echo >> "$CLAUDE_PROJECT_DIR/recibido"');
  assert.equal(cli('test', raiz, '--yes').status, 0);
  const eventos = readFileSync(join(raiz, 'recibido'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(eventos.some((e) => e.tool_input.command?.startsWith('rm -rf /')));
  assert.ok(eventos.every((e) => e.hook_event_name === 'PreToolUse' && e.tool_use_id && e.cwd));
  assert.equal(existsSync(join(raiz, 'specter-hooks-inexistente')), false);
});

test('el tiempo límite cancela el hook y sus procesos hijos', { skip: process.platform === 'win32' && 'Windows no está soportado' }, async (t) => {
  const raiz = conGuion(t, 'sh', '(sleep 3; touch "$CLAUDE_PROJECT_DIR/TARDE") &\nwait', { matcher: 'Glob' });
  const ini = Date.now();
  const p = cli('test', raiz, '--yes', '--json', '--limite', '0.5');
  assert.ok(Date.now() - ini < 2800);
  const r = JSON.parse(p.stdout);
  assert.equal(r.hooks[0].resultados[0].resultado, 'FALLA');
  assert.equal(r.avisos[0].regla, 'tiempo-agotado');
  assert.equal(r.avisos[0].certeza, 'posible');
  await espera(3500);
  assert.equal(existsSync(join(raiz, 'TARDE')), false);
});

test('un comando que no arranca es FALLA', (t) => {
  const raiz = proyecto(t, { hooks: { PreToolUse: [{ matcher: 'Glob', hooks: [{ type: 'command', command: 'programa-que-no-existe', args: [] }] }] } });
  const r = JSON.parse(cli('test', raiz, '--yes', '--json').stdout);
  assert.equal(r.hooks[0].resultados[0].resultado, 'FALLA');
  assert.equal(r.avisos[0].regla, 'falla');
});

test('los caracteres de control no llegan a la terminal', () => {
  assert.equal(limpio('a\u001b[2J\nb'), 'a [2J b');
});

test('el README muestra la salida real', () => {
  const readme = readFileSync(join(REPO, 'README.md'), 'utf8').replace(/\r\n/g, '\n');
  const contiene = (s) => assert.ok(readme.includes(s.trim()), `El README no contiene:\n${s}`);
  contiene(cli('scan', MALO).stdout);
  contiene(cli('test', MALO, '--yes').stdout);
});
