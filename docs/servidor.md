# Deixar no ar 24 horas e acessar do celular

Vale para um servidor Linux alugado (VPS) ou um computador Linux ligado em casa. Os comandos são para Ubuntu ou Debian.

O acesso usa o [Tailscale](https://tailscale.com), uma rede privada entre os seus aparelhos. Assim o painel não fica exposto na internet.

## 1. Crie um usuário só para isso

Não rode a Guarita como `root`, nem com um usuário que cuide de outros sistemas.

```bash
sudo adduser guarita
sudo loginctl enable-linger guarita
```

A segunda linha mantém o serviço ligado mesmo sem ninguém conectado. Saia e entre no servidor de novo, já com o usuário `guarita`.

## 2. Instale

Instale o Node.js 22 ou mais novo pelo [site oficial](https://nodejs.org/en/download). Depois:

```bash
git clone https://github.com/Raphael-Lima-data/guarita.git
cd guarita
npm ci
cp .env.example .env
chmod 600 .env
nano .env
npm run senha
```

No `nano`, cole a sua chave de API, salve com Ctrl+O e saia com Ctrl+X.

## 3. Ligue a rede privada

1. Instale o Tailscale no servidor e no celular, com a mesma conta, seguindo a [página de download](https://tailscale.com/download).
2. Com um usuário administrador do servidor, rode:

```bash
sudo tailscale serve --bg 3100
```

O comando mostra um endereço que termina em `.ts.net`. Se ele pedir para ativar o HTTPS, siga o link que aparecer.

3. No `.env`, preencha `ORIGEM` com esse endereço, sem barra no final:

```
ORIGEM=https://sua-maquina.seu-tailnet.ts.net
```

Use `serve`, e **não** `tailscale funnel`: o `funnel` abre o endereço para a internet inteira.

## 4. Deixe ligando sozinho

Crie a pasta com `mkdir -p ~/.config/systemd/user` e, dentro dela, o arquivo `guarita.service`:

```ini
[Unit]
Description=Guarita

[Service]
WorkingDirectory=%h/guarita
ExecStart=/usr/bin/env node --env-file=.env server.mjs
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

Ligue o serviço:

```bash
systemctl --user daemon-reload
systemctl --user enable --now guarita
systemctl --user status guarita
```

Se aparecer que o `node` não foi encontrado, troque `/usr/bin/env node` pelo caminho que o comando `which node` mostrar.

## 5. Confira

- [ ] Com o Tailscale ligado no celular, o endereço `.ts.net` abre e pede a senha.
- [ ] Com o Tailscale **desligado**, o endereço não abre.
- [ ] `ss -ltn | grep 3100` mostra `127.0.0.1:3100`, e nunca `0.0.0.0:3100`.

No celular, use "Adicionar à tela de início" no navegador para abrir como aplicativo.

## Atualizar

```bash
cd ~/guarita && git pull && npm ci && systemctl --user restart guarita
```
