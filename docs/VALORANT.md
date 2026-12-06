# Regras do Hunter System · Valorant

Todas as regras ficam em `packages/core`. A interface só mostra o que o core devolve.

## Atributos

10 atributos de 0 a 100 (`core/src/attributes.ts`). A linha de base entra no Despertar como evento `baseline` no livro-razão e não é sobrescrita depois.

| Atributo | Inicial |
|---|---:|
| Flick | 74 |
| Tracking | 78 |
| Movimentação | 68 |
| Reação | 76 |
| Crosshair Placement | 70 |
| Percepção | 83 |
| Game Sense | 75 |
| Utilitários | 70 |
| Trabalho em equipe | 76 |
| Mentalidade | 76 |

## Evolução (`core/src/progression/training.ts`)

- Missões e partidas dão **pontos de treino (TP)** só nos atributos trabalhados.
- O atributo sobe **+1** quando o TP acumulado paga o custo do próximo ponto: `15 × 1,05^(valor − 60)`, arredondado.
  - 68 → 69: 22 TP · 78 → 79: 36 TP · 90 → 91: 65 TP · 99 → 100: 101 TP
- No máximo **+1 por atributo por dia**. O que sobra fica guardado.
- Teto de 100. Nenhum ponto é distribuído ao acaso: cada +1 gera um evento com o motivo.

## Rank do System (`core/src/progression/ranks.ts`)

1. Média dos 10 atributos → rank calculado: E < 40 ≤ D < 55 ≤ C < 65 ≤ B < 72 ≤ A < 85 ≤ S.
2. Sem Radiant no Valorant: **−1 nível** (E é o piso).
3. Marcar "Cheguei ao Radiant" remove a penalidade. Desmarcar volta a aplicar.
4. Toda mudança fica em `rank_changes`, que o banco não deixa alterar.

Linha de base: média 74,6 → A calculado → **B** atual.

O rank do System não tem relação com o elo do Valorant. O elo é só exibido.

## Daily Quest (`core/src/daily/catalog.ts`)

Cadeia obrigatória, igual todo dia. Cada item só libera depois do anterior:

| Missão | Treino | Meta | Atributo | TP |
|---|---|---:|---|---:|
| 1 | Drones no Range | 10 min | Tracking | 4 |
| 2 | Bots com Vandal | 5 min | Flick | 2 |
| 2 | Bots com Guardian | 3 min | Crosshair | 2 |
| 2 | Bots com Sheriff | 2 min | Flick | 1 |
| 3 | Bots no difícil com Sheriff | 60 bots | Reação | 3 |

Concluir tudo: 110 XP, 28 AP e +2 TP em Mentalidade (consistência). Na tela o aquecimento é **verde**.

## Reset às 06:00 (`DAY_RESET_MINUTES` e `deadlineFor` em `daily.ts`)

Desde a 0.4.0 o dia do jogo vira às **06:00** para todo mundo. As missões obrigatórias (aquecimento e Kovaaks) não têm horário limite dentro do dia: valem até as 06:00 do dia seguinte. Completar às 05:59 conta para o dia anterior; às 06:00 o dia vira e o que estiver incompleto fica como não concluído.

O Despertar não pergunta mais o horário de acordar, e a ativação do treino não pergunta mais a hora de dormir. Lembretes no Windows: 21:00 e 23:00 (`reminders.ts`), se ainda houver missão pendente.

## Kovaaks (`core/src/daily/catalog.ts`, `buildKovaaks` em `daily.ts`)

Tarefa obrigatória, uma por dia, separada do aquecimento. Libera junto com a virada do dia, às **06:00**, e vale até as 06:00 do dia seguinte (até a 0.3.1 só liberava às 19:00). Na tela é **amarela**.

O treino muda todo dia num ciclo de 4, ancorado em 21/11/2026 = dia 1 (`kovaaksFor`):

| Dia do ciclo | Treino | Meta | Atributo | TP |
|---:|---|---:|---|---:|
| 1 | Tracking | 15 min | Tracking | 3 |
| 2 | Flick Tracking | 15 min | Flick | 3 |
| 3 | Flick and Spray | 15 min | Crosshair | 3 |
| 4 | Spray | 15 min | Tracking | 3 |

20/11/2026 foi o dia 4 (Spray). Os dias 1 a 3 desse ciclo (17, 18 e 19/11) ele já tinha feito antes do app: entram como concluídos só para a sequência (`KOVAAKS_DONE_BEFORE_APP`), sem XP, AP ou TP. Concluir: 40 XP e 10 AP. O primeiro Kovaaks de cada instalação não desconta nada (chegou no meio do dia).

## Não concluiu (`planFailureEvents` em `daily.ts`)

A Penalty Zone saiu na 0.3.0. Agora, quando o dia vira às 06:00 com a missão incompleta:

- perde o AP que a missão daria: **28 AP** no aquecimento, **10 AP** no Kovaaks;
- perde **1 TP** em cada atributo dos itens que ficaram sem concluir (atributo repetido conta uma vez; item feito não desconta).

Nada fica negativo: o desconto para no saldo que existe, e o atributo em si nunca desce. Cada desconto vira evento no livro-razão com o motivo e aparece no Histórico em vermelho. Dia em que o app nem abriu conta como não concluído. "Não consigo jogar hoje" encerra o aquecimento e o Kovaaks do dia sem desconto e sem recompensa. Sumir 3+ dias ativa o Return Protocol: nada é descontado.

