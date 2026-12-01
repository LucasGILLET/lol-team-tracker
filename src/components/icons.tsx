/** Icônes SVG reprises de la v60. */
import type { Side } from "../lib/types";

// Icônes de position du client League of Legends (fichiers position-*.svg du client, via CommunityDragon).
// La partie « secondaire » garde la demi-opacité d'origine ; la couleur suit le texte (currentColor).
const RI: Record<string, JSX.Element> = {
  Top: <><path opacity=".45" fillRule="evenodd" d="M21,14H14v7h7V14Zm5-3V26L11.014,26l-4,4H30V7.016Z" /><polygon points="4 4 4.003 28.045 9 23 9 9 23 9 28.045 4.003 4 4" /></>,
  Jungle: <path fillRule="evenodd" d="M25,3c-2.128,3.3-5.147,6.851-6.966,11.469A42.373,42.373,0,0,1,20,20a27.7,27.7,0,0,1,1-3C21,12.023,22.856,8.277,25,3ZM13,20c-1.488-4.487-4.76-6.966-9-9,3.868,3.136,4.422,7.520,5,12l3.743,3.312C14.215,27.917,16.527,30.451,17,31c4.555-9.445-3.366-20.8-8-28C11.67,9.573,13.717,13.342,13,20Zm8,5a15.271,15.271,0,0,1,0,2l4-4c0.578-4.48,1.132-8.864,5-12C24.712,13.537,22.134,18.854,21,25Z" />,
  Mid: <><path opacity=".45" fillRule="evenodd" d="M30,12.968l-4.008,4L26,26H17l-4,4H30ZM16.979,8L21,4H4V20.977L8,17,8,8h8.981Z" /><polygon points="25 4 4 25 4 30 9 30 30 9 30 4 25 4" /></>,
  ADC: <><path opacity=".45" fillRule="evenodd" d="M13,20h7V13H13v7ZM4,4V26.984l3.955-4L8,8,22.986,8l4-4H4Z" /><polygon points="29.997 5.955 25 11 25 25 11 25 5.955 29.997 30 30 29.997 5.955" /></>,
  Support: <path fillRule="evenodd" d="M26,13c3.535,0,8-4,8-4H23l-3,3,2,7,5-2-3-4h2ZM22,5L20.827,3H13.062L12,5l5,6Zm-5,9-1-1L13,28l4,3,4-3L18,13ZM11,9H0s4.465,4,8,4h2L7,17l5,2,2-7Z" />,
};

export function RoleIcon({ role }: { role: string }) {
  if (!RI[role]) return <>{role || "?"}</>;
  return (
    <svg className="rico" viewBox="0 0 34 34" fill="currentColor" role="img" aria-label={role}>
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
