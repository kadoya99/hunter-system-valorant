import { dueReminders, type DailyQuest } from "@hunter/core";

const KEY = "hunter.remindersSent";

function loadSent(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

function saveSent(sent: Set<string>) {
  try {
    // Guarda só os últimos para não crescer para sempre.
    localStorage.setItem(KEY, JSON.stringify([...sent].slice(-50)));
  } catch {
    /* sem storage: no pior caso um aviso repete */
  }
}

const isTauri = () => "__TAURI_INTERNALS__" in window;

/**
 * Manda para o Windows os lembretes que venceram. A regra (quando avisar)
 * fica no core; aqui só entrega.
 */
export async function deliverReminders(dailies: (DailyQuest | null)[], now = new Date()): Promise<void> {
  const sent = loadSent();
  const due = dueReminders(dailies.filter((d): d is DailyQuest => d != null), now, sent);
  for (const r of due) {
    if (isTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("remind", { title: r.title, body: r.body, summon: r.summon });
    } else {
      console.info("[lembrete]", r.title, r.body);
    }
    sent.add(r.key);
  }
  if (due.length) saveSent(sent);
}
