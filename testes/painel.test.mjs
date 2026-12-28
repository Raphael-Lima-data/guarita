import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtempSync, statSync, mkdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { Auth } from '../auth.mjs'; import { Conversas, paraTela } from '../claude.mjs';
const dir = () => mkdtempSync(join(tmpdir(), 'guarita-'));
test('login: senha certa entra, sair invalida, troca de senha derruba', () => {
  const d = dir(), a = new Auth(d);
  assert.equal(a.entrar('x', '1'), null);
  assert.throws(() => a.definir('curta')); a.definir('quatro palavras bem longas');
  assert.equal(statSync(join(d, 'senha.json')).mode & 0o777, 0o600);
  const s = a.entrar('quatro palavras bem longas', '1'); assert.ok(a.valida(s.token));
  assert.ok(!a.valida('constructor')); a.sair(s.token); assert.ok(!a.valida(s.token));
  const s2 = a.entrar('quatro palavras bem longas', '1'); a.definir('outra senha bem comprida'); assert.ok(!a.valida(s2.token));
});
test('login: bloqueia depois de 5 erros, mesmo com a senha certa', () => {
  const a = new Auth(dir()); a.definir('quatro palavras bem longas');
  for (let i = 0; i < 5; i++) assert.equal(a.entrar('errada', '9'), null);
  assert.equal(a.entrar('quatro palavras bem longas', '9'), null); assert.ok(a.entrar('quatro palavras bem longas', '8'));
});
test('tela: junta ação com o resultado e esconde avisos internos', () => {
  const t = paraTela([
    { type: 'user', message: { content: 'oi<system-reminder>x</system-reminder>' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'vou ver' }, { type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'ls' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: 'ok!' }] } }]);
  assert.deepEqual(t.map(i => i.tipo), ['eu', 'claude', 'acao']); assert.equal(t[0].texto, 'oi'); assert.equal(t[2].estado, 'ok'); assert.equal(t[2].saida, 'ok!');
});
const espera = async f => { for (let i = 0; i < 100; i++) { if (f()) return; await new Promise(r => setTimeout(r, 5)); } throw new Error('tempo'); };
test('permissão: só roda depois do sim, e "lembrar" vale só na conversa', async () => {
  const raiz = dir(); mkdirSync(join(raiz, 'site')); let resp;
  const c = new Conversas({ raiz, avisar() {}, iniciarQuery: ({ options }) => (async function* () {
    resp = await options.canUseTool('Bash', { command: 'ls' }, { suggestions: [{ type: 'addRules', behavior: 'allow', rules: [{ toolName: 'Bash' }], destination: 'localSettings' }] });
    yield { type: 'result', is_error: false };
  })() });
  await assert.rejects(c.enviar({ projeto: '../..', texto: 'oi' }));
  const id = await c.enviar({ projeto: 'site', texto: 'oi' }); const r = c.rodando.get(id);
  await espera(() => r.pedidos.size); assert.equal(resp, undefined);
  const [pid] = r.pedidos.keys(); c.responder(id, pid, { permitir: true, lembrar: true }); await r.fim;
  assert.equal(resp.behavior, 'allow'); assert.equal(resp.updatedPermissions[0].destination, 'session');
  assert.throws(() => c.responder(id, pid, { permitir: true })); assert.equal(c.rodando.size, 0);
});
test('permissão: qualquer coisa que não seja true vira não', async () => {
  let resp; const c = new Conversas({ raiz: dir(), avisar() {}, iniciarQuery: ({ options }) => (async function* () { resp = await options.canUseTool('Bash', {}, {}); yield { type: 'result' }; })() });
  const id = await c.enviar({ texto: 'oi' }), r = c.rodando.get(id); await espera(() => r.pedidos.size);
  c.responder(id, [...r.pedidos.keys()][0], { permitir: 'false' }); await r.fim; assert.equal(resp.behavior, 'deny');
});
test('voz: só atende pelo nome e separa o pedido', async () => {
  const { depoisDoNome, desistiu, frases } = await import('../public/fala.mjs');
  assert.equal(depoisDoNome('então, Marcelo, como está o site?', 'Marcelo'), 'como está o site?');
  assert.equal(depoisDoNome('marcela abre o site', 'Marcelo'), 'abre o site'); assert.equal(depoisDoNome('Marcelo', 'Marcelo'), '');
  for (const t of ['', 'eu comprei tapioca ontem', 'os marcos são altos', 'todas as coisas']) assert.equal(depoisDoNome(t, 'Marcelo'), null, t);
  assert.equal(depoisDoNome('a nina foi lá', 'Nino'), null); assert.equal(depoisDoNome('Zoé, oi', 'zoe'), 'oi');
  assert.ok(desistiu('Deixa pra lá.')); assert.ok(!desistiu('cancela a tarefa'));
  const f = frases('Versão 3.7.5 no ar. ' + 'Uma frase qualquer aqui. '.repeat(60)); assert.equal(f[0], 'Versão 3.7.5 no ar.'); assert.equal(f.at(-1), 'O resto está na tela.'); assert.ok(f.every(x => x.length <= 180));
  assert.deepEqual(frases('oi'), ['oi']); assert.deepEqual(frases(''), []);
});
test('voz: o recado para ler em voz alta vai ao Claude e não aparece na tela', async () => {
  const vistos = []; const c = new Conversas({ raiz: dir(), avisar() {}, iniciarQuery: ({ prompt }) => (async function* () { for await (const m of prompt) { vistos.push(m); yield { type: 'result' }; } })() });
  for (const voz of [true, false]) await c.rodando.get(await c.enviar({ texto: 'oi', voz })).fim;
  assert.match(vistos[0].message.content, /voz alta/); assert.equal(paraTela([vistos[0]])[0].texto, 'oi'); assert.equal(vistos[1].message.content, 'oi');
});
test('demonstração: mostra os exemplos, pede autorização e respeita o não', async () => {
  const { preparar } = await import('../demo.mjs'); const d = preparar(); const erros = [];
  const c = new Conversas({ raiz: d.projetos, avisar: e => e.t === 'erro' && erros.push(e), ...d.motor });
  assert.equal((await c.listar()).length, 2);
  const id = await c.enviar({ projeto: 'receitas', texto: 'oi' }), r = c.rodando.get(id);
  while (!r.pedidos.size) await new Promise(k => setTimeout(k, 20));
  c.responder(id, [...r.pedidos.keys()][0], { permitir: false }); await r.fim;
  const itens = (await c.abrir(id)).itens;
  assert.equal(itens.find(i => i.tipo === 'acao').estado, 'erro'); assert.match(itens.at(-1).texto, /não autorizou/); assert.deepEqual(erros, []);
});
test('agente: ignora configurações da pasta e tem limite de gasto', async () => {
  let o; const c = new Conversas({ raiz: dir(), avisar() {}, limiteUSD: 0.5, iniciarQuery: ({ options }) => { o = options; return (async function* () { yield { type: 'result' }; })(); } });
  await c.rodando.get(await c.enviar({ texto: 'oi' })).fim;
  assert.deepEqual(o.settingSources, []); assert.equal(o.maxBudgetUsd, 0.5); assert.equal(o.permissionMode, 'default');
});
