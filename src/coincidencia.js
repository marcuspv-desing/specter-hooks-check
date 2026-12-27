// Decide si un hook se dispara para un evento de herramienta (matcher e `if`).

/** true/false, o null si el matcher no es una expresión regular válida. */
export function coincideMatcher(matcher, herramienta) {
  if (matcher === undefined || matcher === '' || matcher === '*') return true;
  if (/^[\w\-\s,|]+$/.test(matcher)) {
    return matcher.split(/[|,]/).map((s) => s.trim()).includes(herramienta);
  }
  try { return new RegExp(matcher).test(herramienta); } catch { return null; }
}

/** 'si', 'no' o 'supuesto' (no lo evaluamos con certeza y se ejecuta igual). */
export function coincideIf(regla, herramienta, entrada) {
  if (regla === undefined) return 'si';
  const m = /^([\w-]+)(?:\((.*)\))?$/s.exec(regla);
  if (!m) return 'supuesto';
  if (m[1] !== herramienta) return 'no';
  if (m[2] === undefined || m[2] === '*') return 'si';
  if (herramienta !== 'Bash' || /[$`]/.test(entrada.command)) return 'supuesto';
  const patron = m[2].replace(/:\*$/, ' *');
  const re = new RegExp(`^${patron.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/ \*$/, '(?: .*)?').replace(/\*/g, '.*')}$`, 's');
  return entrada.command.split(/&&|\|\||[;|\n]/).some((c) => re.test(c.trim())) ? 'si' : 'no';
}
