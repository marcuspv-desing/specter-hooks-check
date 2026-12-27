#!/bin/sh
# Quiere impedir los borrados recursivos.
entrada=$(cat)

if printf '%s' "$entrada" | grep -q 'rm -rf'; then
  echo "BLOCKED: borrado recursivo" >&2
  exit 1
fi
exit 0
