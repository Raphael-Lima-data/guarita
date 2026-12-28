// Partes da voz que não dependem do navegador (testadas em painel.test.mjs).
const simples = t => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const perto = (a, b) => { // no máximo uma letra de diferença
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
};
// Devolve o que foi dito depois do nome, ou null se ele não foi chamado.
export function depoisDoNome(texto, nome) {
  texto = texto.normalize('NFC'); const alvo = simples(nome);
  for (const m of texto.matchAll(/[\p{L}\p{N}]+/gu)) {
    const p = simples(m[0]);
    if (alvo.length >= 5 ? perto(p, alvo) : p === alvo) return texto.slice(m.index + m[0].length).replace(/^[\s,.:;!?]+/, '').trim();
  }
  return null;
}
export const desistiu = t => /^(cancela|cancelar|esquece|deixa pra la|deixa para la|nada nao|nada)$/.test(simples(t).replace(/[^\p{L}\s]/gu, '').trim());

// Corta em frases curtas: alguns navegadores emudecem no meio de textos longos.
export function frases(texto, max = 600) {
  let t = texto.replace(/https?:\/\/\S+/g, 'link').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim();
  let cortou = false;
  if (t.length > max) {
    const c = t.slice(0, max), fim = Math.max(c.lastIndexOf('. '), c.lastIndexOf('! '), c.lastIndexOf('? '));
    t = fim > max / 3 ? c.slice(0, fim + 1) : c.slice(0, c.lastIndexOf(' ')) + '.'; cortou = true;
  }
  const saida = [];
  for (let f of t.match(/.+?(?:[.!?]+(?=\s|$)|$)/g) || []) {
    f = f.trim();
    while (f.length > 180) { const c = f.lastIndexOf(' ', 180), i = c > 0 ? c : 180; saida.push(f.slice(0, i)); f = f.slice(i).trim(); }
    if (f) saida.push(f);
  }
  if (cortou) saida.push('O resto está na tela.');
  return saida;
}
