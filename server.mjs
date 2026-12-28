// Guarita: painel para falar com um agente de IA que roda neste computador.
// Só escuta em 127.0.0.1. Para usar de fora, veja docs/servidor.md. Nunca abra esta porta para a internet.
import { createServer } from 'node:http';
import { readFile, statfs } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import os from 'node:os';
import { Auth, gravar, ler } from './auth.mjs';
import { Conversas } from './claude.mjs';

const RAIZ = import.meta.dirname, DEMO = process.argv.includes('--demo');
const demo = DEMO ? (await import('./demo.mjs')).preparar() : null;
const DADOS = demo?.dados || resolve(process.env.GUARITA_DADOS || join(RAIZ, 'dados'));
const PROJETOS = demo?.projetos || resolve(process.env.PROJETOS || join(os.homedir(), 'guarita-projetos'));
const PORTA = Number(process.env.PORTA || 3100), ORIGEM = (!DEMO && process.env.ORIGEM) || `http://localhost:${PORTA}`;
const LIMITE = Number(process.env.LIMITE_USD || 1);
if (!DEMO && !process.env.ANTHROPIC_API_KEY) { console.error('Falta a ANTHROPIC_API_KEY no arquivo .env. Para testar sem chave: npm run demo'); process.exit(1); }
if (!(LIMITE > 0)) { console.error('LIMITE_USD precisa ser um número maior que zero.'); process.exit(1); }
const SEGURO = ORIGEM.startsWith('https:'), COOKIE = SEGURO ? '__Host-guarita' : 'guarita';
const auth = new Auth(DADOS);
if (demo) auth.definir(demo.senha);
mkdirSync(PROJETOS, { recursive: true });
// Conversas e configurações do agente ficam separadas de qualquer outra instalação do Claude neste computador.
if (!DEMO) process.env.CLAUDE_CONFIG_DIR = join(DADOS, 'claude');
const ouvintes = new Map();
const avisar = ev => { for (const r of ouvintes.keys()) r.write(`data: ${JSON.stringify(ev)}\n\n`); };
const conversas = new Conversas({ raiz: PROJETOS, avisar, limiteUSD: LIMITE, ...demo?.motor });
conversas.nome = ler(join(DADOS, 'robo.json'), {}).nome || conversas.nome;

// --- faixa de 24 horas: minutos acordado e mensagens por hora
const ARQ = join(DADOS, 'horas.json');
let horas = ler(ARQ, {});
const hora = (t = Date.now()) => String(Math.floor(t / 36e5));
function bater(campo) {
  const h = (horas[hora()] ??= { min: 0, msg: 0 }); h[campo]++;
  for (const k of Object.keys(horas)) if (+k < +hora() - 48) delete horas[k];
  gravar(ARQ, horas);
}
bater('min'); setInterval(() => bater('min'), 60e3).unref();

let cacheStatus = null;
async function status() {
  if (cacheStatus && Date.now() - cacheStatus.t < 8000) return cacheStatus.v;
  const v = lerStatus(); cacheStatus = { t: Date.now(), v }; return v;
}
async function lerStatus() {
  const disco = await statfs(PROJETOS);
  let livre = null; // só o Linux informa a memória livre de um jeito confiável
  try { livre = Number((await readFile('/proc/meminfo', 'utf8')).match(/MemAvailable:\s+(\d+)/)[1]) * 1024; } catch {}
  const agora = +hora();
  return {
    demo: DEMO,
    ligadoHa: os.uptime(), carga: Math.min(1, os.loadavg()[0] / os.cpus().length),
    memoria: livre === null ? null : 1 - livre / os.totalmem(), disco: 1 - disco.bavail / disco.blocks,
    horas: Array.from({ length: 24 }, (_, i) => { const k = agora - 23 + i; return { t: k * 36e5, min: horas[k]?.min ?? null, msg: horas[k]?.msg ?? 0 }; }),
  };
}

