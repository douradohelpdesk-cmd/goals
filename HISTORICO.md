# Histórico de versões do Goals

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
