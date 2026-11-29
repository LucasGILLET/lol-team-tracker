import { createContext, useContext } from "react";
import type { Me, MemberRole, Player, Series, Tab, TeamState } from "./types";

export type DrTab = "planifier" | "scrim" | "tournoi" | "dispos" | "equipe" | "compte";

export interface AppCtx {
  S: TeamState;
  /** Joueurs actifs (formulaires, planning, onglets de stats). */
  roster: Player[];
  me: Me;
  can: (r: MemberRole) => boolean;
  reload: () => Promise<void>;
  patchState: (f: (s: TeamState) => TeamState) => void;
  nav: (tab: Tab, sub?: string) => void;
  openDr: (t?: DrTab, editId?: string) => void;
  toast: (msg: string, kind?: "ok" | "err") => void;
  saveSeries: (s: Series) => Promise<void>;
  logout: () => Promise<void>;
}

export const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp hors du contexte");
  return c;
}

const RANK: Record<MemberRole, number> = { player: 0, coach: 1, admin: 2 };
export const roleAtLeast = (r: MemberRole, min: MemberRole) => RANK[r] >= RANK[min];
export const ROLE_LABEL: Record<MemberRole, string> = { player: "Joueur", coach: "Coach", admin: "Admin" };
