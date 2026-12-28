// Login por senha: hash scrypt em disco, sessões guardadas só como hash.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const DIAS = 30, JANELA = 15 * 60e3, MAX_IP = 5, MAX_TOTAL = 30;
const sha = t => createHash('sha256').update(t).digest('hex');
const N = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function gravar(arq, dado) {
  const tmp = `${arq}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(dado), { mode: 0o600 });
  renameSync(tmp, arq);
}
export function ler(arq, padrao) {
  try { return JSON.parse(readFileSync(arq, 'utf8')); } catch { return padrao; }
}

export class Auth {
  constructor(dir) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.arqSenha = join(dir, 'senha.json');
    this.arqSessoes = join(dir, 'sessoes.json');
    this.falhas = [];
  }
  temSenha() { return !!ler(this.arqSenha, null)?.hash; }
  definir(senha) {
    if (typeof senha !== 'string' || senha.length < 12) throw new Error('A senha precisa ter pelo menos 12 caracteres.');
    const sal = randomBytes(16);
    gravar(this.arqSenha, { sal: sal.toString('hex'), hash: scryptSync(senha, sal, 32, N).toString('hex') });
    gravar(this.arqSessoes, {}); // trocar a senha desconecta todo mundo
  }
  bloqueado(ip, agora = Date.now()) {
    this.falhas = this.falhas.filter(f => agora - f.t < JANELA);
    return this.falhas.length >= MAX_TOTAL || this.falhas.filter(f => f.ip === ip).length >= MAX_IP;
  }
  entrar(senha, ip) {
    if (this.bloqueado(ip)) return null;
    const s = ler(this.arqSenha, null);
    // conta a tentativa antes de conferir, para pedidos simultâneos não furarem o limite
    const tent = { ip, t: Date.now() };
    this.falhas.push(tent);
    if (!s || typeof senha !== 'string' || senha.length > 500) return null;
    if (!timingSafeEqual(scryptSync(senha, Buffer.from(s.sal, 'hex'), 32, N), Buffer.from(s.hash, 'hex'))) return null;
    this.falhas = this.falhas.filter(f => f !== tent);
    const token = randomBytes(32).toString('base64url');
    const todas = this.#validas();
    todas[sha(token)] = Date.now() + DIAS * 864e5;
    gravar(this.arqSessoes, todas);
    return { token, maxAge: DIAS * 86400 };
  }
  #validas() {
    const agora = Date.now();
    return Object.fromEntries(Object.entries(ler(this.arqSessoes, {})).filter(([, v]) => v > agora));
  }
  valida(token) { return !!token && Object.hasOwn(this.#validas(), sha(token)); }
  sair(token) {
    const t = this.#validas(); delete t[sha(token || '')]; gravar(this.arqSessoes, t);
  }
}
