if grep -q 'git reset --hard'; then
  echo "Denied: se perderían cambios" >&2
  exit 1
fi
