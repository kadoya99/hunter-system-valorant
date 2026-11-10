# ADR 0002 · SQLite no desktop por comandos Rust próprios, com conexão única

Data: 2026-11-06 · Status: aceito

## Contexto
Os repositórios do core fazem transações interativas: leem, calculam e escrevem dentro do mesmo `BEGIN ... COMMIT`, com várias chamadas assíncronas no meio. No Tauri, cada chamada é uma ida ao Rust pela IPC.

O `tauri-plugin-sql` usa um pool de conexões do sqlx. Com pool, o `BEGIN` pode ir para uma conexão e o `COMMIT` para outra, e a transação deixa de existir. Isso quebraria a garantia de "XP, AP e quest gravados juntos ou nada".

## Decisão
Três comandos próprios (`db_exec`, `db_run`, `db_all`) em `src-tauri/src/db.rs`, sobre **uma** conexão `rusqlite` dentro de um `Mutex`. O frontend serializa transações com `TxQueue` (`@hunter/db`), então só existe uma transação aberta por vez.

## Consequências
- O SQL dos repositórios é o mesmo do Node e do navegador.
- Os testes `cargo test` provam que `BEGIN`/`ROLLBACK` em chamadas separadas desfazem a escrita.
- Os comandos aceitam SQL vindo da interface. Só o código empacotado roda na janela (CSP `default-src 'self'`). Quando houver IA (Fase 7), ela nunca terá acesso a esses comandos: ela propõe ações ao core.
- Uma conexão só limita leituras paralelas. Para um app de uma pessoa isso não pesa.
- Para desenvolvimento no navegador existe um driver sql.js (WebAssembly) com dados temporários e aviso visível na tela.
