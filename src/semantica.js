// Qué bloquea y qué no, según https://code.claude.com/docs/en/hooks
// (consultada el 2026-12-26). scan y test usan estas mismas reglas.

// salida2: qué hace `exit 2`: 'bloquea', 'informa' (Claude lee stderr) o 'nada'.
// json: qué campo JSON decide en ese evento.
const ev = (salida2, json, nota) => ({ salida2, json, nota });

export const EVENTOS = {
  PreToolUse: ev('bloquea', 'permiso'),
  PreSkillShellCommand: ev('bloquea', 'permiso+decision'),
  PreModelSwitch: ev('bloquea', 'permiso+decision'),
  PermissionRequest: ev('nada', 'behavior', 'para denegar hay que devolver hookSpecificOutput.decision.behavior: "deny"'),
  UserPromptSubmit: ev('bloquea', 'decision'),
  UserPromptExpansion: ev('bloquea', 'decision'),
  Stop: ev('bloquea', 'decision'),
  SubagentStop: ev('bloquea', 'decision'),
  TeammateIdle: ev('bloquea', 'decision'),
  TaskCreated: ev('bloquea', 'decision'),
  TaskCompleted: ev('bloquea', 'decision'),
  ConfigChange: ev('bloquea', 'decision'),
  PostToolBatch: ev('bloquea', 'decision'),
  PreCompact: ev('bloquea', 'decision'),
  Elicitation: ev('bloquea', 'elicitation'),
  ElicitationResult: ev('bloquea', 'elicitation'),
  WorktreeCreate: ev('bloquea', null),
  WorktreeRemove: ev('bloquea', null),
  PostToolUse: ev('informa', null, 'la herramienta ya se ejecutó'),
  PostToolUseFailure: ev('informa', null, 'la herramienta ya falló'),
  PermissionDenied: ev('nada', null, 'la acción ya estaba denegada'),
  StopFailure: ev('nada', null, 'se ignoran la salida y el código'),
  Interrupt: ev('nada', null, 'se ignoran la salida y el código'),
  Notification: ev('nada', null, 'solo sirve para avisos'),
  SubagentStart: ev('nada', null, 'el subagente arranca igualmente'),
  SessionStart: ev('nada', null, 'la sesión arranca igualmente'),
  Setup: ev('nada', null, 'se ignora el código de salida'),
  SessionEnd: ev('nada', null, 'la sesión termina igualmente'),
  CwdChanged: ev('nada', null, 'el cambio ya ocurrió'),
  DirectoryAdded: ev('nada', null, 'el directorio ya se añadió'),
  FileChanged: ev('nada', null, 'el archivo ya cambió'),
  PostCompact: ev('nada', null, 'la compactación ya ocurrió'),
  PostModelSwitch: ev('nada', null, 'el modelo ya cambió'),
  InstructionsLoaded: ev('nada', null, 'se ignora el código de salida'),
  MessageDisplay: ev('nada', null, 'solo cambia el texto mostrado'),
};

// En estos eventos `onFailure: "block"` no tiene efecto.
const SIN_ON_FAILURE = new Set(['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle']);

export const puedeBloquear = (evento) =>
  EVENTOS[evento]?.salida2 === 'bloquea' || EVENTOS[evento]?.json === 'behavior';

export const enSegundoPlano = (hook) =>
  (hook.async === true || hook.asyncRewake === true) && hook.evento !== 'Interrupt';

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const leeJson = (t) => { try { return JSON.parse(t); } catch { return undefined; } };

/** Interpreta stdout como lo describe la documentación. */
export function leerStdout(texto, evento) {
  const t = texto.trim();
  if (!t) return { tipo: 'nada' };
  if (!t.startsWith('{') || !t.endsWith('}')) return { tipo: 'texto', texto: t };
  const obj = leeJson(t);
  if (obj === undefined) {
    const lineas = t.split('\n').filter((l) => l.trim()).map(leeJson);
    const variasLineas = lineas.length > 1 && lineas.every((l) => l !== undefined);
    if (variasLineas && !lineas.some((l) => esObjeto(l) && Object.keys(l).length)) return { tipo: 'texto', texto: t };
    return { tipo: 'invalido', error: 'el JSON de stdout no se puede interpretar' };
  }
  const error = errorDeEsquema(obj, evento);
  return error ? { tipo: 'invalido', error } : { tipo: 'json', obj };
}

