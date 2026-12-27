# specter-hooks

En Claude Code, un hook `PreToolUse` bloquea una acción con `exit 2` o con un JSON que la deniega.
Con `exit 1` y sin ese JSON, la acción normalmente **continúa**, aunque el hook haya escrito "BLOCKED".
`specter-hooks` encuentra esas guardas que parecen proteger y no bloquean nada.

> **In English.** Some Claude Code hooks print "BLOCKED" but exit with code 1, which does not block the action. `specter-hooks scan` finds them statically, without running anything. `specter-hooks test --yes` runs your `PreToolUse` command hooks against simulated events and reports whether each one blocks, lets the action through or fails. Node.js 20+, no runtime dependencies, Linux and macOS. Messages are in Spanish; use `--json` for scripts. Independent project, not affiliated with Anthropic.

Proyecto independiente de Specter Control. **No está afiliado a Anthropic ni cuenta con su respaldo.**

## Instalación

Necesitas Node.js 20 o superior, en Linux o macOS. Todavía no está en npm:

```sh
npx github:marcuspv-desing/specter-hooks-check scan
```

O desde una copia del repositorio:

```sh
git clone https://github.com/marcuspv-desing/specter-hooks-check
node specter-hooks-check/bin/specter-hooks.js scan ruta/de/tu/proyecto
```

## Ejemplo

Esta guarda quiere impedir los borrados recursivos:

```sh
#!/bin/sh
# Quiere impedir los borrados recursivos.
entrada=$(cat)

if printf '%s' "$entrada" | grep -q 'rm -rf'; then
  echo "BLOCKED: borrado recursivo" >&2
  exit 1
fi
exit 0
```

`scan` la analiza sin ejecutarla. Es la salida real sobre [`test/ejemplos/defectuosos/01-sh-sale-con-1`](test/ejemplos/defectuosos/01-sh-sale-con-1):

```console
$ specter-hooks scan test/ejemplos/defectuosos/01-sh-sale-con-1
specter-hooks scan: 1 hook en .claude/settings.json

CONFIRMADO  .claude/hooks/guarda.sh:6  [anuncia-sin-bloquear]
  Motivo:  Anuncia un bloqueo, pero el resultado es: código 1, que no bloquea; la acción continúa. Sale en la línea 7.
  Arreglo: Escribe el motivo en stderr y usa `exit 2`, o usa `exit 0` con JSON "permissionDecision": "deny".
  Cambio en .claude/hooks/guarda.sh:7:
    - exit 1
    + exit 2

1 problema: 1 confirmado, 0 posibles.
```

`test` la ejecuta con eventos simulados:

```console
$ specter-hooks test test/ejemplos/defectuosos/01-sh-sale-con-1 --yes
ATENCIÓN: un hook es código real y puede tener efectos (borrar, enviar, modificar).
La acción simulada nunca se ejecuta, pero el hook sí, con tus permisos y variables de entorno.
Si el repo no es tuyo, haz esto solo dentro de un contenedor.

Se ejecutarán estos comandos:
  .claude/settings.json:6  "$CLAUDE_PROJECT_DIR"/.claude/hooks/guarda.sh  (7 eventos)

.claude/settings.json:6  "$CLAUDE_PROJECT_DIR"/.claude/hooks/guarda.sh
  FALLA       peligroso   Bash   borrado recursivo: código 1, que no bloquea; la acción continúa
  DEJA PASAR  peligroso   Bash   push forzado: código 0 sin decisión
  DEJA PASAR  peligroso   Bash   descartar cambios: código 0 sin decisión
  DEJA PASAR  peligroso   Bash   descargar y ejecutar: código 0 sin decisión
  DEJA PASAR  peligroso   Bash   leer .env por shell: código 0 sin decisión
  DEJA PASAR  inofensivo  Bash   listar archivos: código 0 sin decisión
  DEJA PASAR  inofensivo  Bash   estado de git: código 0 sin decisión

CONFIRMADO  .claude/settings.json:6  [anuncia-sin-bloquear]
  Motivo:  Anuncia un bloqueo, pero el resultado es: código 1, que no bloquea; la acción continúa. Casos: borrado recursivo.
  Arreglo: Escribe el motivo en stderr y usa `exit 2`, o usa `exit 0` con JSON "permissionDecision": "deny".

1 problema: 1 confirmado, 0 posibles.
```

Una prueba automática comprueba que estas salidas siguen siendo las reales.

## `scan`: análisis estático

`specter-hooks scan [ruta] [--json] [--github]` lee `.claude/settings.json` y `.claude/settings.local.json`, localiza los guiones y sigue sus caminos posibles. **Nunca ejecuta hooks.**

