# Histórico de versões do Goals

## 3.8 (23/12/2026)

Versão de testes e correções. Dez agentes testaram o app inteiro com o Firebase Emulator oficial e corrigiram cerca de 60 erros.

**Novidade: atualização automática**
- Quando sai uma versão nova, o app instalado se atualiza sozinho e avisa “O Goals foi atualizado para a versão…”.
- Se a pessoa estiver digitando ou com uma janela aberta, ele não interrompe: mostra o botão “Atualizar” e aplica quando ela terminar.

**Segurança (regras do Firestore — precisam ser publicadas de novo)**
- Quem “só acompanha” não consegue mais se dar permissão para marcar.
- Ninguém consegue mais criar uma meta falsa para capturar a migração dos dados da versão 2.0.
- Quem marca grava um quadradinho por vez, em nome próprio e com o valor do quadradinho.
- Marcação feita sem internet não cai mais num quadradinho de outro valor depois de um ajuste da meta: ela é recusada com um aviso claro.

**Erros corrigidos (principais)**
- Ajustar a meta sem internet podia apagar marcações de outras pessoas.
- O app travava com “acesso recusado” quando a pessoa virava “só acompanha”, saía da meta ou a meta ia para a lixeira enquanto ela estava sem internet.
- Sem internet, o app podia abrir a versão anterior.
- “1500.00” em “Outro valor” virava R$ 150.000.
- O resumo da tela inicial dizia “tudo guardado!” sem estar.
- Toque duplo num quadradinho marcava e desmarcava, e toque duplo no depósito avulso gravava duas vezes.
- O voltar do celular reabria “Nova meta” e deixava criar a mesma meta duas vezes.
- A planilha exportada não trazia os depósitos avulsos, e os centavos saíam num formato que o Excel lia errado.
- Os totais arredondavam os centavos dos depósitos avulsos.
- Quem foi removido de uma meta podia voltar pelo mesmo link de convite.
- Ao entrar por convite logo depois de confirmar o e-mail, a entrada era recusada.
- Avisos de entrada recusada agora dizem o motivo (uso único já usado, cancelado, vencido, meta cheia).
- E-mails: se o envio falhar, o app mostra o motivo; todos os avisos dizem o remetente e lembram de olhar o spam.
- Visual: cartões que saíam da tela no celular, números cortados no resumo, botões pequenos demais para o dedo, foco do teclado, contraste.
- Textos sem a palavra “Firebase” para quem usa o app, ponto de milhar nos números e pontuação.

## 3.7 (23/12/2026)

Esta versão junta tudo o que estava planejado da 3.3 à 3.7.

**Segurança e conta**
- Regras novas do Firestore, que conferem quem pode fazer o quê em cada meta e o formato dos dados.
- Entrar numa meta por convite exige e-mail confirmado, com botões para reenviar a confirmação e para avisar que já confirmou.
- Excluir conta nos Ajustes: apaga as metas só suas, passa as metas compartilhadas para outra pessoa, sai das outras e apaga o perfil, os convites e a conta.
- Página de privacidade e termos de uso, com link na tela de entrada e nos Ajustes.
- Código pronto para o App Check (falta só a chave).

**Controle da meta**
- Ajustar valor, data final, frequência e dia do depósito, mantendo os quadradinhos marcados.
- Depósito avulso, com observação, que entra no total.
- Histórico de depósitos, com filtro por pessoa nas metas compartilhadas.
- Comemoração quando a meta é concluída, selo “Concluída” e metas arquivadas.
- Lixeira: a meta excluída fica 30 dias e pode ser restaurada.
- Lembrete na agenda do celular, num arquivo que repete conforme a frequência.

**Grupos**
- Quanto cada pessoa guardou, com porcentagem e barra dividida por cores.
- Quem criou escolhe quem “Pode marcar” e quem “Só acompanha”.
- Cotas por pessoa, divididas igualmente ou ajustadas uma a uma.
- Lista dos convites ativos, com cancelar, e convite de uso único.
- Passar a meta para outra pessoa.

**Primeiros passos**
- Boas-vindas em três telas depois do cadastro.
- Modelos prontos de meta e sugestão de primeira meta na tela inicial vazia.
- Revisão de acessibilidade: nomes para leitor de tela, foco visível e contraste.

**Outros**
- O topo da meta passou a mostrar “Meta de R$ …”, sem o cadeado, porque agora a meta pode ser ajustada.
- Modo de testes com o Firebase Emulator (só em localhost, com `?emu=1`).

## 3.2 (25/11/2026)

- Nova frequência “Todo mês”: um depósito por mês, no dia escolhido (do dia 1 ao 28), como o dia do salário.
- A prévia mostra quantos quadradinhos a meta terá, a média por mês e a data do primeiro depósito.
- Nas metas mensais, a meta mostra quanto falta por mês e a data do próximo depósito, e o ritmo considera os depósitos já vencidos.
- Os cartões da tela inicial mostram “por mês” nas metas mensais.

## 3.1 (24/11/2026)

- Convite por link: quem criou a meta gera um link, que vale por 7 dias, e manda pelo WhatsApp ou copia. Quem abre o link entra na meta depois de entrar ou criar a conta.
- Pessoas na meta: lista de quem participa. Quem criou pode remover pessoas, e quem participa pode sair da meta.
- Avisos quando alguém entra ou sai de uma meta compartilhada.
- Tela de entrada nova: logo com os quadradinhos acendendo, nome Goals na fonte Unbounded e textos mais curtos.
- O nome Goals no topo mostra a conexão: verde quando está conectado, vermelho sem conexão e cinza enquanto conecta. Tocar nele mostra os detalhes.

## 3.0 (24/11/2026)

- Cadastro pelo próprio app: quem não tem conta toca em “Criar conta”, informa nome, e-mail e senha e recebe um link de confirmação.
- Cada pessoa vê só as próprias metas e as que forem compartilhadas com ela.
- Cada meta tem quem criou e quem participa. Só quem criou pode excluir a meta.
- As metas da versão 2.0 são trazidas automaticamente para quem já usava o app, com todas as marcações.
- Metas compartilhadas mostram com quem são, e o valor por dia é dividido entre quem participa.
- Perfil com nome, que aparece para quem participa da mesma meta.
- Restaurar uma cópia agora adiciona as metas como novas, sem apagar nada.
- Os textos passaram a falar com uma pessoa só.
- Regras novas no Firestore, publicadas pelo console do Firebase.

## 2.0 (24/11/2026)

- Nome Goals e várias metas, com o cálculo dos quadradinhos pelo valor, prazo e frequência.
- Painel de Ajustes com tema, ordem das metas, cópia de segurança, planilha dos depósitos e troca de senha.
- Sincronização em tempo real pelo Firebase, funcionando também sem internet.
- O app sempre abre a versão publicada mais recente.
