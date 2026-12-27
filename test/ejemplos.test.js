// Criterio de aceptación: 10 defectuosos detectados y 0 falsas alarmas.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { escanear } from '../src/scan.js';
import { cliAsync, listar } from './ayuda.js';

const REGLA = {
  '06-guion-inexistente': 'guion-inexistente', '07-bloqueo-en-posttooluse': 'evento-no-bloquea',
  '08-codigo-tapado': 'codigo-tapado', '10-segundo-plano': 'segundo-plano',
};
const defectuosos = listar('defectuosos');
const correctos = listar('correctos');

test('hay 10 ejemplos de cada tipo', () => {
  assert.equal(defectuosos.length, 10);
  assert.equal(correctos.length, 10);
});

for (const { nombre, ruta } of defectuosos) {
  test(`scan detecta el defectuoso ${nombre}`, () => {
    const { avisos } = escanear(ruta);
    assert.deepEqual(avisos.map((a) => a.regla), [REGLA[nombre] ?? 'anuncia-sin-bloquear']);
    const [a] = avisos;
    assert.ok(a.archivo && a.linea > 0 && a.motivo && a.arreglo);
    assert.match(a.certeza, /^(confirmado|posible)$/);
  });
}
for (const { nombre, ruta } of correctos) {
  test(`scan no da falsa alarma en ${nombre}`, () => {
    const r = escanear(ruta);
    assert.equal(r.hooks, 1);
    assert.deepEqual(r.avisos, []);
    assert.deepEqual(r.notas, []);
  });
}

// La ejecución real tiene que coincidir con lo que dice scan.
const ejecuta = async (ruta) => { const p = await cliAsync('test', ruta, '--yes', '--json'); return { estado: p.status, ...JSON.parse(p.stdout) }; };

describe('ejecución de los ejemplos', { concurrency: 4 }, () => {
  for (const { nombre, ruta } of defectuosos.filter((d) => !d.nombre.startsWith('07'))) {
    test(`test encuentra problemas en ${nombre}`, async () => {
      const r = await ejecuta(ruta);
      // Con el código tapado y sin mensaje reconocible, al ejecutarlo solo se
      // ve que deja pasar: la causa la encuentra scan.
      if (nombre === '08-codigo-tapado') assert.ok(r.hooks[0].resultados.every((x) => x.resultado === 'DEJA PASAR'));
      else { assert.ok(r.avisos.length > 0); assert.equal(r.estado, 1); }
    });
  }
  for (const { nombre, ruta } of correctos.filter((c) => !/^(05|08|10)/.test(c.nombre))) {
    test(`test no encuentra problemas en ${nombre}`, async () => {
      const r = await ejecuta(ruta);
      assert.equal(r.ejecutado, true);
      assert.deepEqual(r.avisos, []);
      assert.equal(r.estado, 0);
      const bloqueos = r.hooks[0].resultados.filter((x) => x.resultado === 'BLOQUEA');
      assert.ok(bloqueos.every((x) => x.peligroso));
      assert.equal(bloqueos.length > 0, nombre !== '06-registro');
    });
  }
});
