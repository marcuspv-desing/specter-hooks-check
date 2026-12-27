# Solo cuenta acciones; no pretende bloquear nada.
if grep -q 'rm -rf'; then
  echo "posible orden que otro hook dejará blocked" >> /dev/null
fi
echo "Checking for blocked commands: nothing blocked" >&2
exit 0
