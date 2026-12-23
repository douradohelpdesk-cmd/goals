# Especificação das versões 3.3 a 3.7 (entregues juntas no Goals 3.7)

Documento de trabalho dos agentes. Quem coordena é o supervisor, que junta as frentes. Leia também o `CLAUDE.md`.

## Regras de convivência entre as frentes

- O app é um arquivo só (`index.html`). Para não pisar no trabalho dos outros:
  - Escreva o seu CSS **só** entre os marcadores `/* ===== FRENTE N ... (início) ===== */` e `(fim)` da sua frente, no fim do `<style>`.
  - Escreva o seu JavaScript **só** entre os marcadores da sua frente, no fim do script `app-main`.
  - Fora da sua área, faça apenas ganchos pequenos (uma ou duas linhas) e anote cada um no seu relatório final.
  - Não mexa nas listas compartilhadas de ids (`[...].forEach(function (id) { els[...] = byId(id) })`). Registre seus elementos dentro da sua área, por exemplo com `byId('meu-id')`.
  - HTML novo: crie dentro da sua área, por JavaScript, e insira no lugar certo da tela (`insertAdjacentHTML`, `appendChild`). Evite reescrever os blocos grandes de `app.innerHTML`.
- **Não mexa em** `APP_VERSION`, `sw.js`, `HISTORICO.md`, `PLANO-DE-VERSOES.md` e `README.md`. Quem atualiza é o supervisor.
- `firestore.rules` pertence à **frente 1**. As outras frentes descrevem no relatório o que as regras precisam permitir, e a frente 1 já tem tudo descrito abaixo.
- Textos em português, falando com “você”, curtos, com aspas curvas (“ ”). Siga o visual existente: variáveis de cor do `:root`, Manrope, cantos arredondados, botões `btn-solid`, `btn-ghost`, `btn-danger` e `link`.
- O app precisa continuar funcionando **sem Firebase** (modo “só neste aparelho”, `mode === 'local'`), **sem internet** e no **modo escuro**.
- Commits: faça commits pequenos no seu branch, com mensagens em português.

## O que já está na base (feito pelo supervisor)

- Modo de testes: em `http://127.0.0.1:<porta>/?emu=1&auth=<porta>&fs=<porta>` o app usa o Firebase Emulator e o SDK local. Use `/home/claude/tools/emu.sh <pasta> <deslocamento>` para subir tudo e `/home/claude/tools/emu-stop.sh <deslocamento>` para parar. Cada frente usa um deslocamento próprio (frente 1 = 10, frente 2 = 20, frente 3 = 30, frente 4 = 40).
- Navegador de testes: Playwright com Chromium (`require('/home/claude/tools/node_modules/playwright')` ou `require('playwright')`). As fontes não carregam no ambiente de testes; para capturas, injete as fontes de `/home/claude/tools/node_modules/@fontsource-variable/`.
- Campos novos já lidos e gravados (`normalizeProject`, `plainProject`, `projectDoc`): `extras`, `roles`, `quotas`, `archivedAt` e `deletedAt` (este último só é lido; quem grava é a frente 3).
- `extrasTotal(p)` e `stats(p).total` já somam os depósitos avulsos.
- `canMark(p)`: verdadeiro quando a pessoa pode marcar e lançar depósitos (sem Firebase, sempre verdadeiro).

## Modelo de dados (Firestore)

### `metas/{id}`

| Campo | Tipo | Quem altera | Observação |
|---|---|---|---|
| `v`, `name`, `goal`, `start`, `end`, `freq`, `payDay`, `values`, `createdAt`, `fromV2`, `lastInvite` | como hoje | | `name` pode ser alterado por quem marca |
| `marks` | mapa `{posição: {t, by}}` | quem pode marcar | até `values.size()` itens |
| `extras` | mapa `{id: {v, t, by, note}}` | quem pode marcar | depósito avulso. `id` com até 24 letras minúsculas ou números, `v` > 0 em reais (até 2 casas), `note` até 60 caracteres, no máximo 500 itens |
| `owner` | uid | quem criou | só pode virar outro uid que já está em `members` (passar a meta) |
| `members` | lista de uids | | entra só por convite; quem criou remove; cada um sai sozinho; no máximo 20 |
| `roles` | mapa `{uid: 'view'}` | quem criou | “só acompanha”; quem não está no mapa pode marcar; quem criou nunca é `view` |
| `quotas` | mapa `{uid: número}` | quem criou | cota de cada pessoa, em reais |
| `archivedAt` | número (ms) ou ausente | quem criou | meta arquivada |
| `deletedAt` | número (ms) ou ausente | quem criou | na lixeira; some para os outros participantes; apagada de vez depois de 30 dias |
| `updatedAt` | data do servidor | todos | |

