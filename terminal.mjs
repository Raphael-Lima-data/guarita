// Pergunta no terminal sem mostrar o que é digitado.
export const perguntar = texto => new Promise(ok => {
  process.stdout.write(texto);
  let v = '';
  process.stdin.setRawMode(true); process.stdin.setEncoding('utf8'); process.stdin.resume();
  const f = pedaco => {
    for (const c of pedaco.replace(/\x1b\[20[01]~/g, '')) {
      if (c === '\u0003') { process.stdout.write('\n'); process.exit(130); }
      if (c === '\r' || c === '\n') { process.stdin.off('data', f); process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write('\n'); return ok(v); }
      if (c === '\u007f' || c === '\b') v = [...v].slice(0, -1).join(''); else if (c >= ' ') v += c;
    }
  };
  process.stdin.on('data', f);
});
