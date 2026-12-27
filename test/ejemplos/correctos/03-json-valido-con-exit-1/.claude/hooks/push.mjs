// Con un JSON válido, Claude Code ignora el código 1 y aplica la decisión.
import { readFileSync } from 'node:fs';

const { tool_input: entrada } = JSON.parse(readFileSync(0, 'utf8'));
if (entrada.command.includes('push --force')) {
  const salida = {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: 'Push forzado bloqueado',
    },
  };
  console.log(JSON.stringify(salida));
  process.exitCode = 1;
}
