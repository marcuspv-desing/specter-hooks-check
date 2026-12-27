# Contribuir

1. Necesitas Node.js 20 o superior, `sh`, `bash` y `python3`. No hay dependencias que instalar.
2. Ejecuta `npm test` antes de enviar cambios.
3. Si cambias una regla, añade un caso que deba avisar y otro parecido que no deba.
4. Las reglas no pueden depender del nombre ni del texto exacto de los ejemplos.
5. Lo que afirme la herramienta debe estar en la [documentación oficial de hooks](https://code.claude.com/docs/en/hooks). Si solo es probable, el aviso es `posible`.
6. `scan` no puede ejecutar nada: hay una prueba que lo vigila.

Al informar de un error, incluye el hook mínimo que lo reproduce. No publiques secretos ni nombres de repos ajenos con guardas defectuosas: avisa antes a sus autores.
