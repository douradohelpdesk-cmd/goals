# Testes das regras do Firestore

`regras.test.js` confere o `firestore.rules` no Firestore Emulator: para cada item das regras há casos que devem ser aceitos e casos que devem ser negados, incluindo as gravações do app 3.2 publicado.

## O que precisa

- Node 20 ou mais novo (usa o `node:test`, que já vem no Node).
- Java 11 ou mais novo (para o emulador).
- `firebase-tools`, `firebase` (13.x) e `@firebase/rules-unit-testing` (6.x) instalados **fora do repositório**, numa pasta de ferramentas:

```
cd /caminho/das/ferramentas
npm install firebase-tools firebase@13 @firebase/rules-unit-testing@6
```

## Como rodar

1. Suba o emulador do Firestore carregando o `firestore.rules` deste repositório. No ambiente dos agentes:
   `/home/claude/tools/emu.sh <pasta-do-app> 10` (Firestore na porta 8090).
2. Rode os testes, apontando para a pasta de ferramentas e para a porta do emulador:

```
NODE_PATH=/caminho/das/ferramentas/node_modules FIRESTORE_EMULATOR_HOST=127.0.0.1:8090 node --test tests/regras.test.js
```

Sem `FIRESTORE_EMULATOR_HOST`, os testes usam `127.0.0.1:8090`. As regras são lidas do arquivo a cada execução (o emulador não precisa ser reiniciado ao mudar as regras). Todos os testes devem aparecer como `ok`.
