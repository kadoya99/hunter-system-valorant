/**
 * 0.4.0: o dia vira às 06:00 para todo mundo e as missões obrigatórias valem
 * até esse reset. Quem já instalou tinha o horário de acordar salvo; passa a 06:00.
 * O prazo das missões ainda abertas é corrigido pelo core no próximo sync.
 */
export const m0008_reset_6h = `
UPDATE player SET day_boundary_minutes = 360;
`;
