// Conversas com o agente: inicia, acompanha, pede autorização e para.
import { query, listSessions, getSessionMessages, getSessionInfo, renameSession } from '@anthropic-ai/claude-agent-sdk';
import { randomUUID } from 'node:crypto';
import { readdirSync, realpathSync } from 'node:fs';
import { join, basename } from 'node:path';

const MAX_RODANDO = 3;
const curto = (t, n = 4000) => { t = String(t ?? ''); return t.length > n ? t.slice(0, n) + '\n(cortado)' : t; };
const ehUUID = s => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s || '');

export function resumoDaAcao(nome, e = {}) {
  const arq = e.file_path || e.path || e.notebook_path;
  const alvo = arq ? basename(String(arq)) : '';
  switch (nome) {
    case 'Bash': return { titulo: e.description || 'Rodar um comando', detalhe: curto(e.command) };
    case 'Read': return { titulo: `Ler ${alvo}`, detalhe: curto(arq) };
    case 'Write': return { titulo: `Criar ${alvo}`, detalhe: curto(`${arq}\n\n${e.content ?? ''}`) };
    case 'Edit': return { titulo: `Editar ${alvo}`, detalhe: curto(`${arq}\n\nSai:\n${e.old_string ?? ''}\n\nEntra:\n${e.new_string ?? ''}`) };
    case 'Grep': case 'Glob': return { titulo: `Procurar ${curto(e.pattern, 60)}`, detalhe: curto(e.path || '') };
    case 'WebSearch': return { titulo: `Pesquisar na web: ${curto(e.query, 80)}`, detalhe: '' };
    case 'WebFetch': return { titulo: 'Abrir uma página', detalhe: curto(e.url) };
    case 'Skill': return { titulo: `Usar a skill ${curto(e.skill, 60)}`, detalhe: '' };
    case 'Agent': case 'Task': return { titulo: `Chamar um ajudante: ${curto(e.description, 80)}`, detalhe: curto(e.prompt) };
  }
  return { titulo: nome.replace(/^mcp__/, '').replaceAll('__', ': ').replaceAll('_', ' '), detalhe: curto(JSON.stringify(e, null, 2)) };
}

const textoDe = c => typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b.type === 'text').map(b => b.text).join('\n') : '';
const limpo = t => t.replace(/<system-reminder>[\s\S]*?(<\/system-reminder>|$)/g, '').trim();

// Transforma mensagens do Claude Code na lista simples que a tela desenha.
export function paraTela(msgs) {
  const itens = [], acoes = new Map();
  for (const m of msgs) {
    if (m.parent_tool_use_id || m.isMeta) continue;
    const c = m.message?.content;
    if (m.type === 'user') {
      if (Array.isArray(c)) for (const b of c) if (b.type === 'tool_result') {
        const a = acoes.get(b.tool_use_id);
        if (a) { a.estado = b.is_error ? 'erro' : 'ok'; a.saida = curto(textoDe(b.content), 3000); }
      }
      const t = limpo(textoDe(c));
      if (t && !/^<(command-|local-command|task-notification|bash-)/.test(t)) itens.push({ tipo: 'eu', texto: t });
    } else if (m.type === 'assistant' && Array.isArray(c)) {
      for (const b of c) {
        if (b.type === 'text' && b.text.trim()) itens.push({ tipo: 'claude', texto: b.text });
        if (b.type === 'tool_use') {
          const a = { tipo: 'acao', id: b.id, ...resumoDaAcao(b.name, b.input), estado: 'rodando' };
          acoes.set(b.id, a); itens.push(a);
        }
      }
    }
  }
  return itens;
}

