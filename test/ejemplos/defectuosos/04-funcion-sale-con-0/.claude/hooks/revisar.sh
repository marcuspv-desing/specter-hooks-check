#!/usr/bin/env bash
detener() {
  echo "$1" >&2
  exit 0
}

orden=$(cat)
case "$orden" in
  *"git reset --hard"*) detener "Acción bloqueada: se perderían cambios" ;;
  *) exit 0 ;;
esac
