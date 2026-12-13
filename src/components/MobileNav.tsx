/**
 * Navigation :
 * - téléphone : une barre d'onglets fixée en bas (les 5 pages principales, à portée de pouce) ;
 * - bureau : les mêmes onglets, avec leurs icônes, dans l'en-tête ;
 * - partout : un menu du compte en haut à droite (Importer, Admin, Mon compte, déconnexion).
 */
import { useEffect, useRef, useState } from "react";
import { ROLE_LABEL, useApp } from "../lib/ctx";
import type { Tab } from "../lib/types";
import { useInstall } from "../lib/install";
import { currentTheme, setTheme, THEMES } from "../lib/theme";

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const ICONS: Partial<Record<Tab, JSX.Element>> = {
  home: <><path d="M3 10.5 12 3l9 7.5" {...P} /><path d="M5.5 9v11h13V9" {...P} /><path d="M10 20v-6h4v6" {...P} /></>,
  planning: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" {...P} /><path d="M3.5 10h17M8 3v4M16 3v4" {...P} /><path d="M8 14h2M14 14h2M8 17h2" {...P} /></>,
  scrims: <><path d="M14.5 4H20v5.5L9.5 20 4 14.5z" {...P} /><path d="m7 12 5 5M4 20l2.5-2.5" {...P} /></>,
  tournois: <><path d="M8 4h8v5a4 4 0 0 1-8 0z" {...P} /><path d="M8 6H4.5v1.5A3.5 3.5 0 0 0 8 11M16 6h3.5v1.5A3.5 3.5 0 0 1 16 11" {...P} /><path d="M12 13v4M8.5 20.5h7M10 17h4l.5 3.5h-5z" {...P} /></>,
  stats: <><path d="M4 20V4M4 20h16" {...P} /><path d="M8 16v-4M12 16V8M16 16v-6" {...P} /></>,
  // Porte-bloc du coach
  coach: <><path d="M9 4.5H6.5A1.5 1.5 0 0 0 5 6v13.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H15" {...P} /><rect x="9" y="3" width="6" height="3" rx="1" {...P} /><path d="m8.5 13 2.5 2.5 4.5-5" {...P} /></>,
  // Carnet de notes
  notes: <><path d="M6.5 3.5h9l3 3v13a1.5 1.5 0 0 1-1.5 1.5h-10.5A1.5 1.5 0 0 1 5 19.5v-14.5a1.5 1.5 0 0 1 1.5-1.5z" {...P} /><path d="M8.5 10h7M8.5 13.5h7M8.5 17h4" {...P} /></>,
  import: <><path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5" {...P} /><path d="M4 16v2.5A2 2 0 0 0 6 20.5h12a2 2 0 0 0 2-2V16" {...P} /></>,
  admin: <><path d="M12 3 4.5 6v5.5c0 4.5 3.2 8 7.5 9.5 4.3-1.5 7.5-5 7.5-9.5V6z" {...P} /><path d="m9 12 2 2 4-4" {...P} /></>,
};

const ME = <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="4" {...P} /><path d="M4.5 20.5c1.2-3.8 4-5.5 7.5-5.5s6.3 1.7 7.5 5.5" {...P} /></svg>;
const OUT = <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H14M10 12h10M16.5 8.5 20 12l-3.5 3.5" {...P} /></svg>;
const SYNC = <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 0 1-13.1 5M4.5 12a7.5 7.5 0 0 1 13.1-5" {...P} /><path d="M17.8 3.5v3.7h-3.7M6.2 20.5v-3.7h3.7" {...P} /></svg>;
const DL = <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.5" {...P} /><path d="M11 18.5h2" {...P} /></svg>;

/** Icône d'une page (rien si elle n'en a pas). */
export function NavIcon({ tab }: { tab: Tab }) {
  return ICONS[tab] ? <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden="true">{ICONS[tab]}</svg> : null;
}