**Ajustar a meta (frente 3):** só quem criou altera `goal`, `start`, `end`, `freq`, `payDay` e `values`, e pode reorganizar `marks` (renumerar as posições marcadas) na mesma gravação.

### `usuarios/{uid}`

`name` (1 a 30 caracteres), `updatedAt` e `welcomeDone` (booleano, frente 2). Cada pessoa altera e apaga só o próprio.

### `convites/{código}`

`metaId`, `owner`, `metaName`, `ownerName`, `createdAt`, `expiresAt` (até 8 dias à frente) e `oneUse` (booleano, frente 4). Quem criou a meta cria, lista (consulta com `where('owner', '==', uid)`) e apaga os convites dela. Um convite de uso único é apagado pela própria pessoa que entrou, na mesma gravação em lote em que ela entra na meta.

## Regras do Firestore (frente 1)

O arquivo `firestore.rules` precisa garantir tudo abaixo e continuar aceitando o app 3.2 que já está publicado:

1. **Ler meta:** só quem está em `members`.
2. **Criar meta:** `owner` é quem cria, `members == [quem cria]`, formato válido, sem `roles`, `quotas` e `deletedAt`.
3. **Quem pode marcar** (participante que não é `view`): altera só `name`, `marks`, `extras`, `updatedAt` e `v`, sem mudar `owner` nem `members`, mantendo o formato válido.
4. **Quem criou:** altera qualquer campo, mas `owner` só pode ficar igual ou virar alguém de `members`, `members` só pode perder pessoas (nunca ganhar) e deve continuar contendo o novo `owner`; `roles` e `quotas` só com uids de `members`.
5. **Entrar por convite:** muda só `members` (acrescenta a própria pessoa) e `lastInvite`; o convite existe, é desta meta, do mesmo dono, não venceu; **a conta tem e-mail confirmado** (`request.auth.token.email_verified == true`); no máximo 20 participantes.
6. **Sair:** quem não é dono remove só a si mesmo de `members` (e pode limpar a própria entrada em `roles` e `quotas`).
7. **Excluir meta:** só quem criou.
8. **Formato válido:** `name` de 1 a 40 caracteres; `values` lista de 1 a 2000; `marks` mapa com no máximo `values.size()` itens; `extras` mapa com no máximo 500 itens; `roles` e `quotas` mapas; `members` lista de até 20; campos conhecidos apenas (`keys().hasOnly([...])`).
9. **Convites:** ler um convite pelo código, quem está logado; listar, só os próprios (`resource.data.owner == request.auth.uid`); criar, só quem é dono da meta, com código de pelo menos 20 caracteres e validade de até 8 dias; apagar, quem criou o convite **ou** a pessoa que acabou de entrar com um convite `oneUse` (use `getAfter()` na meta).
10. **Perfis:** ler um perfil, quem está logado; criar, alterar e apagar, só o próprio; campos `name`, `updatedAt` e `welcomeDone`.
11. **`desafios/*`:** continua só para os dois e-mails antigos (com e-mails de exemplo no arquivo do repositório).

Teste as regras no **Firestore Emulator** com `@firebase/rules-unit-testing`, um caso permitido e um negado para cada item. Se o emulador do Firestore não puder ser baixado (endereço bloqueado), escreva os testes prontos para rodar e avise o supervisor.

## Frentes

### Frente 1: segurança
- `firestore.rules` completo e testes (`tests/regras.test.js`).
- Convite só com e-mail confirmado: no app, se a conta não confirmou o e-mail, o cartão do convite mostra “Confirme seu e-mail para participar” com o botão de reenviar a confirmação, e recarrega o estado ao voltar (`currentUser.reload()`).
- App Check: carregar `firebase-app-check.js` e chamar `initializeAppCheck` com `ReCaptchaV3Provider` **antes** de usar Auth e Firestore, somente se `CONFIG.appCheckKey` existir e não estiver no modo de testes. A chave é configurada depois pelo supervisor.
- Não remova ainda o código de migração da 2.0 nem as regras de `desafios`: o supervisor confirma com o Everton antes.

