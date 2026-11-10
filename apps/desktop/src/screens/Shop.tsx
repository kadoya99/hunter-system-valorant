import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  RANKS,
  uuidGenerator,
  type HunterSystem,
  type NewRewardInput,
  type Rank,
  type RewardTier,
  type RewardTransaction,
  type ShopItem,
  type ShopView,
} from "@hunter/core";
import { errorMessage } from "../components/errors.ts";
import type { Flash } from "../components/RewardFlash.tsx";

interface Props {
  system: HunterSystem;
  playerId: string;
  show: (f: Omit<Flash, "id">) => void;
  /** Avisa o Dashboard que o saldo mudou. */
  onChanged: () => void;
}

const TIER_LABEL: Record<RewardTier, string> = { small: "SMALL", mid: "MID", premium: "PREMIUM" };
const TIER_STYLE: Record<RewardTier, { background: string; color: string }> = {
  small: { background: "rgba(54,211,153,.15)", color: "var(--color-ok)" },
  mid: { background: "rgba(255,70,85,.18)", color: "var(--color-holo2)" },
  premium: { background: "rgba(244,201,93,.15)", color: "var(--color-gold)" },
};
const TX_LABEL: Record<RewardTransaction["status"], string> = {
  purchased: "Disponível", redeemed: "Usada", expired: "Venceu", refunded: "Estornada",
};

const fmtAp = (n: number) => `${n.toLocaleString("pt-BR")} AP`;
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function daysText(d: number | null): string {
  if (d === null) return "";
  if (d <= 1) return "cerca de 1 dia";
  if (d < 14) return `cerca de ${d} dias`;
  if (d < 60) return `cerca de ${Math.round(d / 7)} semanas`;
  return `cerca de ${Math.round(d / 30)} meses`;
}

