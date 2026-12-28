# Segurança: leia antes de ligar

Um agente com acesso ao terminal pode fazer quase tudo o que o usuário do computador pode. A Guarita reduz o risco, mas não o elimina.

## O que pode dar errado e como evitar

| Risco | O que fazer |
|---|---|
| Alguém acha o painel na internet | Não abra a porta 3100 nem use um endereço público. Use a rede privada de [servidor.md](servidor.md) |
| A chave de API vaza | Ela fica só no `.env`. Se vazar, apague a chave no painel da Anthropic na hora e crie outra |
| O agente gasta demais | Mantenha o `LIMITE_USD` baixo e acompanhe o [limite mensal da conta](https://platform.claude.com/spending/spend-limits) |
| O agente apaga algo importante | Leia antes de permitir, use Git e tenha backup fora da máquina |
| Um site ou arquivo traz ordens escondidas para o agente | Desconfie de pedidos que você não fez, como enviar dados ou abrir a pasta da Guarita. Responda "Não permitir" |
| Dados de clientes ou da empresa vão para a IA | Não coloque na pasta de projetos nada que você não possa compartilhar |

## O que ele faz sem perguntar

Leituras dentro da pasta do projeto podem acontecer sem pedido. Por isso, **não deixe senhas nem documentos pessoais na pasta de projetos**.

O agente roda com o mesmo usuário da Guarita. Se você permitir um comando que leia o `.env`, ele verá a chave. Nunca permita isso.

## Antes de publicar a sua versão

Se você mudar o código e quiser mostrar no GitHub, confira:

- [ ] O `.env` e a pasta `dados/` não aparecem em `git status`.
- [ ] Não há IP, domínio, e-mail, telefone nem nomes de clientes no código.
- [ ] O **histórico** também está limpo. Apagar um dado hoje não o tira dos commits antigos:

```bash
git log -p | grep -nE "sk-ant-|senha|@gmail|@hotmail"
```

- [ ] O seu e-mail está oculto nos commits: em *Settings > Emails* do GitHub, marque *Keep my email addresses private*.
- [ ] Os prints usam a demonstração, e não as suas conversas.

Uma chave que já foi publicada deve ser trocada, mesmo que você a apague em seguida.
