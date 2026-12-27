import json, sys

contenido = json.load(sys.stdin)["tool_input"].get("content", "")
if "PRIVATE KEY" in contenido:
    sys.stderr.write("Escritura rechazada: contiene una clave privada\n")
    sys.exit(2)