A migração `0007_kovaaks` encerra a penalidade e a Penalty Quest que estivessem abertas. A loja não trava mais por penalidade.

## Sequência de dias (`streakOf` / `streakView` em `daily.ts`)

Como no Hunter System original, com duas sequências separadas: aquecimento (verde) e Kovaaks (amarelo).

- Concluído soma 1. Dia de recuperação não soma nem quebra. Não concluído ou dia sem missão quebra.
- A missão de hoje ainda aberta não quebra.
- Sequência quebrada aparece em **vermelho**, e o calendário de 28 dias marca de vermelho cada dia não concluído.

## Missões semanais e desafios especiais (`core/src/quests/valorantQuests.ts`)

- Toda segunda: 3 semanais, uma para cada um dos 3 atributos mais baixos. Vencem no domingo sem penalidade.
- Um desafio especial aberto por vez, para o atributo mais baixo. Nível 1 libera no Level 1, nível 2 no Level 10 e nível 3 no Level 25.
- Recompensa por dificuldade: XP (10 a 150), AP (25% do XP) e TP (1 a 10 no principal, metade no secundário).

## Partidas (`core/src/matches/match.ts`)

Lançadas à mão. Campo em branco fica vazio e não conta. 15 XP por partida (5 no deathmatch).

| Critério | Treino |
|---|---|
| HS% ≥ 30 (≥ 22) | Crosshair +3 (+1) |
| K/D ≥ 1,30 | Flick +2, Reação +1 |
| ACS ≥ 250 | Game Sense +2 |
| ADR ≥ 160 | Tracking +1 |
| 7+ assistências | Trabalho em equipe +2, Utilitários +1 |
| 4+ first bloods | Movimentação +1 |
| Clutch | Mentalidade +2 cada (máx. 3) |
| Derrota com K/D ≥ 1 | Mentalidade +1 |
| Deathmatch | só HS% ≥ 30: Crosshair +1 |

O resumo mostra vitórias, K/D, ACS, HS%, ADR e a variação do ACS (consistência) das últimas 20 partidas.

## XP, level e conquistas

- Curva de level de 1 a 100 igual à do Hunter System original. Teto diário suave de 400 XP (o que passa rende metade).
- 17 conquistas (`core/src/progression/achievements.ts`), checadas a partir dos dados: Dailies concluídas, partidas lançadas, semanais, especiais, atributo em 85/90/100, level, rank e Radiant.

## Banco

Migrações 0001–0003 vêm do Hunter System original sem alteração. A `0006_only_competitive` apaga as partidas não competitivas que a 0.2.0 importou. A `0007_kovaaks` aceita o tipo `kovaaks` em `daily_quests`, cria a coluna `unlock_at` e encerra a Penalty Zone que estivesse aberta. A `0008_reset_6h` muda a virada de quem já tinha instalado para 06:00; o prazo das missões ainda abertas é corrigido pelo core no primeiro sync. A `0009_kovaaks_6h` tira o horário das 19:00 do Kovaaks já criado. A `0004_valorant` reconstrói as tabelas que tinham a lista antiga de atributos e cria `rank_changes`, `matches` e `achievements`. O app usa o identificador `com.hunter.valorant`, então nunca abre o banco do app original.

## Importação automática (HenrikDev API)

Aba **Partidas → Importar do Valorant** (`core/src/matches/henrik.ts`).

- Usa a HenrikDev API, que é não oficial (a Riot e o Tracker.gg não liberam API pública para apps assim). A chave é grátis: Discord da HenrikDev, canal `#get-a-key`, opção básica de VALORANT.
- Riot ID (`Nick#TAG`), região e chave ficam salvos só no banco do PC. A chave nunca volta para a tela nem vai para o GitHub. No app instalado o pedido sai pelo Rust e só para `https://api.henrikdev.xyz/valorant/`.
- Puxa só as últimas 10 partidas do **Competitivo** (o pedido já vai com `mode=competitive` e o app descarta qualquer outro modo que venha). A mesma partida nunca entra duas vezes (índice único no banco).
- Vem da API: mapa, agente, resultado, K/D/A, rounds, ACS (score ÷ rounds), ADR (dano ÷ rounds), HS% (cabeça ÷ tiros acertados), first bloods (primeira kill de cada round). Clutch não vem e fica em branco.
- Cada partida importada passa pela mesma avaliação das partidas lançadas à mão.

## Evolução nas partidas e trava de rank (`core/src/matches/progress.ts`)

- Compara as últimas N partidas com as N anteriores (N = até 10; precisa de pelo menos 6 partidas sem contar deathmatch).
- Métricas: K/D (variação mínima 0,05), HS% (1 ponto), ACS (10), ADR (8). Mais métricas piorando que melhorando = **piorou**; o contrário = **melhorou**; empate = **estável**.
- **Trava de rank** (ligada por padrão): quando os atributos já dão um rank maior, ele só sobe se houver pelo menos 10 partidas registradas e a comparação não for "piorou". Enquanto isso o rank fica segurado e o motivo aparece na tela. Despertar e Radiant não passam pela trava. Dá para desligar na aba Partidas.
