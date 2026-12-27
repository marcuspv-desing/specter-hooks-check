import json
import sys

orden = json.load(sys.stdin)["tool_input"]["command"]
print("Política del proyecto, versión 3")
if "curl" in orden and "| sh" in orden:
    respuesta = {
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": "No se ejecutan guiones descargados",
        }
    }
    print(json.dumps(respuesta))