// --- http
const V = 'node_modules/';
const ARQUIVOS = {
  '/': 'public/index.html', '/app.js': 'public/app.js', '/voz.js': 'public/voz.js', '/fala.mjs': 'public/fala.mjs', '/style.css': 'public/style.css', '/icone.svg': 'public/icone.svg', '/manifest.webmanifest': 'public/manifest.webmanifest',
  '/v/marked.js': V + 'marked/lib/marked.esm.js', '/v/purify.js': V + 'dompurify/dist/purify.es.mjs',
  '/v/bricolage.woff2': V + '@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2',
  '/v/atkinson.woff2': V + '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2',
};
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const SEGURANCA = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', 'Cross-Origin-Opener-Policy': 'same-origin',
  ...(SEGURO ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
};
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const json = (res, codigo, corpo, extra = {}) => { res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }); res.end(JSON.stringify(corpo)); };
const tokenDe = req => (req.headers.cookie || '').split(/; */).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
const cookie = (v, idade) => ({ 'Set-Cookie': `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${idade}${SEGURO ? '; Secure' : ''}` });
const ipDe = req => (req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress; // se houver proxy, vale o último IP da lista; senão, o da conexão
async function corpo(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw erro(415, 'Formato inválido.');
  const partes = []; let n = 0;
  for await (const p of req) { if ((n += p.length) > 600e3) throw erro(413, 'Mensagem longa demais.'); partes.push(p); }
  try { const v = JSON.parse(Buffer.concat(partes)); if (v && typeof v === 'object') return v; } catch {}
  throw erro(400, 'Pedido inválido.');
}

async function tratar(req, res) {
  for (const [k, v] of Object.entries(SEGURANCA)) res.setHeader(k, v);
  const { pathname: p } = new URL(req.url, 'http://x');
  if (req.method === 'GET' && Object.hasOwn(ARQUIVOS, p)) {
    res.writeHead(200, { 'Content-Type': TIPOS[extname(ARQUIVOS[p])], 'Cache-Control': p.startsWith('/v/') ? 'public, max-age=604800' : 'no-cache' });
    return res.end(await readFile(join(RAIZ, ARQUIVOS[p])));
  }
  if (!p.startsWith('/api/')) throw erro(404, 'Página não encontrada.');
  if (req.method !== 'GET' && req.headers.origin !== ORIGEM) throw erro(403, 'Origem não permitida.');
  if (p === '/api/entrar' && req.method === 'POST') {
    const ip = ipDe(req);
    if (!auth.temSenha()) throw erro(503, 'A senha ainda não foi criada. Rode: npm run senha');
    if (auth.bloqueado(ip)) throw erro(429, 'Muitas tentativas. Espere 15 minutos.');
    const s = auth.entrar((await corpo(req)).senha, ip);
    if (!s) throw erro(401, 'Senha incorreta.');
    return json(res, 200, { ok: true }, cookie(s.token, s.maxAge));
  }
  const token = tokenDe(req);
  if (!auth.valida(token)) throw erro(401, 'Entre com a sua senha.');
  if (req.method === 'POST' && p === '/api/sair') {
    auth.sair(token);
    for (const [r, t] of ouvintes) if (t === token) r.end();
    return json(res, 200, { ok: true }, cookie('', 0));
  }
  if (req.method === 'GET') {
    if (p === '/api/inicio') return json(res, 200, { projetos: conversas.projetos(), conversas: await conversas.listar(), status: await status(), robo: { nome: conversas.nome } });
    if (p === '/api/status') return json(res, 200, await status());
    if (p === '/api/eventos') {
      if (ouvintes.size >= 40) throw erro(429, 'Muitas telas abertas.');
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); res.write('retry: 2000\n\n');
      ouvintes.set(res, token);
      const vivo = setInterval(() => auth.valida(token) ? res.write(': vivo\n\n') : res.end(), 20e3);
      res.on('close', () => { clearInterval(vivo); ouvintes.delete(res); });
      return;
    }
    const m = p.match(/^\/api\/conversas\/([\w-]+)$/);
    if (m) { const c = await conversas.abrir(m[1]); if (!c) throw erro(404, 'Conversa não encontrada.'); return json(res, 200, c); }
  }
  if (req.method === 'POST') {
    const c = await corpo(req);
    if (p === '/api/conversas') { const id = await conversas.enviar({ projeto: String(c.projeto ?? ''), texto: c.texto, voz: c.voz }); bater('msg'); return json(res, 200, { id }); }
    if (p === '/api/robo') {
      const nome = String(c.nome ?? '').normalize('NFC').trim();
      if (!/^\p{L}{4,14}$/u.test(nome)) throw erro(400, 'Use um nome só, de 4 a 14 letras.');
      gravar(join(DADOS, 'robo.json'), { nome }); conversas.nome = nome;
      return json(res, 200, { nome });
    }
    const m = p.match(/^\/api\/conversas\/([\w-]+)\/(mensagem|parar|nome|pedido)$/);
    if (m) {
      const [, id, oque] = m;
      if (oque === 'mensagem') { await conversas.enviar({ id, texto: c.texto, voz: c.voz }); bater('msg'); }
      if (oque === 'parar') await conversas.parar(id);
      if (oque === 'nome') await conversas.renomear(id, c.titulo || 'Conversa');
      if (oque === 'pedido') conversas.responder(id, String(c.pedido), c);
      return json(res, 200, { ok: true });
    }
  }
  throw erro(404, 'Não encontrado.');
}

const servidor = createServer((req, res) => tratar(req, res).catch(e => {
  if (!e.status) console.error(req.method, req.url.split('?')[0], e);
  if (res.headersSent) return res.end();
  json(res, e.status || 500, { erro: e.status ? e.message : 'Algo falhou no servidor. Tente de novo.' });
}));
servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`Guarita no ar em ${ORIGEM}`);
  if (demo) console.log(`Demonstração: nada é real e nada é cobrado. Senha para entrar: ${demo.senha}`);
  else if (!auth.temSenha()) console.log('Falta criar a senha. Em outro terminal, rode: npm run senha');
});
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, async () => {
  await Promise.race([Promise.all([...conversas.rodando.keys()].map(i => conversas.parar(i))), new Promise(r => setTimeout(r, 5000))]);
  process.exit(0);
});
