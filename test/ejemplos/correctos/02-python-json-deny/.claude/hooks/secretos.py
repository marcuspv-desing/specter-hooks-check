import json
import sys


def denegar(motivo):
    print(json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": motivo,
        }
    }))
    sys.exit(0)


ruta = json.load(sys.stdin)["tool_input"].get("file_path", "")
if ruta.endswith(".env"):
    denegar("Blocked: archivo con secretos")
