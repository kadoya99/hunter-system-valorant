import { useState, type FormEvent } from "react";
import { ATTRIBUTES, DIFFICULTIES, QUEST_KINDS, type Attribute, type Difficulty, type NewQuestInput, type QuestKind } from "@hunter/core";
import { ATTRIBUTE_LABEL, DIFFICULTY_LABEL, KIND_LABEL } from "./labels.ts";

interface Props {
  busy: boolean;
  onCreate: (input: Omit<NewQuestInput, "playerId">) => Promise<boolean>;
}

/**
 * Captura rápida: só o nome é obrigatório. Os detalhes ficam escondidos
 * para não travar quem só quer anotar e seguir.
 */
export function QuickAdd({ busy, onCreate }: Props) {
  const [title, setTitle] = useState("");
  const [open, setOpen] = useState(false);
  const [attribute, setAttribute] = useState<Attribute>("MOVE");
  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const [kind, setKind] = useState<QuestKind>("side");
  const [est, setEst] = useState("");
  const [due, setDue] = useState("");
  const [steps, setSteps] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const ok = await onCreate({
      title,
      attribute,
      difficulty,
      kind,
      estMinutes: est ? Number(est) : null,
      dueAt: due ? new Date(due).toISOString() : null,
      steps: steps.split("\n"),
    });
    if (ok) {
      setTitle("");
      setSteps("");
      setEst("");
      setDue("");
    }
  }

  return (
    <form className="holo" onSubmit={submit}>
      <label className="tag" htmlFor="quick-title">Nova missão</label>
      <div className="mt-2 flex gap-2">
        <input
          id="quick-title"
          className="field"
          placeholder="Ex.: aprender 2 lineups de Sova na Ascent"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button className="btn" disabled={busy || !title.trim()}>
          Registrar
        </button>
      </div>
      <button type="button" className="mt-2 text-xs text-muted hover:text-holo2" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? "− menos detalhes" : "+ detalhes (atributo, dificuldade, etapas, prazo)"}
      </button>
      {open && (
        <div className="enter mt-3 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-muted">
            Atributo
            <select className="field" value={attribute} onChange={(e) => setAttribute(e.target.value as Attribute)}>
              {ATTRIBUTES.map((a) => (
                <option key={a} value={a}>{ATTRIBUTE_LABEL[a]}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted">
            Dificuldade
            <select className="field" value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)}>
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted">
            Tipo
            <select className="field" value={kind} onChange={(e) => setKind(e.target.value as QuestKind)}>
              {QUEST_KINDS.map((k) => (
                <option key={k} value={k}>{KIND_LABEL[k]}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted">
            Tempo estimado (min)
            <input className="field" type="number" min={1} value={est} onChange={(e) => setEst(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs text-muted sm:col-span-2">
            Prazo (opcional)
            <input className="field" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs text-muted sm:col-span-2">
            Etapas, uma por linha. A primeira deve ser fácil de começar.
            <textarea className="field min-h-20" value={steps} onChange={(e) => setSteps(e.target.value)} placeholder={"Ver o lineup no YouTube\nTreinar 10 min na custom\nUsar numa ranqueada"} />
          </label>
        </div>
      )}
    </form>
  );
}
