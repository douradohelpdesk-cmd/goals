# Goals: contexto do projeto para o Claude Code

## Sobre o app e quem cuida dele

- **Goals** é um app web instalável (PWA) de metas de economia. Cada meta vira uma cartela de quadradinhos, cada quadradinho vale o número escrito nele e a soma de todos dá exatamente o valor da meta.
- Quem cuida do projeto é o Everton, junto com a esposa. Eles não são programadores: explique em português do Brasil, com palavras simples e sem jargão, e diga exatamente o que eles precisam fazer em cada passo.
- O site é publicado pelo GitHub Pages em https://douradohelpdesk-cmd.github.io/goals/ a partir deste repositório, que é público. Nunca coloque e-mails reais, senhas ou dados de usuários no repositório.
- O plano de versões está em `PLANO-DE-VERSOES.md`, e o histórico do que já foi entregue está em `HISTORICO.md`.

## Arquivos

- `index.html`: o app inteiro em um arquivo (HTML, CSS e JavaScript inline). A interface é montada em JavaScript (`app.innerHTML = ...`) e os elementos são buscados pelo id em `els`, com os ids convertidos para camelCase.
- `sw.js`: service worker. Busca a página na internet primeiro, conferindo sempre se há versão nova (`cache: 'no-cache'` nas navegações), e usa a cópia guardada sem internet. O nome do cache segue a versão (`goals-3.8`) e **muda a cada versão**.
- `manifest.webmanifest` e ícones: instalação como app.
- `privacidade.html`: política de privacidade e termos de uso (página independente). Contato: Everton Dourado, dourado.helpdesk@gmail.com.
- `tests/`: testes automáticos (Playwright e `@firebase/rules-unit-testing`). Veja `tests/README-GERAL.md`. No computador do Everton, `npm run teste` roda os testes das regras no emulador oficial (Java e Firebase CLI já instalados).
- `COMO-TESTAR.md`, `APP-CHECK-PASSO-A-PASSO.md`, `package.json`, `firebase.json`, `.firebaserc`: ferramentas e guias só para quem cuida do projeto. `termos.html` só redireciona para `privacidade.html#termos`.
- `docs/ESPECIFICACAO-3.3-3.7.md`: modelo de dados e regras de cada recurso da 3.7.
- `firestore.rules`: modelo das regras do Firestore com e-mails de exemplo. As regras de verdade são publicadas no console do Firebase, com os e-mails reais, e esses e-mails nunca vão para o repositório.

## Versão

A cada versão, atualize: `APP_VERSION` no `index.html` (aparece no fim do painel de Ajustes), `CACHE` no `sw.js`, `HISTORICO.md` e `PLANO-DE-VERSOES.md`.

## Firebase

- Projeto `desafio-2027`. SDK web 13.2.0, carregado de `https://www.gstatic.com/firebasejs/13.2.0/` por `loadSdk()`. Sem o Firebase, o app funciona no modo “só neste aparelho” (`mode === 'local'`).
- **Authentication:** e-mail e senha, com cadastro aberto pelo app, confirmação de e-mail e redefinição de senha.
- **Firestore:**
  - `metas/{id}`: `v`, `name`, `goal`, `start` e `end` (AAAA-MM-DD), `freq` (`daily`, `weekdays`, `weekly`, `monthly` ou `seq`), `payDay` (1 a 28, só nas mensais), `values` (lista dos quadradinhos), `marks` (`{posição: {t, by, v}}`; `v` é o valor do quadradinho quando foi marcado, opcional por compatibilidade com a 3.2), `extras` (depósitos avulsos `{id: {v, t, by, note}}`), `owner`, `members` (lista de uids), `roles` (`{uid: 'view'}` para quem só acompanha), `quotas` (`{uid: valor}`), `archivedAt`, `deletedAt` (lixeira), `fromV2`, `lastInvite`, `createdAt` e `updatedAt`.
  - `usuarios/{uid}`: `name`, `updatedAt` e `welcomeDone`.
  - `convites/{código}`: `metaId`, `owner`, `metaName`, `ownerName`, `createdAt`, `expiresAt` (milissegundos, até 7 dias) e `oneUse`.
  - `desafios/*`: dados da versão 2.0, liberados só para os dois e-mails antigos. Devem ser removidos quando os dois tiverem migrado.
- O detalhe de quem pode alterar cada campo está em `docs/ESPECIFICACAO-3.3-3.7.md` e em `firestore.rules`.
- As regras do Firestore não funcionam como filtro. A consulta das metas precisa bater com a regra: `where('members', 'array-contains', uid)`.
- `updateDoc` num documento que não existe volta como `permission-denied`, e não `not-found`, quando a regra usa `resource.data`.
- Plano gratuito (Spark): não há Cloud Functions. Qualquer item que precise de servidor exige o plano Blaze, e isso precisa ser combinado com o Everton antes.

