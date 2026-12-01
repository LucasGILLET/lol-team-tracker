/**
 * Navigation sur téléphone :
 * - une barre d'onglets fixée en bas (les 5 pages principales, à portée de pouce) ;
 * - un menu du compte dans l'en-tête (Mon compte, Importer, Admin, déconnexion).
 * Sur grand écran, ces deux éléments sont masqués : le menu d'onglets de l'en-tête reste utilisé.
 */
import { useEffect, useRef, useState } from "react";
import { ROLE_LABEL, useApp } from "../lib/ctx";
import type { Tab } from "../lib/types";
import { useInstall } from "../lib/install";

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const ICONS: Partial<Record<Tab, JSX.Element>> = {
  home: <><path d="M3 10.5 12 3l9 7.5" {...P} /><path d="M5.5 9v11h13V9" {...P} /><path d="M10 20v-6h4v6" {...P} /></>,
  planning: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" {...P} /><path d="M3.5 10h17M8 3v4M16 3v4" {...P} /><path d="M8 14h2M14 14h2M8 17h2" {...P} /></>,
  scrims: <><path d="M14.5 4H20v5.5L9.5 20 4 14.5z" {...P} /><path d="m7 12 5 5M4 20l2.5-2.5" {...P} /></>,
  tournois: <><path d="M8 4h8v5a4 4 0 0 1-8 0z" {...P} /><path d="M8 6H4.5v1.5A3.5 3.5 0 0 0 8 11M16 6h3.5v1.5A3.5 3.5 0 0 1 16 11" {...P} /><path d="M12 13v4M8.5 20.5h7M10 17h4l.5 3.5h-5z" {...P} /></>,
  stats: <><path d="M4 20V4M4 20h16" {...P} /><path d="M8 16v-4M12 16V8M16 16v-6" {...P} /></>,
};

/** Barre d'onglets du bas (téléphone). */
export function TabBar({ tabs, cur }: { tabs: [Tab, string][]; cur: Tab }) {
  const { nav } = useApp();
  return (
    <nav className="tabbar" aria-label="Navigation principale">
      {tabs.filter(([k]) => ICONS[k]).map(([k, label]) => (
        <button key={k} className={k === cur ? "on" : ""} aria-current={k === cur ? "page" : undefined}
          onClick={() => { if (k === cur) { window.scrollTo({ top: 0, behavior: "smooth" }); return; } nav(k); window.scrollTo(0, 0); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[k]}</svg>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

/** Bouton du compte dans l'en-tête (téléphone) et son menu. */
export function UserMenu({ extra, cur }: { extra: [Tab, string][]; cur: Tab }) {
  const { me, nav, openDr, logout } = useApp();
  const ins = useInstall();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  const ini = (me.name.trim()[0] || "?").toUpperCase();
  const act = (f: () => void) => () => { setOpen(false); f(); };
  return (
    <div className="umenu" ref={box}>
      <button className={`umenu-b${extra.some(([k]) => k === cur) ? " on" : ""}`} aria-haspopup="menu" aria-expanded={open} aria-label="Menu du compte" onClick={() => setOpen(!open)}>{ini}</button>
      {open && (
        <div className="umenu-p" role="menu">
          <div className="umenu-h"><b>{me.name}</b><small>{ROLE_LABEL[me.role]}</small></div>
          {extra.map(([k, label]) => (
            <button key={k} role="menuitem" className={k === cur ? "on" : ""} onClick={act(() => { nav(k); window.scrollTo(0, 0); })}>{label}</button>
          ))}
          <button role="menuitem" onClick={act(() => openDr("compte"))}>Mon compte</button>
          {ins.canPrompt && <button role="menuitem" className="umenu-ins" onClick={act(() => void ins.install())}>Installer l’application</button>}
          <button role="menuitem" className="umenu-out" onClick={act(() => void logout())}>Se déconnecter</button>
        </div>
      )}
    </div>
  );
}
