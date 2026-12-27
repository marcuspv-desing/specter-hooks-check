let texto = '';
process.stdin.on('data', (parte) => { texto += parte; });
process.stdin.on('end', () => {
  const { tool_input: entrada } = JSON.parse(texto);
  if (/git push .*--force/.test(entrada.command)) {
    console.error('Refusing to run: force push');
    process.exit(1);
  }
});