### Frente 2: conta e primeiros passos
- **Excluir conta** (Ajustes, grupo Conta): confirmação com a senha (reautenticação), depois: apagar as metas só da pessoa; nas metas compartilhadas que ela criou, passar a meta para o participante mais antigo e sair; nas outras metas, sair; apagar os convites dela; apagar `usuarios/{uid}`; apagar a conta (`user.delete()`); limpar os dados locais. Mostrar o progresso e tratar erros sem deixar a conta pela metade (se a exclusão da conta falhar, avisar e permitir tentar de novo).
- **Privacidade e termos:** página `privacidade.html` no repositório (mesmo visual, funciona sozinha), com o que o app guarda, para quê, onde (Firebase, Google), por quanto tempo, como excluir, e termos de uso simples. Link na tela de entrada e nos Ajustes.
- **Boas-vindas** depois do cadastro: três telas curtas (o que são os quadradinhos, como marcar, como compartilhar), com “Pular”. Gravar `welcomeDone` no perfil; sem Firebase, guardar no aparelho.
- **Modelos prontos** na criação de meta: reserva de emergência, viagem, presente, quitar dívida, carro e casa, preenchendo nome, valor sugerido, prazo e frequência (tudo editável).
- **Tela inicial vazia:** sugestão de primeira meta com os modelos.
- **Acessibilidade:** revisão de rótulos (`aria-label`), foco visível, ordem do teclado, contraste e textos alternativos em todo o app.

### Frente 3: controle da meta
- **Ajustar a meta** (quem criou): valor, data final, frequência e dia do depósito. Mantém os quadradinhos marcados (valores e quem marcou), recalcula só os que faltam para somar exatamente o novo valor, mostra uma prévia antes de salvar e bloqueia valores menores que o já guardado.
- **Depósito avulso:** botão “Depósito avulso” com valor e observação opcional; entra no total; aparece no histórico; pode ser apagado por quem lançou ou por quem criou a meta.
- **Histórico de depósitos:** lista do mais recente para o mais antigo (quadradinhos marcados e avulsos), com data, valor e quem fez, e filtro por pessoa nas metas compartilhadas.
- **Meta concluída:** comemoração na hora em que o total chega ao valor (uma vez por meta e por aparelho), selo “Concluída”, opção de arquivar e área “Metas arquivadas” na tela inicial.
- **Lixeira:** “Excluir meta” passa a mandar para a lixeira (`deletedAt`); área “Lixeira” com restaurar e apagar de vez; depois de 30 dias, o app de quem criou apaga de vez. Para os outros participantes, a meta na lixeira não aparece. Sem Firebase, mesma lógica no aparelho.
- **Lembrete na agenda:** botão “Adicionar lembrete à agenda” que baixa um arquivo `.ics` com repetição conforme a frequência (todo dia, dias úteis, toda semana, todo mês no dia escolhido) até a data final. Na frequência em sequência, um lembrete diário.

### Frente 4: grupos
- **Contribuição de cada pessoa:** em “Pessoas nesta meta”, quanto cada uma guardou (quadradinhos + avulsos), com porcentagem e uma barra dividida por cores.
- **Papéis:** quem criou escolhe, para cada participante, “Pode marcar” ou “Só acompanha”. Quem só acompanha vê tudo, mas os quadradinhos e o depósito avulso ficam desativados, com aviso.
- **Cotas:** quem criou liga “Dividir em cotas”: divide o valor igualmente e permite ajustar a cota de cada pessoa (a soma não precisa ser exata, mas o app avisa se ficar diferente do valor da meta). Cada pessoa vê a própria cota e quanto falta.
- **Gerenciar convites:** lista dos convites ativos da meta, com validade e botão para cancelar; opção “Uso único” ao gerar o convite (o convite é apagado quando alguém entra).
- **Passar a meta:** quem criou escolhe outro participante para ser o novo responsável, com confirmação.
- **Avisos:** quando um papel muda ou a meta é passada para alguém, os outros recebem um aviso, como nos avisos que já existem.

## Relatório final de cada frente

Ao terminar, cada agente entrega ao supervisor:
1. O que foi feito, item por item.
2. Os ganchos feitos fora da sua área (arquivo, função e linha aproximada).
3. O que as regras do Firestore precisam permitir (só frentes 2, 3 e 4).
4. O que foi testado, como, e o resultado; o que não foi possível testar.
5. Problemas conhecidos.
