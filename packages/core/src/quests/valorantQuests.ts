import { weakestAttributes, type Attribute, type AttributeMap } from "../attributes.ts";
import type { Difficulty } from "../progression/rewards.ts";

/**
 * Missões semanais e desafios especiais gerados pelo System.
 * O System escolhe sempre pelos atributos mais baixos do jogador.
 */
export interface QuestTemplate {
  code: string;
  attribute: Attribute;
  secondary: Attribute | null;
  title: string;
  description: string;
  difficulty: Difficulty;
  /** Objetivo mensurável, quebrado em etapas que ele marca. */
  steps: string[];
}

export const WEEKLY_TEMPLATES: QuestTemplate[] = [
  {
    code: "w_move_strafe", attribute: "MOVE", secondary: "REACT", difficulty: "medium",
    title: "Counter-strafe limpo", description: "No Range, strafe A-D e atire só parado. Conte apenas os tiros com o boneco parado.",
    steps: ["Sessão 1: 10 min de counter-strafe", "Sessão 2: 10 min de counter-strafe", "Sessão 3: 10 min de counter-strafe"],
  },
  {
    code: "w_move_peeks", attribute: "MOVE", secondary: "SENSE", difficulty: "medium",
    title: "Peeks na custom", description: "Custom com um amigo ou bots: wide, shoulder e jiggle peek no mesmo ângulo.",
    steps: ["15 min de shoulder e jiggle peek", "15 min de wide peek com counter-strafe", "Usar os 3 peeks numa ranqueada e anotar qual funcionou"],
  },
  {
    code: "w_xhair_height", attribute: "XHAIR", secondary: "PERC", difficulty: "medium",
    title: "Altura da mira", description: "Custom sozinho: ande pelo mapa com a mira na altura da cabeça em todos os ângulos.",
    steps: ["Passada completa no Ataque de um mapa", "Passada completa na Defesa do mesmo mapa", "Rever 1 VOD procurando mira no chão"],
  },
  {
    code: "w_xhair_prefire", attribute: "XHAIR", secondary: "FLICK", difficulty: "medium",
    title: "Pré-aim e pré-fire", description: "Escolha um mapa e treine os 10 ângulos mais comuns de entrada num site.",
    steps: ["Listar os 10 ângulos do site A", "Treinar pré-aim neles por 15 min", "Listar e treinar os 10 do site B"],
  },
  {
    code: "w_util_lineups", attribute: "UTIL", secondary: "SENSE", difficulty: "medium",
    title: "3 lineups novos", description: "Aprenda 3 lineups ou setups do seu agente principal e use numa partida.",
    steps: ["Lineup 1 aprendido na custom", "Lineup 2 aprendido na custom", "Lineup 3 aprendido na custom", "Usado numa ranqueada"],
  },
  {
    code: "w_util_combo", attribute: "UTIL", secondary: "TEAM", difficulty: "easy",
    title: "Combo de time", description: "Combine com o duo um combo de utilitário (flash + entrada, smoke + molly) e execute.",
    steps: ["Combinar o combo", "Executar 3 vezes em partidas"],
  },
  {
    code: "w_flick_switch", attribute: "FLICK", secondary: "REACT", difficulty: "medium",
    title: "Troca de alvo", description: "Aim trainer ou Range com bots em várias posições, só Vandal, foco em trocar de alvo rápido.",
    steps: ["Sessão 1: 15 min", "Sessão 2: 15 min", "Sessão 3: 15 min"],
  },
  {
    code: "w_track_spray", attribute: "TRACK", secondary: null, difficulty: "medium",
    title: "Controle de spray", description: "Spray de 10+ balas na parede do Range até o padrão ficar no alvo.",
    steps: ["Vandal: 10 min", "Phantom: 10 min", "Spray transfer entre 2 bots: 10 min"],
  },
  {
    code: "w_react_dm", attribute: "REACT", secondary: "FLICK", difficulty: "medium",
    title: "Deathmatch de reação", description: "3 deathmatches segurando ângulo em vez de correr atrás.",
    steps: ["Deathmatch 1", "Deathmatch 2", "Deathmatch 3"],
  },
  {
    code: "w_perc_minimap", attribute: "PERC", secondary: "SENSE", difficulty: "easy",
    title: "Olho no minimapa", description: "Numa ranqueada, olhe o minimapa a cada kill feed e fale em voz alta onde estão os inimigos.",
    steps: ["Partida 1 com leitura de minimapa", "Partida 2 com leitura de minimapa"],
  },
  {
    code: "w_sense_vod", attribute: "SENSE", secondary: "PERC", difficulty: "medium",
    title: "Revisar VOD", description: "Assista uma derrota sua e anote 3 rounds perdidos por decisão (economia, rotação, posição).",
    steps: ["Gravar ou baixar a partida", "Anotar 3 erros de decisão", "Escolher 1 para corrigir na próxima partida"],
  },
  {
    code: "w_team_comms", attribute: "TEAM", secondary: "PERC", difficulty: "easy",
    title: "Call-outs completos", description: "Em 2 partidas, dê call de toda kill e todo inimigo visto (quantos, onde, vida).",
    steps: ["Partida 1 com call completo", "Partida 2 com call completo"],
  },
  {
    code: "w_mind_session", attribute: "MIND", secondary: "TEAM", difficulty: "easy",
    title: "Sessão sem tilt", description: "Pare de jogar ranqueada depois de 2 derrotas seguidas. Respire e anote o que sentiu.",
    steps: ["Sessão 1 cumprindo a regra", "Sessão 2 cumprindo a regra", "Sessão 3 cumprindo a regra"],
  },
];

