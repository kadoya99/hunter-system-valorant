import { useEffect, useState } from "react";
import type { Player } from "@hunter/core";
import { boot, type Runtime } from "./platform/boot.ts";
import { Awakening } from "./screens/Awakening.tsx";
import { Dashboard } from "./screens/Dashboard.tsx";

type State = { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; rt: Runtime; player: Player | null };

// Evita dois boots no StrictMode (dev monta o efeito duas vezes).
let bootOnce: Promise<Runtime> | null = null;

export function App() {
  const [state, setState] = useState<State>({ phase: "loading" });

  useEffect(() => {
    bootOnce ??= boot();
    bootOnce
      .then(async (rt) => setState({ phase: "ready", rt, player: await rt.system.getPlayer() }))
      .catch((e: unknown) => setState({ phase: "error", message: e instanceof Error ? e.message : String(e) }));
  }, []);

  if (state.phase === "loading") {
    return <div className="grid h-full place-items-center tag">[ Inicializando o System ]</div>;
  }
  if (state.phase === "error") {
    return (
      <div className="grid h-full place-items-center p-4">
        <div className="holo max-w-lg">
          <div className="tag" style={{ color: "var(--color-danger)" }}>[ Falha ao iniciar ]</div>
          <p className="mt-2 text-sm">{state.message}</p>
        </div>
      </div>
    );
  }

  const { rt, player } = state;
  return (
    <div className="min-h-full">
      {rt.mode === "browser" && (
        <div className="bg-[#1f2731] px-4 py-1.5 text-center text-xs text-muted">
          Modo navegador (desenvolvimento): os dados ficam só nesta aba e somem ao recarregar. O app de verdade grava no disco.
        </div>
      )}
      {player ? (
        <Dashboard system={rt.system} playerId={player.id} />
      ) : (
        <Awakening system={rt.system} onDone={(p) => setState({ phase: "ready", rt, player: p })} />
      )}
    </div>
  );
}
