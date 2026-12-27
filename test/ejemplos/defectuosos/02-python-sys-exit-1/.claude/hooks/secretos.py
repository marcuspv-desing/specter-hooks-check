import json
import sys


def main():
    datos = json.load(sys.stdin)
    ruta = datos.get("tool_input", {}).get("file_path", "")
    if ruta.endswith(".env"):
        print(f"Access denied: {ruta}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
