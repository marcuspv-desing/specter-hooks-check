#!/usr/bin/env bash
if grep -q 'git push'; then
  cat <<'JSON'
{
  "hookSpecificOutput": {
    "hookEventName": "PermissionRequest",
    "decision": { "behavior": "deny", "message": "Push rejected: hazlo a mano" }
  }
}
JSON
fi
