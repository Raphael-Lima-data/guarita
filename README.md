# Guarita: seu agente de IA 24 horas, no seu computador ou servidor

Um painel para conversar com um agente de IA que trabalha na sua máquina: lê arquivos, cria, edita e roda comandos. **Antes de mudar qualquer coisa, ele pede o seu ok**, e você responde pelo celular.

Este repositório tem o código pronto e um passo a passo para você montar o seu.

![O agente pede autorização para criar um arquivo](docs/autorizacao.jpg)

## Teste em 2 minutos, sem chave e sem gastar

Você precisa do [Node.js](https://nodejs.org) 22 ou mais novo.

```bash
git clone https://github.com/Raphael-Lima-data/guarita.git
cd guarita
npm ci
npm run demo
```

O terminal mostra um endereço e uma senha temporária. Na demonstração, o agente é de mentira: nada é cobrado, nenhum arquivo seu é lido e tudo é apagado ao fechar (Ctrl+C).

## Monte o seu

**1. Crie uma chave de API** em [platform.claude.com](https://platform.claude.com). O uso é pago. Antes de começar, confira o seu [limite de gasto mensal](https://platform.claude.com/spending/spend-limits).

**2. Configure:**

```bash
cp .env.example .env
chmod 600 .env
```

Abra o `.env` em um editor de texto e cole a chave depois de `ANTHROPIC_API_KEY=`. Não cole a chave em conversas, prints nem commits.

**3. Crie a senha do painel:**

```bash
npm run senha
```

**4. Ligue:**

```bash
npm start
```

Abra `http://localhost:3100`. O agente trabalha na pasta `guarita-projetos`, criada na sua pasta pessoal. Cada subpasta vira um projeto na tela.

**5. Para usar do celular e deixar 24 horas no ar**, siga [docs/servidor.md](docs/servidor.md). Antes, leia [docs/seguranca.md](docs/seguranca.md).

## Como funciona

```
celular  →  Tailscale (rede privada)  →  Guarita (127.0.0.1)  →  Claude Agent SDK  →  seus projetos
```

| Arquivo | O que faz |
|---|---|
| `server.mjs` | Servidor web, sem framework |
| `auth.mjs` | Login: senha com scrypt, sessões guardadas só como hash, bloqueio após 5 erros |
| `claude.mjs` | Conversas, pedidos de autorização e limite de gasto |
| `demo.mjs` | O agente de mentira da demonstração |
| `public/` | A tela, com voz pelo próprio navegador |
| `testes/` | Testes do login, das permissões e da voz: `npm test` |

## Decisões

- **Nada muda sem autorização.** Se a resposta não for um "sim" claro, vale como "não". "Permitir sempre" dura só até a conversa parar.
- **Sem porta aberta para a internet.** O servidor só escuta na própria máquina. O acesso de fora passa por uma rede privada.
- **Configurações das pastas são ignoradas.** Um projeto baixado da internet poderia trazer um arquivo que libera comandos sem perguntar.
- **Limite por pedido.** O agente para sozinho ao atingir o `LIMITE_USD`, que começa em US$ 1.
- **Chave de API, e não o login da assinatura.** É o que a [Anthropic orienta](https://code.claude.com/docs/en/legal-and-compliance) para projetos feitos com o Agent SDK.

## Limites

- É um projeto pessoal, para uma pessoa por instalação. Não use para atender clientes.
- O agente pode errar. Leia cada pedido antes de permitir e tenha backup.
- A voz usa o reconhecimento do navegador, que pode enviar o áudio para a Apple ou o Google.

## Autor

Raphael Lima, analista de dados. [GitHub](https://github.com/Raphael-Lima-data) | [LinkedIn](https://www.linkedin.com/in/raphael-pedro-lima)

Projeto independente, sem vínculo com a Anthropic.