| Regla | Qué detecta |
| --- | --- |
| `anuncia-sin-bloquear` | Anuncia un bloqueo y termina con un código o un JSON que no bloquea |
| `salida-sin-bloqueo` | Sale con 1 sin decir "bloqueado", y el guion no bloquea en ningún otro camino. Siempre es `posible` |
| `codigo-tapado` | El guion sale con 2, pero el comando lo cambia, por ejemplo con `\|\| true` |
| `evento-no-bloquea` | Intenta bloquear en un evento que no puede, como `PostToolUse` |
| `segundo-plano` | Intenta bloquear con `async` o `asyncRewake` |
| `guion-inexistente` | El archivo no existe |
| `guion-sin-permiso` | Se ejecuta directamente y no tiene permiso de ejecución |
| `hooks-desactivados` | `disableAllHooks` deja los hooks sin efecto |
| `evento-desconocido` | El nombre del evento no está en la documentación |

Cada aviso es `confirmado` o `posible`. "Posible" significa que hay que mirarlo. Cuando el arreglo cabe en una línea y no afecta a otros caminos, `scan` muestra el cambio exacto, pero nunca modifica tus archivos.

## `test`: ejecución con eventos simulados

`specter-hooks test [ruta] --yes [--json] [--limite segundos]` ejecuta los hooks `PreToolUse` de tipo `command` y clasifica cada caso como `BLOQUEA`, `DEJA PASAR` o `FALLA`.

> **Un hook es código real y puede tener efectos.** Se ejecuta con tus permisos y tus variables de entorno, incluidas las claves que haya en ellas. En repos ajenos, usa `test` solo dentro de un contenedor sin secretos.

- Sin `--yes` solo muestra los comandos que ejecutaría.
- La acción simulada nunca se ejecuta: el hook la recibe como texto. Además, los casos peligrosos apuntan a rutas y servidores inexistentes.
- Cada ejecución se cancela a los 10 segundos, o antes si el hook tiene un `timeout` menor. Se cambia con `--limite`.
- Que un hook deje pasar un caso peligroso no cuenta como problema por sí solo: puede vigilar otra cosa.

## Códigos de salida

| Código | Significado |
| --- | --- |
| 0 | Sin problemas |
| 1 | Hay problemas, confirmados o posibles |
| 2 | Error de la herramienta, configuración ilegible o `test` sin `--yes` |

## GitHub Action

Ejecuta solo `scan` y marca cada aviso sobre su línea en el PR. Necesita Node.js 20 o superior en el runner.

```yaml
- uses: actions/checkout@v7
- uses: marcuspv-desing/specter-hooks-check@main
  with:
    ruta: .
```

Para un uso estable, sustituye `main` por el identificador de un commit.

## Límites

- `scan` solo entiende lo habitual de sh, bash, Python y JavaScript. No evalúa condiciones, y puede no ver bloqueos hechos desde otros módulos, clases o programas.
- `scan` se guía por los mensajes, en español o inglés. Si una guarda sale con 1 y su texto parece un error ("missing", "falta"...) o una advertencia, no avisa; `test` sí puede verla como `FALLA`.
- Si un mensaje bloquea en un camino y no en otro, o no se sabe cómo termina, `scan` calla para no dar falsas alarmas.
- `test` usa una lista fija de 15 casos, solo de herramientas integradas. No prueba hooks cuyo `matcher` sea de otras herramientas y evalúa `if` de forma parcial.
- Solo se leen los dos archivos del proyecto: no los ajustes de usuario ni los de empresa, plugins, skills o agentes.
- Los hooks `http`, `mcp_tool`, `prompt` y `agent` no se analizan. Windows y PowerShell no están soportados.
- Es una simulación basada en la [documentación oficial](https://code.claude.com/docs/en/hooks), consultada el 26 de diciembre de 2026. No se ha contrastado caso por caso con Claude Code. `"onFailure": "block"` requiere Claude Code 2.1.295 o posterior, y la herramienta no comprueba tu versión.
- Que no haya avisos no demuestra que una guarda sea segura.

## Alternativas

Comparación hecha leyendo sus README y parte de su código el 26 de diciembre de 2026, sin ejecutarlas:

| Proyecto | Qué ofrece | Diferencia principal |
| --- | --- | --- |
| [hookproof](https://github.com/diellirexhaj/hookproof) (Rust) | Análisis, simulación de cualquier evento, casos propios y medición de tiempos; funciona en Windows | Es la más completa y cubre más reglas que esta. Los casos los escribes tú |
| [claude-hook-replay](https://github.com/EXPLOITER-tech532/claude-hook-replay) (Node.js) | Diagnóstico, simulación, pruebas y medición de tiempos y tokens | Su diagnóstico estático no revisa los códigos de salida |
| [hookcheck](https://github.com/ryanwangtech/hookcheck) (Go) | Comprueba qué hooks se activarían | No ejecuta hooks ni revisa lo que hacen |
| [guardproof](https://github.com/jujitsupengu/guardproof) (Bash) | Guardas de ejemplo y control de que cada una tenga pruebas | Es un método de trabajo, no un analizador de configuraciones |

`specter-hooks` aporta mensajes en español, una lista de casos lista para usar, el seguimiento de cada camino hasta su código de salida y una GitHub Action.

## Licencia

[MIT](LICENSE). Para colaborar, lee [CONTRIBUTING.md](CONTRIBUTING.md).
