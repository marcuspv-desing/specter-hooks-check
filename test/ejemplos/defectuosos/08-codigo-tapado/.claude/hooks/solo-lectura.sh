if grep -Eq 'rm -rf|git push'; then
  echo "Este proyecto es de solo lectura" >&2
  exit 2
fi
