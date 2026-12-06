/**
 * 0.4.0: o Kovaaks libera junto com a virada das 06:00 (antes só às 19:00).
 * Tira o horário de liberar das tarefas já criadas.
 */
export const m0009_kovaaks_6h = `
UPDATE daily_quests SET unlock_at = NULL WHERE kind = 'kovaaks';
`;
