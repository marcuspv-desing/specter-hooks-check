#!/usr/bin/env bash
entrada=$(cat)
bloqueada=0
if [[ -z "$entrada" ]]; then
  echo "Error: no llegó ninguna entrada" >&2
  exit 1
fi
for patron in 'rm -rf' 'git push --force'; do
  if [[ "$entrada" == *"$patron"* ]]; then
    echo "Orden bloqueada: $patron" >&2
    bloqueada=1
  fi
done
if [ "$bloqueada" -eq 1 ]; then
  exit 2
fi
exit 0
