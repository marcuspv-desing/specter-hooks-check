import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFile, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
export const EJEMPLOS = join(REPO, 'test', 'ejemplos');
export const listar = (tipo) => readdirSync(join(EJEMPLOS, tipo)).sort().map((n) => ({ nombre: n, ruta: join(EJEMPLOS, tipo, n) }));

/** Crea un proyecto temporal; `t` lo borra al terminar la prueba. */
export function proyecto(t, { hooks, archivos = {}, ajustes = {}, local }) {
  const raiz = mkdtempSync(join(tmpdir(), 'specter hooks ')); // con espacios a propósito
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 5 }));
  mkdirSync(join(raiz, '.claude'));
  if (hooks) writeFileSync(join(raiz, '.claude/settings.json'), typeof hooks === 'string' ? hooks : JSON.stringify({ ...ajustes, hooks }, null, 2));
  if (local) writeFileSync(join(raiz, '.claude/settings.local.json'), JSON.stringify(local, null, 2));
  for (const [n, s] of Object.entries(archivos)) { writeFileSync(join(raiz, n), s); chmodSync(join(raiz, n), 0o755); }
  return raiz;
}

const INTERPRETE = { sh: 'bash', py: 'python3', js: 'node' };
export const conGuion = (t, ext, fuente, { evento = 'PreToolUse', matcher, ...extra } = {}) => proyecto(t, {
  hooks: { [evento]: [{ matcher, hooks: [{ type: 'command', command: `${INTERPRETE[ext]} "$CLAUDE_PROJECT_DIR"/h.${ext}`, ...extra }] }] },
  archivos: { [`h.${ext}`]: fuente },
});

export const cli = (...args) => spawnSync(process.execPath, [join(REPO, 'bin/specter-hooks.js'), ...args], { encoding: 'utf8', cwd: REPO });

export const cliAsync = (...args) => new Promise((listo) => {
  execFile(process.execPath, [join(REPO, 'bin/specter-hooks.js'), ...args], { encoding: 'utf8', cwd: REPO }, (e, stdout) => listo({ status: e?.code ?? 0, stdout }));
});