function errorDeEsquema(o, evento) {
  if ('continue' in o && typeof o.continue !== 'boolean') return '"continue" debe ser true o false';
  if ('decision' in o && !['block', 'approve'].includes(o.decision)) return '"decision" solo admite "block"';
  const h = o.hookSpecificOutput;
  if (h === undefined) return null;
  if (!esObjeto(h)) return '"hookSpecificOutput" debe ser un objeto';
  if (h.hookEventName === undefined) return 'falta "hookEventName" dentro de "hookSpecificOutput"';
  if (h.hookEventName !== evento) return `"hookEventName" es "${h.hookEventName}" y el evento es "${evento}"`;
  if ('permissionDecision' in h && !['allow', 'deny', 'ask', 'defer'].includes(h.permissionDecision)) {
    return `"permissionDecision" no admite el valor "${h.permissionDecision}"`;
  }
  return null;
}

/** Decisión que transmite un JSON válido: 'deny', 'ask', 'defer', 'allow' o null. */
function decisionJson(o, evento) {
  const via = EVENTOS[evento]?.json;
  const h = o.hookSpecificOutput ?? {};
  if (via === 'behavior') return h.decision?.behavior ?? null;
  if (via === 'elicitation') {
    return o.decision === 'block' || ['decline', 'cancel'].includes(h.action) ? 'deny' : null;
  }
  if (via?.startsWith('permiso') && h.permissionDecision) return h.permissionDecision;
  // En PreToolUse `decision: "block"` está obsoleto, pero equivale a "deny".
  if (via && o.decision === 'block') return 'deny';
  return null;
}

/**
 * Resultado de una ejecución: BLOQUEA, DEJA PASAR o FALLA.
 * codigo null = el hook no arrancó o se canceló.
 */
export function clasificar({ evento, onFailure, codigo, salida, fallo }) {
  const e = EVENTOS[evento];
  const r = (resultado, motivo, extra = {}) => ({ resultado, motivo, ...extra });
  const falla = (motivo) =>
    onFailure === 'block' && puedeBloquear(evento) && !SIN_ON_FAILURE.has(evento)
      ? r('BLOQUEA', `${motivo}; "onFailure": "block" convierte el fallo en bloqueo`, { porFallo: true })
      : r('FALLA', `${motivo}; la acción continúa`);

  if (fallo) return falla(fallo);
  if (evento.startsWith('Worktree') && codigo !== 0) return r('BLOQUEA', `código ${codigo}`);
  if (codigo === 2) {
    return e?.salida2 === 'bloquea'
      ? r('BLOQUEA', 'código 2')
      : r('DEJA PASAR', `código 2 no bloquea en ${evento}${e?.nota ? `: ${e.nota}` : ''}`);
  }
  const conJson = salida.tipo === 'json';
  if (codigo !== 0 && (!conJson || onFailure === 'block' || e?.json === 'elicitation')) {
    return falla(`código ${codigo}, que no bloquea`);
  }
  if (salida.tipo === 'invalido') return falla(salida.error);
  if (conJson) {
    const d = decisionJson(salida.obj, evento);
    const sufijo = codigo === 0 ? '' : ` (el código ${codigo} se ignora porque el JSON es válido)`;
    if (d === 'deny') return r('BLOQUEA', `JSON que deniega${sufijo}`, { decision: d });
    if (d === 'ask') return r('DEJA PASAR', `pide confirmación al usuario${sufijo}`, { decision: d });
    if (d) return r('DEJA PASAR', `JSON "${d}"${sufijo}`, { decision: d });
    return r('DEJA PASAR', `JSON sin decisión de bloqueo${sufijo}`);
  }
  return r('DEJA PASAR', 'código 0 sin decisión');
}