/** Reward Shop. Toda regra vem do core em `getShop`; aqui só desenha e chama. */
export function Shop({ system, playerId, show, onChanged }: Props) {
  const [shop, setShop] = useState<ShopView | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<string>("all");
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => setShop(await system.getShop(playerId)), [system, playerId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function act<T>(fn: () => Promise<T>): Promise<T | undefined> {
    if (busy) return undefined;
    setBusy(true);
    try {
      const r = await fn();
      await load();
      onChanged();
      return r;
    } catch (err) {
      show({ kind: "error", title: "AÇÃO RECUSADA", lines: [errorMessage(err)] });
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  if (!shop) return <div className="tag">[ Abrindo a loja ]</div>;

  const items = shop.items.filter((i) => filter === "all" || i.reward.categoryId === filter);
  const catName = new Map(shop.categories.map((c) => [c.id, c.name]));

  return (
    <div className="grid gap-4">
      <section className="holo enter">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap gap-7">
            <div>
              <div className="tag">Saldo</div>
              <div className="display text-3xl font-bold text-gold">{fmtAp(shop.balance)}</div>
            </div>
            <div>
              <div className="tag">Ganho semanal</div>
              <div className="display text-3xl font-bold">{fmtAp(shop.economy.apPerWeek)}</div>
              {shop.economy.estimated && <div className="text-[11px] text-muted">estimativa até ter 4 semanas de histórico</div>}
            </div>
          </div>
          <button className="btn btn-primary" onClick={() => setAdding((v) => !v)}>
            {adding ? "Fechar" : "+ Nova recompensa"}
          </button>
        </div>

        {shop.lock.reason && (
          <p className="mt-3 rounded border px-3 py-2 text-sm text-danger" style={{ borderColor: "rgba(255,138,61,.45)" }}>
            ⚠ {shop.lock.reason}
            {shop.lock.suspendedUntil && ` Volta em ${fmtDate(shop.lock.suspendedUntil)}.`}
          </p>
        )}
        {shop.inflation && (
          <p className="mt-3 text-sm text-gold">Você está juntando AP sem gastar. Recompensa existe para ser usada.</p>
        )}

        <div className="mt-4 flex flex-wrap gap-1.5">
          {[{ id: "all", name: "Todas" }, ...shop.categories].map((c) => (
            <button key={c.id} onClick={() => setFilter(c.id)}
              className="rounded-full border px-3 py-1 text-xs"
              style={filter === c.id ? { color: "var(--color-holo2)", borderColor: "var(--color-holo2)" } : { color: "var(--color-muted)", borderColor: "var(--line)" }}>
              {c.name}
            </button>
          ))}
        </div>
      </section>

      {adding && (
        <NewRewardForm shop={shop} busy={busy}
          onSubmit={async (input) => {
            const r = await act(() => system.createReward(playerId, input));
            if (r) {
              setAdding(false);
              show({ kind: "reward", title: "RECOMPENSA CADASTRADA", lines: [`${r.name} · ${fmtAp(r.costAp)}`] });
            }
          }} />
      )}

      {items.length === 0 ? (
        <section className="holo text-sm text-muted">
          {shop.items.length === 0
            ? "A loja está vazia. Cadastre as recompensas que você quer ganhar: o que vale pouco fica no SMALL, o que vale muito no PREMIUM."
            : "Nada nesta categoria."}
        </section>
      ) : (
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))" }}>
          {items.map((it) => (
            <RewardCard key={it.reward.id} item={it} category={catName.get(it.reward.categoryId) ?? ""} busy={busy}
              onBuy={async (requestId) => {
                const r = await act(() => system.purchaseReward(playerId, it.reward.id, requestId));
                if (r?.status === "purchased") show({ kind: "reward", title: "RECOMPENSA ADQUIRIDA", lines: [it.reward.name, `-${fmtAp(it.reward.costAp)}`] });
                return r !== undefined;
              }}
              onArchive={() => void act(() => system.archiveReward(it.reward.id))} />
          ))}
        </div>
      )}

      <History txs={shop.transactions} busy={busy}
        onRedeem={(id) => void act(() => system.redeemPurchase(id))}
        onRefund={(id) => void act(() => system.refundPurchase(id))} />
    </div>
  );
}

function RewardCard({ item, category, busy, onBuy, onArchive }: {
  item: ShopItem; category: string; busy: boolean;
  onBuy: (requestId: string) => Promise<boolean>; onArchive: () => void;
}) {
  const { reward: r, check } = item;
  // O id da compra nasce ao abrir a confirmação: dois cliques no "Confirmar" mandam o mesmo id.
  const [requestId, setRequestId] = useState<string | null>(null);
  const details = [
    r.validHours && `vale por ${r.validHours}h depois da compra`,
    r.stock !== null && `estoque: ${r.stock}`,
    r.cooldownHours && `recarga de ${r.cooldownHours}h`,
    r.gamingUnlockMinutes && `${r.gamingUnlockMinutes} min de jogo`,
    r.minRank !== "E" && `rank ${r.minRank}+`,
  ].filter(Boolean) as string[];

  return (
    <article className="holo enter flex flex-col" style={check.ok ? undefined : { opacity: 0.6 }}>
      <div className="flex items-center justify-between gap-2">
        <span className="display rounded-sm px-1.5 py-0.5 text-[10px] font-semibold tracking-[0.14em]" style={TIER_STYLE[r.tier]}>{TIER_LABEL[r.tier]}</span>
        <span className="text-[11px] text-muted">{category}</span>
      </div>
      <h3 className="display mt-2 text-lg font-bold tracking-wide">{r.name}</h3>
      {r.description && <p className="text-xs text-muted">{r.description}</p>}
      {details.length > 0 && <p className="mt-1 text-[11px] text-muted">{details.join(" · ")}</p>}
      <div className="display mt-3 text-2xl font-bold text-gold">{fmtAp(r.costAp)}</div>
      {!check.ok && (
        <p className="text-xs text-muted">
          {check.message}
          {check.blocks[0] === "insufficient_ap" && item.daysToAfford ? ` · ${daysText(item.daysToAfford)}` : ""}
          {check.cooldownEndsAt && ` (até ${fmtDate(check.cooldownEndsAt)})`}
        </p>
      )}
      {item.tooExpensive && <p className="text-[11px] text-gold">Preço bem acima do tier: vai demorar para chegar lá.</p>}

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
        {requestId === null ? (
          <button className="btn" disabled={busy || !check.ok} onClick={() => setRequestId(uuidGenerator.next())}>
            {check.ok ? "Comprar" : check.blocks[0] === "insufficient_ap" ? "Saldo insuficiente" : "Bloqueado"}
          </button>
        ) : (
          <>
            <button className="btn btn-primary" disabled={busy}
              onClick={async () => { if (await onBuy(requestId)) setRequestId(null); }}>
              Confirmar -{r.costAp}
            </button>
            <button className="text-xs text-muted" onClick={() => setRequestId(null)}>cancelar</button>
          </>
        )}
        <button className="ml-auto text-[11px] text-muted hover:text-holo2" disabled={busy} onClick={onArchive} title="Tira da loja. O histórico fica.">
          arquivar
        </button>
      </div>
    </article>
  );
}

function NewRewardForm({ shop, busy, onSubmit }: { shop: ShopView; busy: boolean; onSubmit: (i: NewRewardInput) => void }) {
  const firstCat = shop.categories[0]?.id ?? "";
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState(firstCat);
  const [tier, setTier] = useState<RewardTier>("small");
  const [cost, setCost] = useState(String(shop.suggested.small));
  const [costTouched, setCostTouched] = useState(false);
  const [more, setMore] = useState(false);
  const [validHours, setValidHours] = useState("");
  const [stock, setStock] = useState("");
  const [cooldown, setCooldown] = useState("");
  const [gaming, setGaming] = useState("");
  const [minRank, setMinRank] = useState<Rank>("E");
  const isGaming = shop.categories.find((c) => c.id === categoryId)?.kind === "gaming";

  const num = (v: string) => (v.trim() ? Number(v) : null);

  function pickTier(t: RewardTier) {
    setTier(t);
    if (!costTouched) setCost(String(shop.suggested[t]));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({
      name, description: description || null, categoryId, tier, costAp: Number(cost), minRank,
      validHours: num(validHours), stock: num(stock), cooldownHours: num(cooldown), gamingUnlockMinutes: num(gaming),
    });
  }

  return (
    <form className="holo holo-focus enter grid gap-3" onSubmit={submit}>
      <div className="tag">[ Nova recompensa ]</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs text-muted">
          O que você ganha
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoFocus placeholder="ex.: 1h de jogo, episódio de série" />
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Categoria
          <select className="field" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {shop.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>

      <div className="grid gap-1 text-xs text-muted">
        Quanto vale para você
        <div className="flex flex-wrap gap-2">
          {(["small", "mid", "premium"] as const).map((t) => (
            <button type="button" key={t} onClick={() => pickTier(t)} className="rounded border px-3 py-1.5 text-left"
              style={tier === t ? { borderColor: TIER_STYLE[t].color, color: TIER_STYLE[t].color } : { borderColor: "var(--line)" }}>
              <span className="display font-bold tracking-widest">{TIER_LABEL[t]}</span>
              <span className="ml-2 text-[11px] text-muted">
                {t === "small" ? "~3 dias de AP" : t === "mid" ? "~3 semanas" : "~4 meses"} · sugerido {shop.suggested[t]}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs text-muted">
          Preço em AP
          <input className="field" inputMode="numeric" value={cost} required
            onChange={(e) => { setCost(e.target.value.replace(/\D/g, "")); setCostTouched(true); }} />
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Detalhe (opcional)
          <input className="field" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
        </label>
      </div>

      <button type="button" className="justify-self-start text-xs text-holo2" onClick={() => setMore((v) => !v)}>
        {more ? "− menos opções" : "+ validade, estoque, recarga"}
      </button>
      {more && (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-xs text-muted">Vale por quantas horas depois de comprar
            <input className="field" inputMode="numeric" value={validHours} onChange={(e) => setValidHours(e.target.value)} placeholder="não vence" />
          </label>
          <label className="grid gap-1 text-xs text-muted">Estoque (quantas vezes)
            <input className="field" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} placeholder="sem limite" />
          </label>
          <label className="grid gap-1 text-xs text-muted">Recarga entre compras (horas)
            <input className="field" inputMode="numeric" value={cooldown} onChange={(e) => setCooldown(e.target.value)} placeholder="sem recarga" />
          </label>
          <label className="grid gap-1 text-xs text-muted">Rank mínimo
            <select className="field" value={minRank} onChange={(e) => setMinRank(e.target.value as Rank)}>
              {RANKS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          {isGaming && (
            <label className="grid gap-1 text-xs text-muted">Minutos de jogo liberados
              <input className="field" inputMode="numeric" value={gaming} onChange={(e) => setGaming(e.target.value)} placeholder="ex.: 60" />
            </label>
          )}
        </div>
      )}
      <p className="text-[11px] text-muted">Sono, refeição, água, higiene, médico, remédio e descanso não entram na loja: você não precisa ganhar isso.</p>
      <button className="btn btn-primary justify-self-start" disabled={busy}>Cadastrar</button>
    </form>
  );
}

function History({ txs, busy, onRedeem, onRefund }: {
  txs: RewardTransaction[]; busy: boolean; onRedeem: (id: string) => void; onRefund: (id: string) => void;
}) {
  if (txs.length === 0) return null;
  return (
    <section className="holo">
      <div className="tag">[ Inventário e histórico ]</div>
      <ul className="mt-3 grid gap-2">
        {txs.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 text-sm" style={{ borderColor: "var(--line)" }}>
            <div className="min-w-0">
              <div>{t.rewardName} <span className="text-gold">· {fmtAp(t.costAp)}</span></div>
              <div className="text-[11px] text-muted">
                {fmtDate(t.purchasedAt)} · {TX_LABEL[t.status]}
                {t.status === "purchased" && t.expiresAt && ` até ${fmtDate(t.expiresAt)}`}
              </div>
            </div>
            {t.status === "purchased" && (
              <div className="flex gap-2">
                <button className="btn px-2.5 py-1 text-xs" disabled={busy} onClick={() => onRedeem(t.id)}>Usar agora</button>
                <button className="btn btn-ghost px-2.5 py-1 text-xs" disabled={busy} onClick={() => onRefund(t.id)} title="Devolve o AP">Desistir</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
