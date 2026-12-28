import { marked } from '/v/marked.js';
import DOMPurify from '/v/purify.js';
import { criarRobo } from '/voz.js';
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); e.append(...filhos.filter(f => f != null)); return e; };
const nomeProjeto = p => p || 'Geral';
let inicio = { projetos: [''], conversas: [], status: null }, filtro = null, aberta = null, dados = null, projetoNovo = '', eventos = null, enviando = false;
marked.setOptions({ gfm: true, breaks: true });
DOMPurify.addHook('afterSanitizeAttributes', n => { if (n.tagName === 'A') { n.target = '_blank'; n.rel = 'noopener noreferrer'; } });
const formatar = t => DOMPurify.sanitize(marked.parse(t), { FORBID_TAGS: ['img', 'style', 'form', 'input', 'button', 'svg', 'math', 'video', 'audio'], FORBID_ATTR: ['style', 'class', 'id'] });

async function api(caminho, corpo) {
  let r;
  try { r = await fetch('/api/' + caminho, corpo === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }); }
  catch { throw new Error('Sem conexão com o servidor. Confira a internet e tente de novo.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && caminho !== 'entrar') mostrarEntrar(); throw new Error(j.erro || 'O servidor não respondeu direito.'); }
  return j;
}
function avisar(t) { $('aviso').textContent = t || ''; $('aviso').hidden = !t; }
function mostrarEntrar() { robo.desligar(); eventos?.close(); eventos = null; document.body.dataset.tela = 'entrar'; $('senha').focus(); }

// --- lateral
const quando = ms => {
  const d = new Date(ms), h = new Date();
  if (d.toDateString() === h.toDateString()) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '').replace(' de ', ' ');
};
const duracao = s => s >= 172800 ? `${Math.floor(s / 86400)} dias` : s >= 7200 ? `${Math.floor(s / 3600)} horas` : `${Math.floor(s / 60)} min`;
const pct = n => `${Math.round(n * 100)}%`;
function desenharStatus() {
  const s = inicio.status; if (!s) return;
  $('situacao').textContent = s.demo ? 'Demonstração' : 'No ar';
  const max = Math.max(1, ...s.horas.map(h => h.msg));
  const vistas = s.horas.findIndex(h => h.min !== null);
  $('faixa').replaceChildren(...s.horas.map((h, i) => {
    const b = el('i'); const agora = i === 23;
    b.className = agora ? 'agora' : h.min === null ? (i < vistas ? 'sem' : 'caiu') : h.min < 50 && i !== vistas ? 'caiu' : '';
    b.style.height = `${14 + 86 * (h.msg / max)}%`;
    b.title = `${new Date(h.t).getHours()}h: ${h.min === null ? 'sem registro' : `${h.msg} ${h.msg === 1 ? 'mensagem' : 'mensagens'}`}`;
    return b;
  }));
  const total = s.horas.reduce((n, h) => n + h.msg, 0);
  $('faixa').setAttribute('aria-label', `Últimas 24 horas: ${total} mensagens enviadas pelo painel`);
  $('ligado').textContent = `ligado há ${duracao(s.ligadoHa)}`;
  const dl = el('dl');
  const linha = (n, v, mal) => dl.append(el('dt', { textContent: n }), el('dd', { textContent: v, className: mal ? 'mal' : '' }));
  linha('Processador', pct(s.carga), s.carga > .9); if (s.memoria !== null) linha('Memória em uso', pct(s.memoria), s.memoria > .9); linha('Disco em uso', pct(s.disco), s.disco > .9);
  $('maquina').replaceChildren(dl);
}
function chips(alvo, opcoes, atual, escolher) {
  alvo.replaceChildren(...opcoes.map(([v, n]) => { const b = el('button', { type: 'button', textContent: n, onclick: () => escolher(v) }); b.setAttribute('aria-pressed', v === atual); return b; }));
}
function desenharLista() {
  chips($('filtros'), [[null, 'Todas'], ...inicio.projetos.map(p => [p, nomeProjeto(p)])], filtro, v => { filtro = v; desenharLista(); });
  const vistas = inicio.conversas.filter(c => filtro === null || c.projeto === filtro);
  $('lista').replaceChildren(...(vistas.length ? vistas.map(c => {
    const b = el('button', { onclick: () => { location.hash = '#/c/' + c.id; } }, el('b', { textContent: c.titulo }), el('time', { textContent: quando(c.quando) }), el('span', { textContent: nomeProjeto(c.projeto) }));
    if (c.estado) b.append(el('em', { className: c.estado, textContent: c.estado === 'esperando' ? 'Precisa de você' : 'Trabalhando' }));
    b.setAttribute('aria-current', c.id === aberta);
    return el('li', {}, b);
  }) : [el('li', { className: 'vazio', textContent: filtro === null ? 'Nenhuma conversa ainda. Comece uma nova.' : `Nenhuma conversa em ${nomeProjeto(filtro)}.` })]));
  const n = inicio.conversas.filter(c => c.estado === 'esperando').length;
  document.title = n ? `(${n}) Guarita` : 'Guarita';
}

