/**
 * A importação passou a trazer só o Competitivo (0.2.1).
 * Remove as partidas de outros modos que a 0.2.0 já tinha importado.
 * Partidas lançadas à mão não são tocadas. O XP e o treino que elas deram
 * continuam no livro-razão, que é imutável.
 */
export const m0006_only_competitive = `
DELETE FROM matches WHERE source = 'henrik' AND mode <> 'competitive';
`;