class Fila {
  #itens = []; #acorda = null; #fim = false;
  por(x) { this.#itens.push(x); this.#acorda?.(); }
  fechar() { this.#fim = true; this.#acorda?.(); }
  get fechada() { return this.#fim; }
  get vazia() { return !this.#itens.length; }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      if (this.#itens.length) { yield this.#itens.shift(); continue; }
      if (this.#fim) return;
      await new Promise(r => (this.#acorda = r)); this.#acorda = null;
    }
  }
}

// Vai junto da mensagem falada; `limpo` tira da tela.
const POR_VOZ = '\n\n<system-reminder>A pessoa falou esta mensagem e a resposta final será lida em voz alta. A transcrição pode ter erros: se algo importante ficou ambíguo, pergunte. Responda como numa conversa, em até três frases curtas, sem listas, tabelas, código, links nem emojis. Se houver mais detalhes importantes, diga o principal e ofereça contar o resto.</system-reminder>';

// Onde ficam as conversas antigas. A demonstração troca isto por uma versão em memória.
const NO_DISCO = { listar: listSessions, mensagens: getSessionMessages, info: getSessionInfo, renomear: renameSession };

export class Conversas {
  constructor({ raiz, avisar, limiteUSD = 1, iniciarQuery = query, sessoes = NO_DISCO }) {
    Object.assign(this, { raiz: realpathSync(raiz), avisar, limiteUSD, iniciarQuery, sessoes });
    this.rodando = new Map(); this.nome = 'Pingo';
  }
  projetos() {
    const pastas = readdirSync(this.raiz, { withFileTypes: true })
      .filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name).sort((a, b) => a.localeCompare(b, 'pt'));
    return ['', ...pastas];
  }
  #pasta(projeto) {
    if (!this.projetos().includes(projeto)) throw Object.assign(new Error('Esse projeto não existe na pasta de projetos.'), { status: 400 });
    return join(this.raiz, projeto);
  }
  #projetoDe(cwd) {
    if (!cwd || cwd === this.raiz) return '';
    return cwd.startsWith(this.raiz + '/') ? cwd.slice(this.raiz.length + 1).split('/')[0] : null;
  }
  async listar() {
    const vistas = new Map();
    for (const s of await this.sessoes.listar({ limit: 150 })) {
      const projeto = this.#projetoDe(s.cwd);
      if (projeto === null) continue;
      vistas.set(s.sessionId, { id: s.sessionId, titulo: curto(limpo(s.customTitle || s.summary || s.firstPrompt || 'Conversa'), 120), projeto, quando: s.lastModified });
    }
    for (const [id, r] of this.rodando) {
      const v = vistas.get(id) || { id, titulo: curto(r.primeira, 120), projeto: r.projeto, quando: Date.now() };
      vistas.set(id, { ...v, estado: r.pedidos.size ? 'esperando' : 'rodando' });
    }
    return [...vistas.values()].sort((a, b) => b.quando - a.quando);
  }
  async abrir(id) {
    if (!ehUUID(id)) return null;
    const r = this.rodando.get(id);
    const info = await this.sessoes.info(id).catch(() => undefined);
    if (!r && (!info || this.#projetoDe(info.cwd) === null)) return null;
    // com a conversa em andamento, o que está na memória é mais novo que o disco
    const itens = r ? [...r.antes, ...paraTela(r.msgs)] : paraTela(await this.sessoes.mensagens(id));
    if (!r) for (const i of itens) if (i.estado === 'rodando') i.estado = 'parou';
    return {
      id, itens, projeto: r ? r.projeto : this.#projetoDe(info.cwd),
      titulo: curto(limpo(info?.customTitle || info?.summary || r?.primeira || 'Conversa'), 120),
      rodando: !!r, parcial: r?.parcial || '', pedidos: r ? [...r.pedidos.values()].map(p => p.publico) : [],
    };
  }
  async enviar({ id, projeto = '', texto, voz }) {
    texto = String(texto || '').trim();
    if (!texto) throw Object.assign(new Error('Escreva uma mensagem.'), { status: 400 });
    if (texto.length > 100000) throw Object.assign(new Error('Mensagem longa demais.'), { status: 413 });
    const msg = { type: 'user', message: { role: 'user', content: voz === true ? texto + POR_VOZ : texto }, parent_tool_use_id: null };
    const viva = id && this.rodando.get(id);
    if (viva?.fila.fechada) { await viva.fim; return this.enviar({ id, projeto, texto, voz }); }
    if (viva) {
      viva.msgs.push(msg); viva.fila.por(msg);
      this.avisar({ t: 'itens', id });
      return id;
    }
    if (this.rodando.size >= MAX_RODANDO) throw Object.assign(new Error(`Já há ${MAX_RODANDO} conversas trabalhando. Espere uma terminar ou pare alguma.`), { status: 429 });
    let cwd, antes = [];
    const nova = !id;
    if (nova) { id = randomUUID(); cwd = this.#pasta(projeto); }
    else {
      const info = ehUUID(id) ? await this.sessoes.info(id) : null;
      projeto = info ? this.#projetoDe(info.cwd) : null;
      if (projeto === null) throw Object.assign(new Error('Conversa não encontrada.'), { status: 404 });
      cwd = info.cwd; antes = paraTela(await this.sessoes.mensagens(id));
      for (const i of antes) if (i.estado === 'rodando') i.estado = 'parou';
      if (this.rodando.has(id)) return this.enviar({ id, texto, voz });
    }
    const r = { projeto, primeira: texto, antes, msgs: [msg], parcial: '', fila: new Fila(), pedidos: new Map(), abort: new AbortController() };
    this.rodando.set(id, r);
    r.fila.por(msg);
    r.fim = this.#rodar(id, r, { cwd, nova });
    this.avisar({ t: 'lista' }); this.avisar({ t: 'itens', id });
    return id;
  }
  async #rodar(id, r, { cwd, nova }) {
    try {
      r.q = this.iniciarQuery({
        prompt: r.fila,
        options: {
          cwd, abortController: r.abort, includePartialMessages: true,
          permissionMode: 'default', // tudo o que altera algo passa por canUseTool
          maxBudgetUsd: this.limiteUSD, // para sozinho ao atingir o limite
          // Vazio de propósito: um .claude/settings.json dentro de um projeto baixado da internet
          // poderia liberar comandos sem perguntar. Com isso, o CLAUDE.md dos projetos também não é lido.
          settingSources: [],
          systemPrompt: { type: 'preset', preset: 'claude_code', append: 'Você está falando com a pessoa dona deste computador pelo painel Guarita, muitas vezes no celular. ' + `No painel você aparece como um robozinho e atende por ${this.nome}.` + ' Responda em português do Brasil, de forma breve. Escreva também em português a descrição de cada comando (campo description), porque é o que a pessoa lê antes de autorizar.' },
          canUseTool: (nome, entrada, o) => this.#pedir(id, r, nome, entrada, o),
          ...(nova ? { sessionId: id } : { resume: id }),
        },
      });
      for await (const m of r.q) {
        if (m.type === 'stream_event') {
          if (m.parent_tool_use_id) continue;
          const d = m.event?.delta;
          if (m.event?.type === 'content_block_start') r.parcial = '';
          if (d?.type === 'text_delta') { r.parcial += d.text; this.avisar({ t: 'parcial', id, texto: d.text }); }
        } else if (m.type === 'assistant' || m.type === 'user') {
          r.msgs.push(m); r.parcial = ''; this.avisar({ t: 'itens', id });
        } else if (m.type === 'result') {
          if (m.subtype === 'error_max_budget_usd') this.#erro(id, r, `Parei ao chegar no limite de US$ ${this.limiteUSD}. Mande outra mensagem para continuar ou mude LIMITE_USD no arquivo .env.`);
          else if (m.is_error) this.#erro(id, r, m.result || (m.errors || []).join('\n') || 'O Claude parou antes de terminar.');
          else this.avisar({ t: 'resposta', id, texto: m.result || '', titulo: curto(r.primeira, 80) });
          // mensagens enviadas no meio podem ser respondidas juntas: só fecha com a fila vazia
          if (r.fila.vazia) r.fila.fechar();
        }
      }
    } catch (e) {
      if (!r.abort.signal.aborted) { console.error('conversa', id, e.message); this.#erro(id, r, e.message); }
    } finally {
      for (const p of r.pedidos.values()) p.resolver({ behavior: 'deny', message: 'A conversa foi encerrada.' });
      this.rodando.delete(id);
      this.avisar({ t: 'fim', id }); this.avisar({ t: 'lista' });
    }
  }
  #erro(id, r, texto) { this.avisar({ t: 'erro', id, texto: curto(texto, 600), titulo: curto(r.primeira, 80) }); }
  #pedir(id, r, nome, entrada, o) {
    return new Promise(ok => {
      const pid = randomUUID();
      const pergunta = nome === 'AskUserQuestion';
      const sugestoes = (o.suggestions || []).filter(s => s.type === 'addRules' && s.behavior === 'allow').map(s => ({ ...s, destination: 'session' }));
      const publico = { id: pid, ...(pergunta ? { perguntas: entrada.questions } : { ...resumoDaAcao(nome, entrada), motivo: curto(o.decisionReason, 300), podeLembrar: sugestoes.length > 0 }) };
      const resolver = res => { if (r.pedidos.delete(pid)) { ok(res); this.avisar({ t: 'respondido', id, pid, como: res.message === 'Cancelado.' || res.interrupt ? 'encerrado' : res.behavior !== 'allow' ? 'negado' : pergunta ? 'respondido' : 'permitido' }); this.avisar({ t: 'itens', id }); this.avisar({ t: 'lista' }); } };
      o.signal?.addEventListener('abort', () => resolver({ behavior: 'deny', message: 'Cancelado.' }), { once: true });
      r.pedidos.set(pid, { publico, entrada, sugestoes, resolver });
      this.avisar({ t: 'pedido', id, pedido: publico, titulo: curto(r.primeira, 80) });
      this.avisar({ t: 'itens', id }); this.avisar({ t: 'lista' });
    });
  }
  responder(id, pid, { permitir, lembrar, respostas }) {
    const p = this.rodando.get(id)?.pedidos.get(pid);
    if (!p) throw Object.assign(new Error('Esse pedido já foi respondido.'), { status: 409 });
    if (permitir !== true) return p.resolver({ behavior: 'deny', message: 'A pessoa não autorizou esta ação pelo painel.' });
    const updatedInput = p.publico.perguntas ? { ...p.entrada, answers: respostas || {} } : p.entrada;
    p.resolver({ behavior: 'allow', updatedInput, ...(lembrar === true && p.sugestoes.length ? { updatedPermissions: p.sugestoes } : {}) });
  }
  async parar(id) {
    const r = this.rodando.get(id); if (!r) return;
    for (const p of r.pedidos.values()) p.resolver({ behavior: 'deny', message: 'Parado pela pessoa.', interrupt: true });
    r.fila.fechar();
    const prazo = setTimeout(() => r.abort.abort(), 4000);
    try { await r.q?.interrupt(); } catch { r.abort.abort(); } finally { prazo.unref(); }
  }
  async renomear(id, titulo) {
    if (!(await this.abrir(id))) throw Object.assign(new Error('Conversa não encontrada.'), { status: 404 });
    await this.sessoes.renomear(id, curto(String(titulo).trim(), 100)); this.avisar({ t: 'lista' });
  }
}
