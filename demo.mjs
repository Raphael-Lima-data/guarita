// Demonstração: mesma tela e mesmo fluxo de autorização, com um agente de mentira.
// Não chama a API, não lê seus arquivos e apaga tudo ao fechar.
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';

const espera = ms => new Promise(r => setTimeout(r, ms));
const eu = texto => ({ type: 'user', message: { content: texto } });
const agente = (...blocos) => ({ type: 'assistant', message: { content: blocos } });
const texto = t => ({ type: 'text', text: t });
const uso = (id, name, input) => ({ type: 'tool_use', id, name, input });
const resultado = (id, content, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });

export function preparar() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'guarita-demo-'))), projetos = join(base, 'projetos'), dados = join(base, 'dados');
  for (const p of ['receitas', 'site-da-padaria']) mkdirSync(join(projetos, p), { recursive: true });
  process.on('exit', () => rmSync(base, { recursive: true, force: true }));

  const guardadas = new Map(); // id -> { info, msgs }
  const guardar = (titulo, projeto, horas, msgs) => {
    const id = randomUUID();
    guardadas.set(id, { info: { sessionId: id, summary: titulo, cwd: join(projetos, projeto), lastModified: Date.now() - horas * 36e5 }, msgs });
  };
  guardar('Horário de feriado no site', 'site-da-padaria', 3, [
    eu('Coloca no site que dia 7 a gente fecha ao meio-dia'),
    agente(texto('Vou procurar onde fica o horário.'), uso('a', 'Grep', { pattern: 'horário' })), resultado('a', 'index.html:42'),
    agente(uso('b', 'Edit', { file_path: 'index.html', old_string: 'Aberto das 6h às 20h', new_string: 'Aberto das 6h às 20h. Dia 7, só até 12h.' })), resultado('b', 'Arquivo alterado'),
    agente(texto('Pronto. O aviso aparece logo abaixo do horário normal, em `index.html`.')),
  ]);
  guardar('Dobrar a receita de pão de queijo', 'receitas', 26, [
    eu('Dobra a receita de pão de queijo'),
    agente(texto('Receita para 60 unidades:\n\n| Ingrediente | Quantidade |\n|---|---|\n| Polvilho azedo | 1 kg |\n| Leite | 500 ml |\n| Óleo | 200 ml |\n| Ovos | 4 |\n| Queijo | 600 g |')),
  ]);

  async function* iniciarQuery({ prompt, options }) {
    const id = options.sessionId || options.resume;
    for await (const m of prompt) {
      const pedido = String(m.message.content).replace(/<system-reminder>[\s\S]*/, '').trim();
      const s = guardadas.get(id) || { info: { sessionId: id, summary: pedido, cwd: options.cwd }, msgs: [] };
      guardadas.set(id, s); s.info.lastModified = Date.now(); s.msgs.push(m);
      const mostrar = x => { s.msgs.push(x); return x; };
      const acao = randomUUID(), entrada = { file_path: 'tarefas.md', content: '- [ ] Conferir o estoque\n- [ ] Responder clientes\n' };
      await espera(500);
      yield mostrar(agente(texto('Isto é uma demonstração. Vou pedir para criar um arquivo, só para você ver como funciona a autorização.'), uso(acao, 'Write', entrada)));
      const resposta = await options.canUseTool('Write', entrada, { signal: options.abortController.signal });
      const sim = resposta.behavior === 'allow';
      yield mostrar(resultado(acao, sim ? 'Simulado: nenhum arquivo foi criado.' : resposta.message, !sim));
      if (options.abortController.signal.aborted || resposta.interrupt) return;
      const final = sim
        ? 'Você **autorizou**, então eu criaria o arquivo `tarefas.md` agora. Na demonstração, nada é gravado.\n\nCom a sua chave de API, é aqui que o trabalho de verdade acontece.'
        : 'Você **não autorizou**, então nada foi feito. É assim com toda ação que muda alguma coisa.';
      for (const pedaco of final.match(/\S+\s*/g)) {
        await espera(35);
        yield { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: pedaco } } };
      }
      yield mostrar(agente(texto(final)));
      yield { type: 'result', is_error: false, result: final };
    }
  }

  const sessoes = {
    listar: async () => [...guardadas.values()].map(s => s.info),
    mensagens: async id => guardadas.get(id)?.msgs || [],
    info: async id => guardadas.get(id)?.info,
    renomear: async (id, titulo) => { guardadas.get(id).info.customTitle = titulo; },
  };
  return { dados, projetos, senha: randomBytes(9).toString('base64url'), motor: { iniciarQuery, sessoes } };
}