// --- conversa
const noFim = () => { const f = $('fio'); return f.scrollHeight - f.scrollTop - f.clientHeight < 90; };
const descer = () => { $('fio').scrollTop = $('fio').scrollHeight; };
function noItem(i) {
  if (i.tipo === 'eu') return el('div', { className: 'eu', textContent: i.texto });
  if (i.tipo === 'claude') return el('div', { className: 'claude', innerHTML: formatar(i.texto) });
  const fim = { rodando: ' (em andamento)', erro: ' (não deu certo)', parou: ' (interrompido)', ok: '' }[i.estado];
  const d = el('details', { className: 'acao ' + i.estado }, el('summary', { textContent: i.titulo + fim }));
  d.dataset.id = i.id;
  if (i.detalhe) d.append(el('pre', { textContent: i.detalhe }));
  if (i.saida) d.append(el('pre', { textContent: i.saida }));
  return d;
}
function comeco() {
  const ideias = ['O que tem nesta pasta?', 'Cria um arquivo com uma lista de tarefas', 'Quanto espaço livre tem no disco?'];
  return el('div', { className: 'comeco' }, el('h2', { textContent: 'O que vamos fazer?' }), el('p', { textContent: 'O agente trabalha na máquina onde a Guarita está instalada. Antes de mudar algo, ele pede o seu ok.' }),
    el('div', { className: 'sugestoes' }, ...ideias.map(t => el('button', { type: 'button', textContent: t, onclick: () => { $('texto').value = t; ajustar(); $('texto').focus(); } }))));
}
function desenharAoVivo() {
  const v = $('ao-vivo');
  if (!dados?.rodando) return v.replaceChildren();
  if (dados.parcial) v.replaceChildren(el('div', { className: 'claude', innerHTML: formatar(dados.parcial) }));
  else v.replaceChildren(el('p', { className: 'pensando', textContent: dados.pedidos.length ? 'Esperando o seu ok' : 'Trabalhando' }));
}
function desenharPedidos() {
  const alvo = $('pedidos'), ids = (dados?.pedidos || []).map(p => p.id);
  for (const n of [...alvo.children]) if (!ids.includes(n.dataset.id)) n.remove();
  for (const p of dados?.pedidos || []) if (![...alvo.children].some(n => n.dataset.id === p.id)) alvo.append(noPedido(p, dados.id));
}
function noPedido(p, conversa) {
  const cx = el('section', { className: 'pedido' }); cx.dataset.id = p.id;
  const responder = async extra => {
    cx.querySelectorAll('button').forEach(b => b.disabled = true); avisar();
    try { await api(`conversas/${conversa}/pedido`, { pedido: p.id, ...extra }); cx.remove(); }
    catch (e) { avisar(e.message); cx.querySelectorAll('button').forEach(b => b.disabled = false); recarregar(); }
  };
  const botoes = el('div', { className: 'pedido-botoes' });
  if (p.perguntas) {
    p.perguntas.forEach((q, qi) => {
      const f = el('fieldset', {}, el('legend', { textContent: q.question }));
      for (const o of [...q.options, { label: 'Outra resposta', outra: true }]) {
        const inp = el('input', { type: q.multiSelect ? 'checkbox' : 'radio', name: `${p.id}-${qi}`, value: o.outra ? '' : o.label });
        if (o.outra) inp.dataset.outra = '1';
        f.append(el('label', {}, inp, el('span', {}, o.label, o.description ? el('small', { textContent: o.description }) : null)));
      }
      cx.append(f);
    });
    botoes.append(el('button', { className: 'sim', textContent: 'Responder', onclick: () => {
      const respostas = {};
      for (const [qi, q] of p.perguntas.entries()) {
        const m = [...cx.querySelectorAll(`input[name="${p.id}-${qi}"]:checked`)].map(i => i.dataset.outra ? (prompt(q.question) || '').trim() : i.value).filter(Boolean);
        if (!m.length) return avisar('Escolha uma opção em cada pergunta.');
        respostas[q.question] = m.join(', ');
      }
      responder({ permitir: true, respostas });
    } }), el('button', { textContent: 'Pular', onclick: () => responder({ permitir: false }) }));
  } else {
    cx.append(el('p', { textContent: 'O agente quer:' }), el('h3', { textContent: p.titulo }));
    if (p.motivo) cx.append(el('p', { textContent: p.motivo }));
    if (p.detalhe) cx.append(el('pre', { textContent: p.detalhe }));
    botoes.append(el('button', { className: 'sim', textContent: 'Permitir', onclick: () => responder({ permitir: true }) }));
    if (p.podeLembrar) botoes.append(el('button', { textContent: 'Permitir sempre nesta conversa', onclick: () => responder({ permitir: true, lembrar: true }) }));
    botoes.append(el('button', { textContent: 'Não permitir', onclick: () => responder({ permitir: false }) }));
  }
  cx.append(botoes); return cx;
}
function desenharConversa(ficarNoFim) {
  const nova = !aberta;
  $('titulo').textContent = nova ? 'Nova conversa' : dados?.titulo || 'Abrindo';
  $('onde').textContent = nova ? '' : dados ? nomeProjeto(dados.projeto) : '';
  $('renomear').hidden = nova; $('escolha').hidden = !nova;
  $('parar').hidden = !dados?.rodando; $('enviar').disabled = enviando;
  if (nova) {
    chips($('escolha-projetos'), inicio.projetos.map(p => [p, nomeProjeto(p)]), projetoNovo, v => { projetoNovo = v; desenharConversa(); });
    if (!$('itens').querySelector('.comeco')) $('itens').replaceChildren(comeco());
  } else if (dados) {
    const abertos = new Set([...$('itens').querySelectorAll('details[open]')].map(d => d.dataset.id));
    $('itens').replaceChildren(...dados.itens.map(i => { const n = noItem(i); if (i.id && abertos.has(i.id)) n.open = true; return n; }));
  } else $('itens').replaceChildren();
  desenharAoVivo(); desenharPedidos();
  if (ficarNoFim) descer();
}
let buscando = false, denovo = false;
async function recarregar(forcarFim) {
  if (!aberta) return;
  if (buscando) { denovo = true; return; }
  buscando = true; const id = aberta;
  try { const d = await api('conversas/' + id); if (id === aberta) { const fim = forcarFim || noFim(); dados = d; desenharConversa(fim); robo.atualizar(d); } }
  catch (e) { if (id === aberta) avisar(e.message); }
  finally { buscando = false; if (denovo) { denovo = false; recarregar(); } }
}
async function atualizarLista() { try { inicio = await api('inicio'); desenharLista(); desenharStatus(); if (!aberta) desenharConversa(); } catch {} }
let relogio; const listaLogo = () => { clearTimeout(relogio); relogio = setTimeout(atualizarLista, 250); };

