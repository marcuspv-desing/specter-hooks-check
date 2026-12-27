if grep -q 'rm -rf'; then
  echo "Blocked by policy" >&2
  exit 2
fi
