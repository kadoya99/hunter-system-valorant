# Hunter System · Valorant

App de Windows que transforma o meu treino de Valorant em atributos, missões diárias, XP e rank, no estilo do System de Solo Leveling. Comecei fazendo pra mim e depois adaptei pro meu irmão. Feito com Tauri, React e TypeScript. Importa partidas pela API da HenrikDev.

## Como foi feito
O código foi escrito com Claude Code. Eu decidi o que o app tinha que fazer, escolhi a stack, aprovei e reprovei o visual, criei a conta do meu irmão na HenrikDev API, peguei a chave grátis no Discord deles e coloquei no campo de chave do app, testei e corrigi. Foram 7 atualizações até a versão atual (09/11 a 06/12/2026).

Regras do jogo em [`docs/VALORANT.md`](docs/VALORANT.md).

## O que tem
- **10 atributos de 0 a 100** (Flick, Tracking, Movimentação, Reação, Crosshair Placement, Percepção, Game Sense, Utilitários, Trabalho em equipe, Mentalidade). Começam na linha de base informada no Despertar.
- **Rank do System (E → S)** pela média dos atributos, com **−1 enquanto não for Radiant**.
- **Daily Quest obrigatória em cadeia**: drones 10 min → bots (Vandal 5, Guardian 3, Sheriff 2) → 60 bots no difícil de Sheriff. Cada item só libera depois do anterior. Prazo na hora de dormir; se falhar, Penalty Zone.
- **Missões semanais e desafios especiais** gerados para os atributos mais baixos.
- **Partidas lançadas à mão ou importadas** pela HenrikDev API (K/D/A, ACS, HS%, ADR, first bloods). Campo vazio não conta.
- **Comparação das últimas partidas** com as anteriores e **trava de rank**: o rank só sobe se as partidas não pioraram.
- **Evolução gradual**: missões e partidas dão pontos de treino (TP) no atributo trabalhado. O +1 só acontece quando o treino paga o custo, que cresce perto do 100. No máximo +1 por atributo por dia.
- **Histórico** de toda mudança de atributo e de rank, com o motivo. Conquistas, loja de recompensas com AP, ícone na bandeja, início com o Windows e lembretes antes do prazo.

## Instalar e rodar

Pré-requisitos:
- Node 22.5+ (testado no 24)
- Rust (rustup) e Visual Studio Build Tools com "Desenvolvimento para desktop com C++"

```bash
npm install          # instala dependências
npm run desktop      # abre o app em modo desenvolvimento
npm test             # testes do core e do banco
npm run typecheck    # checagem de tipos
```

Gerar o instalador (`.exe`, sem precisar de administrador):

```bash
npm run tauri build -w @hunter/desktop
```

O instalador sai em `apps/desktop/src-tauri/target/release/bundle/nsis/`.

Interface no navegador, sem Tauri (dados temporários, só para testar a tela): `npm run dev -w @hunter/desktop` e abrir http://localhost:1420.

## Pacotes
- `packages/core`: regras do jogo. Não importa React, Tauri nem banco.
- `packages/db`: migrações SQLite e repositórios.
- `apps/desktop`: app Windows. `src/` é a interface, `src-tauri/` é o lado Rust.

## Dados
O banco fica em `%APPDATA%\com.hunter.valorant\hunter.db`. XP, AP, treino e atributos ficam num livro-razão que o banco não deixa alterar nem apagar.

Baseado no Hunter System (app de evolução pessoal). Valorant é marca da Riot Games; este projeto não tem ligação com a Riot.

## O que aprendi
**Encapsulamento.** As regras do jogo ficam isoladas no `packages/core`, na classe `HunterSystem`. A tela em React só chama esse pacote. O banco fica atrás de uma interface (`SqlDriver`). A tela chama o Rust pelo Tauri, e é o Rust que grava no banco e faz a chamada à HenrikDev API, aceitando só o endereço dela.

**XP.** Uma curva de nível (`levelFromTotalXp` converte o XP total em nível), o XP de cada partida (`matchXp`) e a versão das regras gravada em cada evento.

**Estrutura.** Três partes: `core` (regras), `desktop` (telas) e `src-tauri` (Rust e banco).
