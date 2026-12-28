// O robô: escuta o nome, transcreve o pedido, espera o agente e lê a resposta.
import { depoisDoNome, desistiu, frases } from '/fala.mjs';
const $ = id => document.getElementById(id);
const SR = window.SpeechRecognition || window.webkitSpeechRecognition, sintese = window.speechSynthesis;
const guardar = (k, v) => { try { localStorage.setItem('robo-' + k, v); } catch {} };
const guardado = k => { try { return localStorage.getItem('robo-' + k); } catch { return null; } };
const PAUSA = 1700, ESPERA = 7000; // silêncio que encerra o pedido; tempo para começar a falar

// enviar(texto) manda o pedido e devolve o id da conversa; conferir() relê a conversa aberta.
const MOTIVOS = {
  'not-allowed': 'O microfone está bloqueado. Libere o microfone para este site e toque em mim.',
  'service-not-allowed': 'O aparelho não deixou transcrever. Ligue a Siri ou o Ditado nos ajustes, ou abra pelo Safari ou Chrome, e toque em mim.',
  'audio-capture': 'Não achei um microfone neste aparelho.',
  'network': 'Este navegador não conseguiu transcrever a fala. Tente pelo Chrome ou Safari.',
  'language-not-supported': 'Este navegador não transcreve português. Tente pelo Chrome ou Safari.',
};
export function criarRobo({ enviar, conferir, textoFalado }) {
  let nome = 'Pingo', estado = 'dormindo', chamar = guardado('chamar') !== '0', ligado = false, bloqueado = false;
  let rec = null, falhas = 0, religar = 0, anterior = '', atual = '', comando = '', chamado = false, relogio = 0;
  let conversa = null, vez = 0, pendente = '', trava = null;
  const avisados = new Set();

  const dizeres = {
    dormindo: () => SR ? 'Toque em mim para conversar por voz.' : 'Este navegador não entende voz. Pode escrever aqui embaixo.',
    atento: () => `Diga “${nome}” e o que você precisa.`, ouvindo: () => comando || 'Pode falar.',
    pensando: () => 'Deixa comigo, estou vendo.', falando: () => 'Toque em mim para interromper.', pedindo: () => 'Preciso do seu ok, logo acima.',
  };
  function mudar(novo, texto) {
    estado = novo; $('robo').dataset.estado = novo;
    $('robo-diz').textContent = texto || dizeres[novo]();
    $('robo-tocar').setAttribute('aria-label', novo === 'falando' ? `Interromper ${nome}` : novo === 'ouvindo' ? 'Terminar de falar' : `Falar com ${nome}`);
    const ativo = !['dormindo', 'atento'].includes(novo);
    if (ativo && !trava) { trava = 'pedindo'; navigator.wakeLock?.request('screen').then(t => { if (trava) trava = t; else t.release(); }, () => { trava = null; }); }
    if (!ativo && trava) { trava.release?.(); trava = null; }
  }

  // iPhone: depois do microfone, o som pode sair baixinho ou respeitar o modo silencioso; "playback" pede o alto-falante
  function saida(tipo) { try { if (navigator.audioSession && navigator.audioSession.type !== tipo) { navigator.audioSession.type = tipo; } } catch {} }

  // --- microfone
  const querMic = () => estado === 'atento' || estado === 'ouvindo';
  function desligarMic() { clearTimeout(religar); clearTimeout(relogio); const r = rec; rec = null; anterior = atual = ''; try { r?.abort(); } catch {} }
  function ligarMic() {
    clearTimeout(religar);
    if (!SR || rec || document.hidden || !querMic()) return;
    saida('auto');
    const eu = rec = new SR(), inicio = Date.now();
    eu.lang = 'pt-BR'; eu.interimResults = true; eu.continuous = !/Android/.test(navigator.userAgent); // no Android o modo contínuo repete palavras
    eu.onstart = () => { if (rec === eu && estado === 'ouvindo' && !comando) { clearTimeout(relogio); relogio = setTimeout(descansar, ESPERA); } };
   
    eu.onresult = e => { if (rec !== eu) return; atual = [...e.results].map(r => r[0].transcript).join(' '); ouviu(); };
    eu.onerror = e => { if (rec === eu && MOTIVOS[e.error]) bloqueado = e.error; };
    eu.onend = () => {
      if (rec !== eu) return;
      rec = null; anterior = estado === 'ouvindo' ? `${anterior} ${atual}`.trim() : ''; atual = '';
      if (bloqueado) { ligado = false; clearTimeout(relogio); return mudar('dormindo', MOTIVOS[bloqueado]); }
      falhas = Date.now() - inicio < 800 ? falhas + 1 : 0;
      if (falhas > 5) { falhas = 0; ligado = false; clearTimeout(relogio); return mudar('dormindo', 'O microfone parou de responder. Toque em mim para tentar de novo.'); }
      if (querMic()) religar = setTimeout(ligarMic, 250);
    };
    try { eu.start(); } catch { rec = null; ligado = false; mudar('dormindo', 'O microfone não abriu. Toque em mim para tentar de novo.'); }
  }
  function ouviu() {
    const tudo = `${anterior} ${atual}`.trim();
    if (estado === 'atento') {
      if (depoisDoNome(tudo, nome) === null) return; // o que não é com ele é descartado aqui
      chamado = true; comando = ''; mudar('ouvindo');
    }
    if (estado !== 'ouvindo') return;
    comando = chamado ? depoisDoNome(tudo, nome) ?? comando : tudo;
    mudar('ouvindo'); clearTimeout(relogio);
    relogio = setTimeout(comando ? concluir : descansar, comando ? PAUSA : ESPERA);
  }
  function ouvir() {
    desligarMic(); chamado = false; comando = ''; mudar('ouvindo'); ligarMic();
    if (estado === 'ouvindo') relogio = setTimeout(() => { ligado = false; descansar(); $('robo-diz').textContent = 'O microfone não respondeu. Confira a permissão e toque em mim.'; }, 25000); // folga para o pedido de permissão
  }
  function descansar() {
    desligarMic(); chamado = false; comando = '';
    if (conversa) return mudar('pensando');
    if (chamar && ligado && SR) { mudar('atento'); ligarMic(); } else mudar('dormindo');
  }
  async function concluir() {
    const texto = comando; desligarMic();
    if (desistiu(texto)) return descansar();
    comando = ''; mudar('pensando');
    try { conversa = await enviar(texto); conferir(); } catch { conversa = null; descansar(); }
  }

  // --- fala
  const vozes = () => (sintese?.getVoices() || []).filter(v => /^pt/i.test(v.lang)).sort((a, b) => nota(b) - nota(a));
  const nota = v => (/^pt[-_]BR/i.test(v.lang) ? 4 : 0) + (/premium|enhanced|aprimorad|natural/i.test(v.name) ? 2 : 0) + (/google|luciana|siri/i.test(v.name) ? 1 : 0);
  const vozAtual = () => vozes().find(v => v.voiceURI === guardado('voz')) || vozes()[0];
  function destravar() { // o iPhone só deixa falar se a primeira fala nascer dentro de um clique (pointerdown não vale)
    if (!sintese || sintese.speaking) return;
    const u = new SpeechSynthesisUtterance(' '); u.volume = 0; sintese.speak(u);
  }
  function calar() { vez++; if (sintese?.speaking || sintese?.pending) sintese.cancel(); } // cancelar à toa emudece o iPhone
  async function falar(texto) { // true se foi até o fim, false se interromperam ou se o aparelho não deixou
    calar(); pendente = ''; const minha = vez, voz = vozAtual(); desligarMic();
    if (!sintese) return true;
    mudar('falando'); saida('playback'); await new Promise(r => setTimeout(r, 300)); // dá tempo de o microfone soltar o áudio
    let saiu = false;
    for (const f of frases(texto)) {
      if (minha !== vez) return false;
      await new Promise(ok => {
        const mudo = saiu ? 0 : setTimeout(() => { if (!saiu) ok(); }, 3000);
        const u = new SpeechSynthesisUtterance(f); u.lang = 'pt-BR'; if (voz) u.voice = voz; u.rate = 1.05;
        const prazo = setTimeout(ok, 5000 + f.length * 130); // alguns navegadores esquecem de avisar o fim
        u.onstart = () => { saiu = true; clearTimeout(mudo); };
        u.onend = u.onerror = () => { clearTimeout(prazo); clearTimeout(mudo); ok(); };
        u.onboundary = () => { const b = $('robo-boca'); b.classList.toggle('a'); };
        sintese.resume?.(); sintese.speak(u);
      });
      if (!saiu && minha === vez) { // bloqueado: guarda a resposta para o próximo toque
        calar(); pendente = texto; mudar('dormindo', 'O aparelho segurou a minha voz. Toque em mim para ouvir a resposta.'); return false;
      }
    }
    return minha === vez;
  }

  // --- conversa: chamado a cada releitura
  async function atualizar(d) {
    $('robo').classList.toggle('trabalhando', !!d?.rodando);
    if (!conversa || d?.id !== conversa) return;
    if (d.pedidos.length) {
      const p = d.pedidos[0]; if (avisados.has(p.id)) return;
      avisados.add(p.id);
      if (estado === 'ouvindo') return;
      const foi = await falar(p.perguntas ? `Tenho uma pergunta. ${p.perguntas[0].question}` : `Preciso do seu ok para: ${p.titulo}.`);
      if (foi && conversa && estado === 'falando') { mudar('pedindo'); conferir(); }
      return;
    }
    if (d.rodando) { if (estado === 'pedindo') mudar('pensando'); return; }
    conversa = null;
    if (estado === 'ouvindo') return; // ele já está falando outra coisa; a resposta fica na tela
    const desde = d.itens.map(i => i.tipo).lastIndexOf('eu'), r = d.itens.slice(desde + 1).filter(i => i.tipo === 'claude').pop();
    if (await falar(r ? textoFalado(r.texto) || 'Pronto. Está na tela.' : 'Não consegui terminar. Dá uma olhada na tela.')) ouvir(); // dá para emendar sem repetir o nome
  }

  function tocar() {
    bloqueado = false; falhas = 0;
    if (!SR) return $('texto').focus();
    if (estado === 'ouvindo') return comando ? concluir() : descansar();
    calar(); destravar(); ligado = true; guardar('usou', '1');
    if (pendente) return falar(pendente).then(foi => { if (foi) conversa ? conferir() : ouvir(); });
    ouvir();
  }
  $('robo-tocar').onclick = tocar;
  $('robo-chamar').onchange = e => {
    chamar = e.target.checked; guardar('chamar', chamar ? '1' : '0'); bloqueado = false;
    if (chamar) { destravar(); ligado = true; guardar('usou', '1'); }
    if (['dormindo', 'atento'].includes(estado)) descansar();
  };
  addEventListener('click', destravar, { once: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) return ligarMic(); if (querMic()) { descansar(); desligarMic(); } });

  // --- ajustes
  const aj = $('robo-ajustes');
  function listarVozes() { const a = vozAtual(); $('robo-voz').replaceChildren(...vozes().map(v => new Option(v.name.replace(/\s*\(.*Portugu.*\)/i, ''), v.voiceURI, false, v === a))); $('robo-voz').disabled = !vozes().length; }
  sintese?.addEventListener?.('voiceschanged', listarVozes);
  $('robo-ajustar').onclick = () => { $('robo-nome').value = nome; $('robo-erro').textContent = ''; listarVozes(); aj.showModal(); };
  $('robo-fechar').onclick = () => aj.close();
  $('robo-provar').onclick = async () => { const antes = guardado('voz'); guardar('voz', $('robo-voz').value); const p = falar(`Oi, eu sou o ${$('robo-nome').value || nome}. É assim que eu falo.`); if (antes) guardar('voz', antes); else try { localStorage.removeItem('robo-voz'); } catch {} if (await p) descansar(); };
  aj.addEventListener('close', () => { if (estado === 'falando') { calar(); descansar(); } });

  function batizar(n) { nome = n; $('robo-chama').textContent = n; $('robo-rotulo').textContent = `Atender quando eu disser “${n}”`; if (!['ouvindo', 'falando'].includes(estado)) mudar(estado); }
  $('robo-chamar').checked = chamar; $('robo-chamar').disabled = !SR;
  return {
    atualizar, batizar, get voz() { return $('robo-voz').value; }, guardarVoz() { if ($('robo-voz').value) guardar('voz', $('robo-voz').value); },
    async acordar() { // ao abrir o app, já fica atento se o microfone foi liberado antes
      ligado = !!guardado('usou'); descansar();
    },
    mudouDeConversa(id) { if (conversa && conversa !== id) { conversa = null; calar(); descansar(); } else if (estado === 'falando') { calar(); descansar(); } },
    desligar() { conversa = null; ligado = false; calar(); desligarMic(); mudar('dormindo'); },
  };
}
