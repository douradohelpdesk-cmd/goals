# App Check e trava da chave — passo a passo

Este arquivo é só para quem cuida do projeto. Ele não aparece no site.

São duas proteções diferentes, e a **ordem importa**. Feitas fora de ordem, o
app no ar para de funcionar. Siga de cima para baixo.

> **Regra de ouro:** nunca ligue o bloqueio do App Check no mesmo dia em que
> publicar o app. Deixe em "apenas observando" por alguns dias primeiro.

---

## Parte A — Criar a chave do reCAPTCHA (10 minutos)

O reCAPTCHA aqui é o **invisível** (v3): ninguém vai precisar clicar em
semáforo nenhum. Ele só dá uma nota de "parece gente de verdade".

1. Abra https://www.google.com/recaptcha/admin/create
2. Entre com a mesma conta Google do projeto Firebase.
3. Preencha:
   - **Rótulo:** `Goals`
   - **Tipo de reCAPTCHA:** escolha **reCAPTCHA v3** (NÃO o v2, NÃO o Enterprise)
   - **Domínios:** clique em **+** e adicione, um por linha:
     - `douradohelpdesk-cmd.github.io`
4. Aceite os termos e clique em **Enviar**.
5. A tela mostra **duas** chaves. Guarde as duas por enquanto:
   - **Chave do site** (site key) — é pública, vai dentro do `index.html`
   - **Chave secreta** (secret key) — **é segredo**, vai só no console do Firebase

> ⚠️ **A chave secreta nunca pode ir para o GitHub.** O repositório é público.
> Ela só é digitada no console do Firebase, no passo seguinte.

---

## Parte B — Registrar o App Check no Firebase, SEM bloquear (5 minutos)

1. Abra https://console.firebase.google.com e escolha o projeto **desafio-2027**.
2. No menu da esquerda, role até o fim e clique em **Criação → App Check**.
3. Na aba **Apps**, aparece o app web do Goals. Clique nele para expandir.
4. Clique em **reCAPTCHA v3**.
5. Cole a **chave secreta** (a segunda do passo A5) no campo pedido.
6. Em **Tempo de vida do token**, deixe o padrão (1 hora).
7. Clique em **Salvar**.

Agora confira que **o bloqueio está desligado**:

8. Vá para a aba **APIs**.
9. Para **Cloud Firestore** e para **Authentication**, a coluna de situação
   precisa estar como **Não aplicado** (ou "Unenforced").
10. Se alguma estiver como **Aplicado**, clique nela e escolha
    **Cancelar aplicação** / **Unenforce**.

Neste ponto nada mudou para quem usa o app. O Firebase só começou a anotar
quem chega com crachá e quem chega sem.

---

## Parte C — Colar a chave do site no app (1 minuto)

Me avise que eu faço, ou faça você mesmo:

1. Abra o `index.html` no editor.
2. Logo no começo, procure a linha que tem `"appCheck":{"siteKey":""}`.
3. Coloque a **chave do site** (a primeira, pública) entre as aspas vazias.
   Fica assim, com a sua chave no lugar:

   `"appCheck":{"siteKey":"6Lc_cole_a_sua_chave_do_site_aqui"}`

4. Salve.

Depois é só publicar o app como de costume (commit e push no GitHub Desktop).

> Em `localhost` o App Check continua desligado de propósito, mesmo com a chave
> preenchida. Testar no emulador não chama o reCAPTCHA.

---

## Parte D — Observar por alguns dias

1. Use o app normalmente, no celular e no computador. Peça para a sua esposa
   usar também.
2. Espere pelo menos **2 ou 3 dias**.
3. Volte em **App Check → aba APIs** e olhe os gráficos de **Cloud Firestore**
   e **Authentication**. Cada um mostra as requisições separadas em:
   - **Verificadas** — chegaram com crachá válido. É o que a gente quer.
   - **Não verificadas** — chegaram sem crachá.
   - **Desconhecidas / clientes desatualizados** — app antigo, ainda sem o código.

**Só avance quando "Verificadas" for praticamente tudo.** Se ainda houver muitas
"desatualizadas", é gente usando uma cópia antiga do app guardada no celular:
espere mais, ou peça para a pessoa fechar e abrir o app de novo.

---

## Parte E — Ligar o bloqueio (quando os gráficos estiverem verdes)

1. **App Check → aba APIs**.
2. Clique em **Cloud Firestore** e depois em **Aplicar** / **Enforce**. Confirme.
3. Faça o mesmo em **Authentication**.
4. **Abra o app na hora e confira que ainda funciona.** Entre, abra uma meta,
   marque um quadradinho.

**Se algo quebrar:** volte na mesma tela e clique em **Cancelar aplicação**.
O efeito é imediato e o app volta a funcionar. Não tenha medo de desligar.

---

## Parte F — Travar a chave do Firebase (10 minutos)

Isto é separado do App Check. Faça **depois** que o app novo já estiver
publicado e funcionando.

1. Abra https://console.cloud.google.com/apis/credentials
2. No seletor de projeto, lá em cima, escolha **desafio-2027**.
3. Na lista **Chaves de API**, ache a chave que termina em `...RMxNGpI`
   (normalmente chamada "Browser key (auto created by Firebase)"). Clique nela.
4. Em **Restrições de aplicativo**, escolha **Sites** (HTTP referrers).
5. Clique em **Adicionar** e coloque, uma por vez:
   - `https://douradohelpdesk-cmd.github.io/*`
   - `https://douradohelpdesk-cmd.github.io`
6. Em **Restrições de API**, deixe em **Não restringir chave** por enquanto.
   É aqui que é mais fácil quebrar o app sem perceber.
7. Clique em **Salvar**.
8. Espere **5 minutos** (a mudança demora um pouco a valer) e abra o app.
   Entre, abra uma meta, marque um quadradinho.

**Se quebrar:** volte na mesma tela, escolha **Nenhuma** em "Restrições de
aplicativo" e salve. Espere mais 5 minutos.

> Depois dessa trava, o app **só funciona no endereço do GitHub Pages**. Abrir o
> `index.html` direto do computador, clicando duas vezes no arquivo, deixa de
> conectar ao Firebase — o app cai no modo "só neste aparelho". Para testar no
> computador, use o emulador (`npm run emulador`), que não usa essa chave.

### Opcional, e só se quiser apertar mais

Em **Restrições de API**, dá para limitar às APIs que o app usa. Se fizer isso,
**precisa marcar todas estas**, senão algo para de funcionar:

- Identity Toolkit API
- Token Service API
- Cloud Firestore API
- Firebase Installations API
- Firebase App Check API

Se faltar uma, o sintoma costuma ser o app não entrar na conta ou não sincronizar.

---

## Resumo da ordem

| Quando | O quê |
|---|---|
| 1 | Criar a chave do reCAPTCHA v3 |
| 2 | Registrar no App Check, deixando **sem bloqueio** |
| 3 | Colar a chave do site no `index.html` e publicar |
| 4 | Usar o app por 2 ou 3 dias e olhar os gráficos |
| 5 | Ligar o bloqueio e conferir na hora |
| 6 | Travar a chave de API por endereço |
