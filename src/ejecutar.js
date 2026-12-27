// Ejecuta UN hook con un evento simulado por stdin. Es el único módulo que
// lanza procesos, y nunca recibe la acción simulada como comando.
import { spawn } from 'node:child_process';

const MAX_SALIDA = 1024 * 1024;
const GRUPOS = process.platform !== 'win32';
const activos = new Set();

function matar(hijo) {
  try {
    if (GRUPOS) process.kill(-hijo.pid, 'SIGKILL'); else hijo.kill('SIGKILL');
  } catch { /* ya había terminado */ }
}

/** Mata los hooks que sigan en marcha (por ejemplo, al pulsar Ctrl+C). */
export const matarTodos = () => activos.forEach(matar);

export function ejecutarHook(hook, raiz, entrada, limiteMs) {
  return new Promise((listo) => {
    const env = { ...process.env, CLAUDE_PROJECT_DIR: raiz };
    // Claude Code tampoco pasa estas variables a los hooks.
    for (const k of Object.keys(env)) if (k === 'CLAUDE_CODE_OAUTH_TOKEN' || k.startsWith('OTEL_')) delete env[k];
    const pon = (s) => String(s).replaceAll('${CLAUDE_PROJECT_DIR}', () => raiz);
    const [cmd, args] = Array.isArray(hook.args) ? [pon(hook.command), hook.args.map(pon)] : ['sh', ['-c', hook.command]];

    let hijo;
    const r = { codigo: null, stdout: '', stderr: '', fallo: null, agotado: false };
    try {
      hijo = spawn(cmd, args, { cwd: raiz, env, detached: GRUPOS, windowsHide: true, stdio: 'pipe' });
    } catch (e) {
      listo({ ...r, fallo: `no se pudo iniciar (${e.code ?? e.message})` });
      return;
    }
    activos.add(hijo);
    let hecho = false;
    const fin = () => {
      if (hecho) return;
      hecho = true;
      clearTimeout(reloj);
      activos.delete(hijo);
      if (hijo.pid) matar(hijo); // no deja procesos huérfanos
      hijo.stdout.destroy(); hijo.stderr.destroy();
      listo(r);
    };
    const reloj = setTimeout(() => {
      r.agotado = true;
      r.fallo = `superó el límite de ${limiteMs / 1000} s`;
      matar(hijo);
      fin();
    }, limiteMs);

    for (const canal of ['stdout', 'stderr']) {
      hijo[canal].setEncoding('utf8');
      hijo[canal].on('data', (d) => { if (r[canal].length < MAX_SALIDA) r[canal] += d; });
    }
    hijo.stdin.on('error', () => {}); // el hook puede no leer su entrada
    hijo.on('error', (e) => { r.fallo = `no se pudo iniciar (${e.code ?? e.message})`; fin(); });
    hijo.on('exit', (codigo, senal) => {
      r.codigo = codigo;
      if (codigo === null && !r.fallo) r.fallo = `terminó por la señal ${senal}`;
      setTimeout(fin, 300); // si un proceso hijo retiene la salida, no se espera más
    });
    hijo.on('close', fin);
    hijo.stdin.end(JSON.stringify(entrada));
  });
}