function rota() {
  const m = location.hash.match(/^#\/c\/([\w-]+)/);
  aberta = m ? m[1] : null; dados = null; avisar();
  document.body.dataset.vista = m || location.hash === '#/nova' ? 'conversa' : 'lista';
  $('pedidos').replaceChildren(); robo.mudouDeConversa(aberta); acomodar(); desenharConversa(); desenharLista(); recarregar(true);
}
function ligar() {
  eventos?.close(); eventos = new EventSource('/api/eventos');
  let primeira = true;
  eventos.onopen = () => { if (!primeira) { atualizarLista(); recarregar(); } primeira = false; };
  eventos.onmessage = ({ data }) => {
    const e = JSON.parse(data);
    if (e.t === 'lista') return listaLogo();
    if (e.id !== aberta) return;
    if (e.t === 'parcial' && dados) { const fim = noFim(); dados.parcial += e.texto; dados.rodando = true; pintar(fim); }
    if (e.t === 'itens' || e.t === 'fim') recarregar();
    if (e.t === 'erro') avisar(e.texto);
  };
}
// o robô fica na tela que estiver visível: no celular, a lista e a conversa se alternam
const estreita = matchMedia('(max-width:760px)');
function acomodar() {
  const vaga = $(estreita.matches && document.body.dataset.vista === 'lista' ? 'vaga-lista' : 'vaga-conversa');
  if ($('robo').parentNode !== vaga) vaga.append($('robo'));
  $('robo').classList.toggle('grande', !aberta);
}
estreita.addEventListener('change', acomodar);
let quadro = 0;
function pintar(fim) { if (!quadro) quadro = requestAnimationFrame(() => { quadro = 0; desenharAoVivo(); if (fim) descer(); }); }

// --- ações
function ajustar() { const t = $('texto'); t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; }
$('texto').addEventListener('input', ajustar);
$('texto').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); $('compor').requestSubmit(); } });
async function mandar(texto, voz = false) {
  if (enviando) throw new Error('Ainda estou enviando a mensagem anterior.');
  enviando = true; $('enviar').disabled = true; avisar();
  const id = aberta;
  try {
    if (id) await api(`conversas/${id}/mensagem`, { texto, voz });
    if (!voz) { $('texto').value = ''; ajustar(); }
    if (id) { await recarregar(true); return id; }
    if (document.body.dataset.vista === 'lista' && filtro !== null) projetoNovo = filtro;
    const r = await api('conversas', { projeto: projetoNovo, texto, voz });
    history[voz && document.body.dataset.vista === 'lista' ? 'pushState' : 'replaceState'](null, '', '#/c/' + r.id); rota(); return r.id;
  } catch (x) { if (!$('texto').value.trim()) { $('texto').value = texto; ajustar(); } avisar(x.message); throw x; } finally { enviando = false; $('enviar').disabled = false; }
}
$('compor').addEventListener('submit', e => { e.preventDefault(); const t = $('texto').value.trim(); if (t && !enviando) mandar(t).catch(() => {}); });
const robo = criarRobo({ enviar: t => mandar(t, true), conferir: () => recarregar(), textoFalado: t => { const d = el('div', { innerHTML: formatar(t) }); d.querySelectorAll('pre,table').forEach(n => n.remove()); d.querySelectorAll('p,li,h1,h2,h3,h4').forEach(n => { if (!/[.!?:;,]\s*$/.test(n.textContent)) n.append('.'); n.append(' '); }); return d.textContent.trim(); } });
$('form-robo').addEventListener('submit', async e => {
  e.preventDefault(); $('robo-erro').textContent = '';
  try { const r = await api('robo', { nome: $('robo-nome').value }); robo.guardarVoz(); robo.batizar(r.nome); $('robo-ajustes').close(); }
  catch (x) { $('robo-erro').textContent = x.message; }
});
$('parar').onclick = async () => { try { await api(`conversas/${aberta}/parar`, {}); } catch (e) { avisar(e.message); } };
$('nova').onclick = () => { if (filtro !== null) projetoNovo = filtro; location.hash = '#/nova'; if (!aberta) desenharConversa(); $('texto').focus(); };
$('voltar').onclick = () => { location.hash = '#/'; };
$('renomear').onclick = async () => { const t = prompt('Nome da conversa', dados?.titulo || ''); if (t?.trim()) try { await api(`conversas/${aberta}/nome`, { titulo: t }); recarregar(); } catch (e) { avisar(e.message); } };
$('ver-maquina').onclick = e => { const a = $('maquina').hidden; $('maquina').hidden = !a; e.target.setAttribute('aria-expanded', a); e.target.textContent = a ? 'Fechar detalhes' : 'Ver a máquina'; };
$('sair').onclick = async () => { try { await api('sair', {}); } catch {} mostrarEntrar(); };
$('form-entrar').addEventListener('submit', async e => {
  e.preventDefault(); $('erro-entrar').textContent = '';
  try { await api('entrar', { senha: $('senha').value }); $('senha').value = ''; await comecar(); }
  catch (x) { $('erro-entrar').textContent = x.message; }
});
addEventListener('hashchange', rota);
document.addEventListener('visibilitychange', () => { if (!document.hidden && document.body.dataset.tela === 'app') { atualizarLista(); recarregar(); if (eventos?.readyState === 2) ligar(); } });
setInterval(async () => { if (document.body.dataset.tela === 'app' && !document.hidden) try { inicio.status = await api('status'); desenharStatus(); } catch {} }, 60e3);
async function comecar() { inicio = await api('inicio'); document.body.dataset.tela = 'app'; robo.batizar(inicio.robo.nome); desenharStatus(); rota(); ligar(); robo.acordar(); }
comecar().catch(() => mostrarEntrar());
