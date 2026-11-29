/** Icônes SVG reprises de la v60. */
import type { Side } from "../lib/types";

const RI: Record<string, JSX.Element> = {
  Top: <><path d="M3 3h18v4H7v14H3z" /><path d="M10 21 21 10v5L15 21z" opacity=".3" /></>,
  Jungle: <><path d="M12 2l2.6 7L12 13l-2.6-4z" /><path d="M3 5c5 0 8 3 9 8l-2 3C8 12 6 9 3 5z" /><path d="M21 5c-5 0-8 3-9 8l2 3c2-4 4-7 7-11z" /><path d="M12 14l2.5 3L12 22l-2.5-5z" /></>,
  Mid: <><path d="M3 3h5L3 8z" opacity=".3" /><path d="M21 21h-5l5-5z" opacity=".3" /><path d="M6 21 21 6V3h-3L3 18v3z" /></>,
  ADC: <><path d="M21 21H3v-4h14V3h4z" /><path d="M3 14 14 3H9L3 9z" opacity=".3" /></>,
  Support: <><path d="M12 2l2.4 3.6L12 9.2 9.6 5.6z" /><path d="M2 8c4 0 7 1.5 10 5 3-3.5 6-5 10-5-.5 6-4.5 11-10 14C6.5 19 2.5 14 2 8z" /><path d="M12 13v5" stroke="var(--bg,#0e111a)" strokeWidth="1.5" fill="none" /></>,
};

export function RoleIcon({ role }: { role: string }) {
  if (!RI[role]) return <>{role || "?"}</>;
  return (
    <svg className="rico" viewBox="0 0 24 24" fill="currentColor" role="img" aria-label={role}>
      <title>{role}</title>
      {RI[role]}
    </svg>
  );
}

const DEATH = <path fillRule="evenodd" d="M12 2a8 8 0 0 0-8 8c0 2.6 1.2 4.4 3 5.6V19a1 1 0 0 0 1 1h1v2h2v-2h2v2h2v-2h1a1 1 0 0 0 1-1v-3.4c1.8-1.2 3-3 3-5.6a8 8 0 0 0-8-8zM8.5 11a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zm7 0a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z" />;
const KILL = <><path d="M21 3l-.5 5.5L11 18l-5-5L15.5 3.5z" /><path d="M4.5 14.5l5 5-1.4 1.4-5-5z" /><path d="M3.2 17.8l3 3-2.3 1.9a1 1 0 0 1-1.4 0 1 1 0 0 1 0-1.4z" /></>;
const ASSIST = <><circle cx="9" cy="8" r="3.4" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0z" /><circle cx="17.2" cy="9" r="2.7" /><path d="M16.6 14.1A5.3 5.3 0 0 1 21.8 20h-4.4a8.4 8.4 0 0 0-2.3-4.9 5.2 5.2 0 0 1 1.5-1z" /></>;

const UIS: Record<string, JSX.Element> = {
  kill: KILL,
  death: DEATH,
  gold: <><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6.6" fill="none" stroke="var(--pn)" strokeWidth="1.7" /><path d="M12 8.6l2.1 3.4-2.1 3.4-2.1-3.4z" fill="var(--pn)" /></>,
  minion: <><path d="M11 2h2v3.2h-2z" /><path d="M4.5 12.5a7.5 7.5 0 0 1 15 0v1h-15z" /><path d="M5.5 15h13v1.5a6.5 6.5 0 0 1-13 0z" /><path d="M8.4 16.2h2.2v2.2H8.4zM13.4 16.2h2.2v2.2h-2.2z" fill="var(--pn)" /></>,
  dmg: <path d="M13 2 4 14h6l-1 8 9-12h-6z" />,
  eye: <><path fillRule="evenodd" d="M12 5C6.5 5 2.7 9.2 1.5 12c1.2 2.8 5 7 10.5 7s9.3-4.2 10.5-7C21.3 9.2 17.5 5 12 5zm0 11.2a4.2 4.2 0 1 1 0-8.4 4.2 4.2 0 0 1 0 8.4z" /><circle cx="12" cy="12" r="2.1" /></>,
};

export function UiIcon({ name, cls = "" }: { name: keyof typeof UIS | string; cls?: string }) {
  return <svg className={"uic " + cls} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{UIS[name]}</svg>;
}

/** Pastilles kills / morts / assistances d'une équipe. */
export function Tkd({ k, d, a, side }: { k: number; d: number; a?: number | null; side: Side }) {
  return (
    <span className="tkd">
      <span className={`kc k s${side === "Red" ? "R" : "B"}`} title="Kills"><svg viewBox="0 0 24 24" fill="currentColor">{KILL}</svg>{k}</span>
      <span className="kc d" title="Morts"><svg viewBox="0 0 24 24" fill="currentColor">{DEATH}</svg>{d}</span>
      {a == null ? null : <span className="kc a" title="Assistances"><svg viewBox="0 0 24 24" fill="currentColor">{ASSIST}</svg>{a}</span>}
    </span>
  );
}
