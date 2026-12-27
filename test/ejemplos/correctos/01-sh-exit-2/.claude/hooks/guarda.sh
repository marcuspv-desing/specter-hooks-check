#!/bin/sh
entrada=$(cat)

if printf '%s' "$entrada" | grep -q 'rm -rf'; then
  echo "BLOCKED: borrado recursivo" >&2
  exit 2
fi
exit 0
