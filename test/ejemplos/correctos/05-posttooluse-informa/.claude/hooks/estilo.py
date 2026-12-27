import json, sys

contenido = json.load(sys.stdin)["tool_input"].get("content", "")
if "\t" in contenido:
    print("Usa espacios: los tabuladores no están permitidos en este proyecto", file=sys.stderr)
    sys.exit(2)
