# Plano de versões do Goals

Este é o mapa do app até ele ficar completo. Cada versão é pequena o bastante para ser feita, testada e publicada numa sessão de trabalho. A ordem pode mudar.

## O que é o app “100%”

O app está completo quando todos estes pontos forem verdade:

- **Seguro:** as regras do Firestore são testadas no emulador oficial do Firebase a cada versão, o App Check está ativo e a chave do Firebase só funciona no endereço do site.
- **Respeita a privacidade:** qualquer pessoa consegue excluir a conta e todos os dados, e há política de privacidade e termos de uso publicados.
- **Confiável:** testes automáticos rodam antes de cada publicação, existe um ambiente de testes separado do app de verdade e os erros que acontecem nos celulares chegam até nós.
- **Fácil:** quem nunca viu o app cria a primeira meta sem ajuda, e o app funciona bem no celular, sem internet e com leitor de tela.
- **Útil para todos os tipos de usuário:** quem guarda sozinho, casais e famílias, grupos de amigos e quem está começando.
- **Fácil de encontrar e instalar:** endereço próprio, página de apresentação e instalação simples.

## Já feito

| Versão | O que trouxe |
|---|---|
| 1.x | Quadro de quadradinhos salvo só no aparelho |
| 2.0 | Nome Goals, várias metas e sincronização do casal pelo Firebase |
| 3.0 | Cadastro pelo app, metas com dono e participantes, migração da 2.0 |
| 3.1 | Convite por link, tela de entrada nova, logo indicando a conexão |
| 3.2 | Frequência “Todo mês” com dia do depósito |
| 3.7 | Tudo da 3.3 à 3.7 numa versão só: regras novas, convite só com e-mail confirmado, excluir conta, privacidade e termos, ajustar a meta, depósito avulso, histórico, metas concluídas e arquivadas, lixeira, lembrete na agenda, contribuição de cada pessoa, papéis, cotas, gerenciar convites, passar a meta, boas-vindas, modelos prontos e acessibilidade |
| 3.8 | Atualização automática e cerca de 60 correções encontradas por dez agentes de teste com o Firebase Emulator oficial |

## Próximas versões

### Pendências que sobraram da 3.3 a 3.7

- **App Check:** o código está pronto. Falta criar a chave do reCAPTCHA v3 no console do Firebase, colocar a chave em `appCheckKey` no `app-config` do `index.html` e, depois de alguns dias em modo de monitoramento, ativar a exigência.
- **Chave do Firebase limitada ao endereço do site:** no Google Cloud, em Credenciais, restringir a chave da Web aos endereços `douradohelpdesk-cmd.github.io`, `desafio-2027.firebaseapp.com` e `desafio-2027.web.app`.
- **Fim da migração da 2.0:** depois de confirmar que os dois e-mails antigos já entraram na 3.x, apagar a coleção `desafios`, tirar os e-mails das regras e remover o código de migração.
- **Notificações no celular (3.5b):** exigem Cloud Functions e o plano Blaze do Firebase.

### 4.0 Profissional

**Objetivo:** preparar o projeto para crescer sem quebrar.

- Projeto Firebase separado só para testes.
- Código em arquivos separados, com uma etapa de montagem que gera o site estático para o GitHub Pages.
- Testes automáticos no GitHub Actions a cada envio.
- Registro de erros vindos dos celulares, sem dados pessoais.
- Endereço próprio (domínio) e página de apresentação do app.
- Métricas de uso sem dados pessoais.

### 4.1 em diante: crescimento (opcional)

- Compartilhar uma conquista como imagem do progresso.
- Indicar o app para amigos.
- Publicar na Google Play a partir do próprio site. A App Store da Apple é bem mais exigente com apps feitos assim.
- Plano pago, só se fizer sentido. Exige plano Blaze, um serviço de pagamento e, em geral, CNPJ.

## Como fazer cada versão

1. Escolher a próxima versão deste plano e confirmar os itens.
2. No Claude Code, pedir a versão, por exemplo: “Vamos fazer a 3.3, item por item.”
3. Testar: testes automáticos e um teste real no celular.
4. Atualizar a versão no `index.html` (`APP_VERSION`), o nome do cache no `sw.js`, o `HISTORICO.md` e este plano (mover a versão para “Já feito”).
5. Se as regras do Firestore mudarem, publicar as regras no console do Firebase antes do app.
6. No GitHub Desktop, fazer o commit “Versão X.Y” e o push. Depois, conferir “Goals X.Y” no fim dos Ajustes.
