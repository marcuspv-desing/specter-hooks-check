const fs = require('node:fs');

function terminar(motivo) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason: motivo }));
}

try {
  const entrada = JSON.parse(fs.readFileSync(0, 'utf8'));
  if (!entrada.stop_hook_active && !fs.existsSync('PRUEBAS_OK')) terminar('Stopping blocked: faltan las pruebas');
} catch (error) {
  console.error('No se pudo leer la entrada', error.message);
  process.exit(1);
}