/** Desafios especiais em 3 níveis. O nível libera com o Level do jogador. */
export interface SpecialTemplate extends QuestTemplate {
  tier: 1 | 2 | 3;
}

export const SPECIAL_TIER_LEVEL: Record<1 | 2 | 3, number> = { 1: 1, 2: 10, 3: 25 };

export const SPECIAL_TEMPLATES: SpecialTemplate[] = [
  { tier: 1, code: "s_move_1", attribute: "MOVE", secondary: "XHAIR", difficulty: "hard",
    title: "Desafio: só Sheriff parado", description: "1 deathmatch inteiro de Sheriff, atirando só com o boneco parado.",
    steps: ["Deathmatch concluído com Sheriff"] },
  { tier: 1, code: "s_xhair_1", attribute: "XHAIR", secondary: "FLICK", difficulty: "hard",
    title: "Desafio: 25% de HS", description: "Ranqueada com 25% ou mais de headshot. Lance a partida para comprovar.",
    steps: ["Partida com HS% ≥ 25 lançada no System"] },
  { tier: 1, code: "s_util_1", attribute: "UTIL", secondary: "TEAM", difficulty: "hard",
    title: "Desafio: utilitário que mata", description: "Uma partida com 3 rounds em que seu utilitário gerou kill ou assistência.",
    steps: ["Round 1", "Round 2", "Round 3"] },
  { tier: 2, code: "s_move_2", attribute: "MOVE", secondary: "MIND", difficulty: "hard",
    title: "Desafio: entrada limpa", description: "Ganhe 5 first bloods numa partida usando wide ou jiggle peek.",
    steps: ["Partida com 5 first bloods lançada no System"] },
  { tier: 2, code: "s_xhair_2", attribute: "XHAIR", secondary: "PERC", difficulty: "hard",
    title: "Desafio: 30% de HS", description: "Ranqueada com 30% ou mais de headshot.",
    steps: ["Partida com HS% ≥ 30 lançada no System"] },
  { tier: 2, code: "s_util_2", attribute: "UTIL", secondary: "SENSE", difficulty: "hard",
    title: "Desafio: ultimate decisiva", description: "Use a ultimate em 3 rounds e ganhe pelo menos 2 deles.",
    steps: ["Ult 1", "Ult 2", "Ult 3", "Ganhou 2 desses rounds"] },
  { tier: 2, code: "s_sense_2", attribute: "SENSE", secondary: "MIND", difficulty: "hard",
    title: "Desafio: economia certa", description: "Uma partida inteira sem force buy fora de combinado com o time.",
    steps: ["Partida concluída sem force buy por conta própria"] },
  { tier: 3, code: "s_mind_3", attribute: "MIND", secondary: "TEAM", difficulty: "extreme",
    title: "Desafio: clutch 1v2", description: "Vença um clutch 1v2 ou maior numa ranqueada.",
    steps: ["Clutch lançado no System"] },
  { tier: 3, code: "s_move_3", attribute: "MOVE", secondary: "FLICK", difficulty: "extreme",
    title: "Desafio: 4 kills num round", description: "Faça um 4k numa ranqueada.",
    steps: ["4k feito"] },
  { tier: 3, code: "s_xhair_3", attribute: "XHAIR", secondary: "REACT", difficulty: "extreme",
    title: "Desafio: 35% de HS em 3 partidas", description: "Três ranqueadas seguidas com 35% ou mais de headshot.",
    steps: ["Partida 1", "Partida 2", "Partida 3"] },
];

/** Quantas semanais por semana. */
export const WEEKLY_COUNT = 3;

/**
 * Escolhe as semanais: uma para cada um dos atributos mais baixos.
 * Se faltar modelo para um atributo, passa para o próximo mais baixo.
 */
export function pickWeekly(stats: AttributeMap, weekStart: string): QuestTemplate[] {
  const out: QuestTemplate[] = [];
  const used = new Set<string>();
  for (const attr of weakestAttributes(stats)) {
    const pool = WEEKLY_TEMPLATES.filter((t) => t.attribute === attr && !used.has(t.code));
    if (pool.length === 0) continue;
    const pick = pool[hash(weekStart + attr) % pool.length]!;
    out.push(pick);
    used.add(pick.code);
    if (out.length === WEEKLY_COUNT) break;
  }
  return out;
}

/** Desafio especial do maior nível liberado, para o atributo mais baixo que tenha modelo. */
export function pickSpecial(stats: AttributeMap, level: number, doneCodes: ReadonlySet<string>): SpecialTemplate | null {
  const tier = level >= SPECIAL_TIER_LEVEL[3] ? 3 : level >= SPECIAL_TIER_LEVEL[2] ? 2 : 1;
  for (const attr of weakestAttributes(stats)) {
    for (let t = tier; t >= 1; t--) {
      const pick = SPECIAL_TEMPLATES.find((s) => s.attribute === attr && s.tier === t && !doneCodes.has(s.code));
      if (pick) return pick;
    }
  }
  return SPECIAL_TEMPLATES.find((s) => s.tier <= tier && !doneCodes.has(s.code)) ?? null;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
