if grep -q 'rm -rf'; then
  echo "Forbidden: rm -rf" >&2
  exit 1
fi
