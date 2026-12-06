import type { DailyQuest } from "./daily.ts";
import { dailyAp, itemDone } from "./daily.ts";

/**
 * Lembretes da Daily Quest. A UI chama isto a cada minuto (inclusive com a
 * janela escondida na bandeja) e manda para o Windows o que vier.
 *
 * As missões valem até o reset das 06:00 do dia seguinte. Os avisos saem
 * 9h e 7h antes disso: 21:00 e 23:00.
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
  { slot: "21h", minutesBefore: 9 * 60, summon: false },
  { slot: "23h", minutesBefore: 7 * 60, summon: true },
] as const;

export function dueReminders(dailies: readonly DailyQuest[], now: Date, alreadySent: ReadonlySet<string>): Reminder[] {
  const out: Reminder[] = [];
  for (const d of dailies) {
    if (d.status !== "active" || d.kind === "penalty") continue;
    // Dia de teste não cobra: sem penalidade, sem aviso.
    if (!d.penalizable) continue;
    const deadline = Date.parse(d.deadlineAt);
    if (now.getTime() >= deadline) continue;

    // Só o slot mais recente que já passou: abrir o PC às 22:30 dá um aviso, não dois.
    const passed = REMINDER_SLOTS.filter((s) => now.getTime() >= deadline - s.minutesBefore * 60_000);
    const s = passed[passed.length - 1];
    if (!s) continue;
    const key = `${d.id}:${s.slot}`;
    if (alreadySent.has(key)) continue;

    const pending = d.items.filter((i) => !itemDone(i)).length;
    const name = d.kind === "kovaaks" ? "KOVAAKS" : "AQUECIMENTO";
    out.push({
      key,
      summon: s.summon,
      title: `${name} PENDENTE`,
      body: `${pending} de ${d.items.length} ${pending === 1 ? "item pendente" : "itens pendentes"}. O dia vira às ${hhmm(d.deadlineAt)}. Se virar sem concluir, perde ${dailyAp(d)} AP e 1 TP em cada atributo do que faltou.`,
    });
  }
  return out;
}

function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
}
