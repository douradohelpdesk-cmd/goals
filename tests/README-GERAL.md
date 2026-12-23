# Testes do Goals 3.7

Cada arquivo testa uma parte do app. Os testes de tela usam o Playwright com o Chromium e um servidor local que serve o app e o SDK do Firebase em `/__sdk/`.

| Arquivo | O que testa | Precisa de |
|---|---|---|
| `regras.test.js` | regras do Firestore, cerca de 130 casos (veja `README.md`) | Firestore Emulator |
| `frente2-local.test.js` | modelos, sugestão de primeira meta, boas-vindas e acessibilidade, sem Firebase | site local |
| `frente2-conta.test.js` | excluir conta | Auth Emulator |
| `f3-calculos.test.js` | ajuste da meta, avulsos e arquivo da agenda | site local |
| `f3-tela-local.test.js` | telas da frente 3, sem Firebase | site local |
| `f3-nuvem-simulada.test.js` | gravações da frente 3 no modo conectado | Auth Emulator |
| `f3-firestore.test.js` | frente 3 com o Firestore de verdade | Auth e Firestore Emulator |
| `grupos-harness.test.js` | contribuição, papéis, cotas, convites e passar a meta, com Firestore simulado | site local |
| `grupos-emulador.test.js` | grupos com várias contas de verdade | Auth e Firestore Emulator |

Resultado na entrega da 3.7 (23/12/2026): todos passaram no código final. Os três que precisam do Firestore Emulator rodaram com o emulador oficial (cloud-firestore-emulator v1.22.0): `regras.test.js` com 35 grupos e nenhuma falha, `f3-firestore.test.js` com 12 de 12 e `grupos-emulador.test.js` com 19 de 19. O emulador também não deu nenhum aviso sobre o `firestore.rules`.
