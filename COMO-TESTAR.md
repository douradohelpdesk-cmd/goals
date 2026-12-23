# Como testar o Goals no seu computador

Este arquivo é só para quem cuida do projeto. Ele não aparece no site.

O **Firebase Emulator** é um Firebase de mentirinha que roda no seu computador. As contas e as metas criadas nele ficam só na sua máquina e somem quando você desliga o emulador. Assim dá para testar à vontade sem encostar nas suas metas de verdade.

## O que precisa estar instalado

Isso já foi feito uma vez nesta máquina. Se você trocar de computador, instale de novo:

| Programa | Para quê |
|---|---|
| Node.js (versão LTS) | Faz rodar as ferramentas de teste |
| Java (OpenJDK 21) | O emulador do Firestore é feito em Java |
| Firebase CLI | O comando `firebase`, instalado com `npm install -g firebase-tools` |

Depois, uma vez só, dentro da pasta do projeto: `npm install`.

## Rodar os testes das regras (faça antes de publicar as regras)

Abra o PowerShell na pasta do projeto e rode:

```powershell
npm run teste
```

Esse comando liga o emulador sozinho, roda os testes de `tests/regras.test.js` e desliga. São cerca de 130 verificações: ele tenta fazer coisas proibidas (ler a meta de outra pessoa, entrar numa meta sem convite, alguém que só acompanha marcar um quadradinho) e confere se as regras do `firestore.rules` barram tudo, e também confere que o que é permitido continua funcionando, inclusive as gravações do app 3.2.

No fim aparece algo assim:

```
ℹ pass 130
ℹ fail 0
```

**Se aparecer qualquer `fail`, não publique as regras.** Mande o resultado para o Claude.

> Os testes usam o `firestore.rules` **deste repositório**, que tem e-mails de exemplo no lugar dos dois e-mails de verdade. A regra é exatamente a mesma: só os dois e-mails mudam.

## Abrir o app em modo de teste

```powershell
npm run emulador
```

Espere aparecer **"All emulators ready!"** e abra no navegador:

- **http://localhost:5000**: o app em modo de teste
- **http://localhost:4000**: o painel do emulador, onde dá para ver as contas criadas e os dados gravados

O app mostra uma **faixa dourada escrito "Modo de teste"** no topo, e nos Ajustes aparece "Goals 3.7 · modo de teste". Se essa faixa não estiver lá, você está no Firebase de verdade: pare e confira o endereço.

Para desligar, volte ao PowerShell e aperte **Ctrl + C**.

### Coisas boas de saber

- A confirmação de e-mail não chega na sua caixa de entrada: o link aparece na janela do PowerShell e no painel em http://localhost:4000/auth. Para testar convites, confirme o e-mail da conta de teste por esse link, porque só entra numa meta quem confirmou o e-mail.
- Em modo de teste o app não guarda cópia da página. Toda alteração no `index.html` aparece assim que você atualiza o navegador.
- Os dados somem quando você desliga o emulador. Isso é de propósito.

## Antes de publicar a 3.7

- [x] **Contato na página de privacidade:** preenchido (Everton Dourado, dourado.helpdesk@gmail.com).
- [ ] **`npm run teste` sem nenhum `fail`.**
- [ ] **Publicar as regras novas do Firestore no console**, com os dois e-mails de verdade. Têm que ir **antes** do app.
- [ ] **App Check (opcional, pode ficar para depois):** o passo a passo está em `APP-CHECK-PASSO-A-PASSO.md`. Com a chave vazia, o app publica e funciona normalmente. **Nunca ligue o bloqueio no mesmo dia em que publicar.**

## Cuidado

Nunca rode `firebase deploy`. Este projeto é publicado pelo **GitHub Pages**, e as regras do Firestore são publicadas **à mão no console do Firebase**. O `firebase.json` existe só para o emulador.
