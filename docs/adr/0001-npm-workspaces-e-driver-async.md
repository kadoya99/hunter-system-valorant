# ADR 0001 · npm workspaces e driver SQLite assíncrono

Data: 2026-11-06 · Status: aceito

## Contexto
O documento de arquitetura previa pnpm. A máquina tem Node 24 e npm 12, sem pnpm. O SQLite precisa rodar em três lugares: testes (Node), desktop (Tauri) e Android (Expo).

## Decisão
1. Usar npm workspaces. Para dois ou três pacotes a diferença para pnpm é pequena, e evita instalar mais uma ferramenta.
2. Os repositórios falam com uma interface `SqlDriver` assíncrona. Cada plataforma fornece um driver:
   - Node: `node:sqlite` embutido no Node 22.5+, sem módulo nativo.
   - Tauri: plugin SQL (Fase 1.2).
   - Expo: `expo-sqlite` (Fase 8).
3. As migrações ficam em arquivos `.ts` que exportam a string SQL, para o mesmo arquivo ser empacotado pelo Vite, pelo Metro (Expo) e lido pelo Node.

## Consequências
- O SQL dos repositórios é escrito uma vez só.
- O driver Node serializa transações numa fila. Os outros drivers precisam garantir o mesmo.
- Se o projeto crescer para muitos pacotes, migrar para pnpm é trocar o arquivo de workspace; nada no código muda.