/** Adresse d'une page (l'Aperçu est à la racine /). */
export const pathOf = (tab: Tab, sub?: string) => (tab === "home" ? "/" : "/" + tab + (sub ? "/" + encodeURIComponent(sub) : ""));
/**
 * Clic sur un lien d'onglet : navigation dans l'appli, sauf Ctrl/Cmd/Maj+clic (nouvel onglet ou fenêtre,
 * laissé au navigateur ; le clic molette ne passe pas par ici).
 */
export const linkClick = (go: () => void) => (e: React.MouseEvent<HTMLAnchorElement>) => {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  go();
};

/** Barre d'onglets du bas (téléphone). */
export function TabBar({ tabs, cur }: { tabs: [Tab, string][]; cur: Tab }) {
  const { nav } = useApp();
  return (
    <nav className="tabbar" aria-label="Navigation principale">
      {tabs.filter(([k]) => ICONS[k]).map(([k, label]) => (
        <a key={k} href={pathOf(k)} className={"nl" + (k === cur ? " on" : "")} aria-current={k === cur ? "page" : undefined}
          onClick={linkClick(() => { if (k === cur) { window.scrollTo({ top: 0, behavior: "smooth" }); return; } nav(k); window.scrollTo(0, 0); })}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[k]}</svg>
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}

/** Bouton du compte en haut à droite et son menu. `mobileOnly` : pages déjà dans l'en-tête sur bureau. */
export function UserMenu({ extra, cur, mobileOnly = [] }: { extra: [Tab, string][]; cur: Tab; mobileOnly?: Tab[] }) {
  const { me, nav, openDr, logout, reload, toast } = useApp();
  const ins = useInstall();
  const [open, setOpen] = useState(false);
  const [theme, setTh] = useState(currentTheme);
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
      <button className={`umenu-b${extra.some(([k]) => k === cur) ? (mobileOnly.includes(cur) ? " on-m" : " on") : ""}`} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Menu du compte (${me.name})`} title={`${me.name} · ${ROLE_LABEL[me.role]}`} onClick={() => setOpen(!open)}>{ini}</button>
      {open && (
        <div className="umenu-p" role="menu">
          <div className="umenu-h"><b>{me.name}</b><small>{ROLE_LABEL[me.role]}</small></div>
          {extra.map(([k, label]) => (
            <a key={k} href={pathOf(k)} role="menuitem" className={[k === cur && "on", mobileOnly.includes(k) && "um-mo"].filter(Boolean).join(" ") || undefined} onClick={linkClick(act(() => { nav(k); window.scrollTo(0, 0); }))}><NavIcon tab={k} />{label}</a>
          ))}
          <button role="menuitem" onClick={act(() => { void reload().then(() => toast("Données à jour.")); })}>{SYNC}Actualiser les données</button>
          <button role="menuitem" onClick={act(() => openDr("compte"))}>{ME}Mon compte</button>
          <div className="umenu-th" role="group" aria-label="Couleurs de l’appli">
            <small>Couleurs</small>
            <div>
              {THEMES.map((t) => (
                <button key={t.id} type="button" role="menuitemradio" aria-checked={t.id === theme} title={t.label} aria-label={t.label}
                  className={t.id === theme ? "on" : undefined} onClick={() => { setTheme(t.id); setTh(t.id); }}
                  style={{ background: `linear-gradient(135deg, ${t.sw[0]} 0 46%, ${t.sw[1]} 46% 70%, ${t.sw[2]} 70% 85%, ${t.sw[3]} 85%)` }} />
              ))}
            </div>
            <span>{THEMES.find((t) => t.id === theme)!.label}</span>
          </div>
          {ins.canPrompt && <button role="menuitem" className="umenu-ins" onClick={act(() => void ins.install())}>{DL}Installer l’application</button>}
          <button role="menuitem" className="umenu-out" onClick={act(() => void logout())}>{OUT}Se déconnecter</button>
        </div>
      )}
    </div>
  );
}