## Mapa do código (index.html)

- **Dados:** `normalizeProject` (valida e completa uma meta), `plainProject`, `projectDoc` (formato gravado no Firestore), `stats` (totais, ritmo, valor por dia ou por mês).
- **Cálculo dos quadradinhos:** `planValues`, `rampValues` (valores crescentes com soma exata), `seqValues`, `countDeposits` e `monthlyDates`.
- **Sincronização:** `onUser`, `onSnap`, `announce` (avisos do que os outros fizeram; o objeto `recent` evita avisar a própria ação), `cloudWrite`, `onWriteError` e `denied`.
- **Primeira resposta do servidor:** `afterFirstServerSnapshot` chama `migrateV2`, `claimOrCreate`, `ensureProfile`, `offerLegacyMarks` e `maybeProcessInvite`.
- **Tela:** `render`, `renderHome`, `renderProject`, `renderPeople`, `renderSettings`, `renderPreview`, `setStatus` e `syncText`.
- **Rotas pelo endereço:** vazio (início), `#novo` (meta nova), `#p-<id>` (uma meta) e `#convite-<código>`, tratadas em `route`.
- **Indicador de conexão:** `setStatus` grava `data-sync` (`ok`, `bad`, `muted` ou `local`) no elemento `#app`, e o CSS pinta o nome “Goals” do topo de verde, vermelho, cinza ou neutro.
- **Recursos da 3.7:** ficam no fim do `<style>` e do script `app-main`, em quatro áreas marcadas com comentários `FRENTE 1` (segurança: convite com e-mail confirmado, App Check), `FRENTE 2` (excluir conta, boas-vindas, modelos, acessibilidade), `FRENTE 3` (ajustar meta, avulso, histórico, concluída, arquivadas, lixeira, agenda; funções com prefixo `f3`) e `FRENTE 4` (contribuição, papéis, cotas, convites, passar a meta; funções com prefixo `g`). Os ganchos fora dessas áreas têm comentários `// FRENTE N`.
- **Quem pode marcar:** `canMark(p)`. Total com avulsos: `extrasTotal(p)` e `stats(p).total`.
- **Atualização automática:** entre os marcadores `ATUALIZAÇÃO AUTOMÁTICA` no fim do script. Cada versão muda o `CACHE` do `sw.js`; o service worker novo assume na hora e o app recarrega sozinho num momento seguro (`busyNow` decide), no máximo uma vez a cada 2 minutos, ou mostra a barra “Atualizar”. Em modo de teste, o service worker só liga com `?sw=1`.
- **Gravação recusada:** `onWriteError`, `gWriteDenied` e `markWrite` mostram um aviso e mantêm o app funcionando quando só uma gravação foi recusada (papel mudou, saiu da meta, meta na lixeira, meta ajustada). O bloqueio geral (`denied`) só acontece quando a própria leitura das metas é recusada.
- **Cópia de segurança:** `buildDocument` gera um HTML com as metas. No modo conectado, restaurar adiciona as metas como novas e não apaga nada.

## Visual

- Cores definidas em variáveis no `:root`, com valores próprios para o modo escuro (`prefers-color-scheme` e `data-theme`). Verde da marca `#0F3D2E`, dourado `#F5C542`, verde de sucesso `--done` e vermelho `--bad`.
- Fontes: Manrope na interface e Unbounded só no nome “Goals”, carregadas do Google Fonts.
- Textos em português, falando com uma pessoa só (“você”), curtos e diretos. Use aspas curvas (“ ”) nos textos que a pessoa lê.

## Como trabalhar

- Teste tudo antes de entregar e diga o que foi testado e o que não foi possível testar.
- Para testar com o Firebase de verdade, use o Firebase Emulator Suite. Em qualquer endereço localhost o app se liga sozinho ao emulador (portas 9099 e 8080) e mostra a faixa “Modo de teste”: `npm run emulador` e abrir http://localhost:5000 (veja `COMO-TESTAR.md`). Sem acesso aos servidores do Google, abra com `?emu=1&auth=<porta>&fs=<porta>` (e `&proj=demo-<nome>` para separar os dados de cada teste): o app carrega o SDK de `/__sdk/`. As contas de login ficam sempre no projeto `demo-goals` do Auth Emulator. Os testes `tests/qa-*.test.js` (da 3.8) supõem os emuladores em 8080 e 9099 e o site nas portas 5611 a 5620.
- Mudanças nas regras do Firestore precisam ser publicadas no console **antes** do app novo, e as regras novas devem continuar aceitando a versão anterior do app.
- Mantenha o app funcionando sem internet e no modo “só neste aparelho”.
- Ao terminar uma versão, mostre ao Everton o passo a passo para publicar: regras (se mudaram), commit “Versão X.Y” e push no GitHub Desktop, e conferência de “Goals X.Y” nos Ajustes.
