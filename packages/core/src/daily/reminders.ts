import type { DailyQuest } from "./daily.ts";
import { itemDone } from "./daily.ts";

/**
 * Lembretes da Daily Quest. A UI chama isto a cada minuto (inclusive com a
 * janela escondida na bandeja) e manda para o Windows o que vier.
 *
 * Os horários são relativos ao prazo, então mudam junto se ele mudar a hora
 * de dormir. Com prazo às 23:00: 20:00 e 22:00.
 */
export interface Reminder {
  /** Chave estável: o mesmo lembrete nunca dispara duas vezes. */
  key: string;
  title: string;
  body: string;
  /** Traz a janela para a frente (último aviso). */
  summon: boolean;
}

export const REMINDER_SLOTS = [
  { slot: "3h", minutesBefore: 180, summon: false },
  { slot: "1h", minutesBefore: 60, summon: true },
] as const;

export function dueReminders(dailies: readonly DailyQuest[], now: Date, alreadySent: ReadonlySet<string>): Reminder[] {
  const out: Reminder[] = [];
  for (const d of dailies) {
    if (d.status !== "active") continue;
    // Dia de teste não cobra: sem penalidade, sem aviso.
    if (d.kind === "daily" && !d.penalizable) continue;
    const deadline = Date.parse(d.deadlineAt);
    if (now.getTime() >= deadline) continue;

    // Só o slot mais recente que já passou: abrir o PC às 22:30 dá um aviso, não dois.
    const passed = REMINDER_SLOTS.filter((s) => now.getTime() >= deadline - s.minutesBefore * 60_000);
    const s = passed[passed.length - 1];
    if (!s) continue;
    const key = `${d.id}:${s.slot}`;
    if (alreadySent.has(key)) continue;

    const pending = d.items.filter((i) => !itemDone(i)).length;
    const hours = s.minutesBefore / 60;
    const penalty = d.kind === "penalty";
    out.push({
      key,
      summon: s.summon,
      title: penalty ? "PENALTY QUEST ATIVA" : `DAILY QUEST · faltam ${hours}h`,
      body: penalty
        ? `${pending} ${pending === 1 ? "item pendente" : "itens pendentes"}. A penalidade continua até você concluir.`
        : `${pending} de ${d.items.length} ${pending === 1 ? "item pendente" : "itens pendentes"}. Prazo às ${hhmm(d.deadlineAt)}. Falhar ativa a Penalty Zone.`,
    });
  }
  return out;
}

function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
}
