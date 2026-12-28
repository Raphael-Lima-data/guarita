// Define a senha do painel. Rode no terminal: nada aparece enquanto você digita.
import { join } from 'node:path';
import { Auth } from './auth.mjs';
import { perguntar } from './terminal.mjs';
if (!process.stdin.isTTY) { console.error('Rode em um terminal interativo.'); process.exit(1); }
const auth = new Auth(process.env.GUARITA_DADOS || join(import.meta.dirname, 'dados'));
for (;;) {
  const a = await perguntar('Senha nova do painel (12 caracteres ou mais): ');
  if (a.length < 12) { console.log('Curta demais. Dica: junte quatro palavras.'); continue; }
  if (a !== await perguntar('Repita a senha: ')) { console.log('Não conferem. Tente de novo.'); continue; }
  auth.definir(a); console.log('Senha salva.'); break;
}
