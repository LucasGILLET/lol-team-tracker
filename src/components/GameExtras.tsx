/**
 * Saisie manuelle de tout ce que l'import remplit automatiquement :
 * niveau, sorts d'invocateur, runes, items (6 emplacements + balise), quête de rôle, pinks,
 * et le déroulé de la partie (kills et objectifs).
 */
import { useMemo, useState } from "react";
import { canonChamp, itemIcon, norm, runeIcon, spellIcon, useItemNames, useRunes, useRuneTrees, useSpells } from "../lib/dd";
import type { GameEvent, Pick } from "../lib/types";
import { Badge } from "./Champ";
import { SkTiles } from "./Skeleton";

const TRINKETS = new Set([3340, 3363, 3364, 3330]);
// Sorts utilisés sur la Faille (les autres modes sont exclus de la liste).
const SR_SPELLS = [4, 14, 12, 11, 7, 21, 3, 6, 1, 13];

export interface Extras { lv: string; sp: number[]; ru?: Pick["ru"]; items: number[]; rq: number | null; cw: string }

export const toExtras = (p?: Pick): Extras => ({
  lv: p?.lv != null ? String(p.lv) : "",
  sp: p?.sp ? [...p.sp] : [],
  ru: p?.ru ? { ...p.ru, l: p.ru.l ? [...p.ru.l] : undefined } : undefined,
  items: p?.items ? [...p.items] : [],
  rq: p?.rq ?? null,
  cw: p?.cw != null ? String(p.cw) : "",
});

/** Champs de la pick issus de l'éditeur (vides = absents). */
export const fromExtras = (x: Extras): Partial<Pick> => ({
  ...(x.lv.trim() ? { lv: Math.max(1, Math.min(30, +x.lv || 0)) } : {}),
  ...(x.sp.filter(Boolean).length ? { sp: x.sp.filter(Boolean).slice(0, 2) } : {}),
  ...(x.ru?.k ? { ru: x.ru } : {}),
  ...(x.items.length ? { items: x.items.slice(0, 8) } : {}),
  ...(x.rq ? { rq: x.rq } : {}),
});

const hide = (e: React.SyntheticEvent<HTMLImageElement>) => { e.currentTarget.style.visibility = "hidden"; };

// ------------------------------------------------------------------ choix d'un item (recherche par nom)
function ItemSlot({ id, onPick, label, round }: { id: number | null; onPick: (id: number | null) => void; label: string; round?: boolean }) {
  const names = useItemNames();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const k = norm(q);
    if (k.length < 2) return [];
    return Object.entries(names).filter(([, n]) => norm(n).includes(k)).slice(0, 12).map(([i, n]) => ({ id: +i, n }));
  }, [q, names]);
  return (
    <span className="xs">
      <button type="button" className={`xs-b${round ? " rd" : ""}${id ? "" : " vide"}`} title={id ? `${label} : ${names[id] || id} (cliquer pour changer)` : `${label} : vide (cliquer pour choisir)`}
        onClick={() => { setOpen(!open); setQ(""); }}>
        {id ? <img src={itemIcon(id)} alt={names[id] || ""} onError={hide} /> : <span>+</span>}
      </button>
      {open && (
        <span className="xs-p">
          <input autoFocus placeholder="Nom de l’item…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} />
          <span className="xs-l">
            {list.map((it) => (
              <button type="button" key={it.id} onClick={() => { onPick(it.id); setOpen(false); }}>
                <img src={itemIcon(it.id)} alt="" onError={hide} />{it.n}
              </button>
            ))}
            {q.length >= 2 && !list.length && <span className="mut small">Aucun item trouvé.</span>}
          </span>
          <span className="xs-a">
            {id ? <button type="button" className="del" onClick={() => { onPick(null); setOpen(false); }}>Vider</button> : null}
            <button type="button" onClick={() => setOpen(false)}>Fermer</button>
          </span>
        </span>
      )}
    </span>
  );
}

// ------------------------------------------------------------------ runes (page cliquable)
function RunePicker({ value, onChange }: { value?: Pick["ru"]; onChange: (ru?: Pick["ru"]) => void }) {
  const runes = useRunes();
  const trees = useRuneTrees();
  const treeIds = Object.keys(trees).map(Number);
  const prim = value?.p && trees[value.p] ? value.p : undefined;
  const sec = value?.s && trees[value.s] ? value.s : undefined;
  const l = value?.l || (value?.k ? [value.k] : []);
  // Sélection par ligne d'arbre (arbre principal : 4 lignes ; secondaire : 2 runes max sur 3 lignes)
  const pSel = prim ? trees[prim].slots.map((row) => row.find((id) => l.includes(id))) : [];
  const sSel = sec ? trees[sec].slots.slice(1).map((row) => row.find((id) => l.includes(id))) : [];
  const [order, setOrder] = useState<number[]>(() => sSel.map((x, i) => (x ? i : -1)).filter((i) => i >= 0));
  const build = (p?: number, s?: number, ps: (number | undefined)[] = [], ss: (number | undefined)[] = []) => {
    const k = ps[0];
    if (!p || !k) return onChange(p ? { p, ...(s ? { s } : {}) } : undefined);
    const list = [...ps.filter((x): x is number => !!x), ...ss.filter((x): x is number => !!x)];
    onChange({ k, p, ...(s ? { s } : {}), l: list });
  };
  const RuneBtn = ({ id, on, big, onClick }: { id: number; on: boolean; big?: boolean; onClick: () => void }) => (
    <button type="button" className={`rp-r${on ? " on" : ""}${big ? " big" : ""}`} title={runes[id]?.name || String(id)} onClick={onClick}>
      {runes[id] ? <img src={runeIcon(runes[id].icon)} alt={runes[id].name} onError={hide} /> : null}
    </button>
  );
  if (!treeIds.length) return <SkTiles n={6} size={34} label="Chargement des runes" />;
  return (
    <div className="rpk">
      <div className="rpk-c">
        <small>Arbre principal</small>
        <div className="rpk-t">
          {treeIds.map((t) => (
            <button type="button" key={t} className={`rpk-tb${prim === t ? " on" : ""}`} title={trees[t].name}
              onClick={() => build(t, sec === t ? undefined : sec, [], sec === t ? [] : sSel)}>
              <img src={runeIcon(trees[t].icon)} alt={trees[t].name} onError={hide} />
            </button>
          ))}
        </div>
        {prim && trees[prim].slots.map((row, ri) => (
          <div key={ri} className="rp-row">
            {row.map((id) => <RuneBtn key={id} id={id} big={ri === 0} on={pSel[ri] === id}
              onClick={() => { const n = [...pSel]; n[ri] = pSel[ri] === id ? undefined : id; build(prim, sec, n, sSel); }} />)}
          </div>
        ))}
      </div>
      <div className="rpk-c">
        <small>Arbre secondaire</small>
        <div className="rpk-t">
          {treeIds.filter((t) => t !== prim).map((t) => (
            <button type="button" key={t} className={`rpk-tb${sec === t ? " on" : ""}`} title={trees[t].name}
              onClick={() => { setOrder([]); build(prim, t, pSel, []); }}>
              <img src={runeIcon(trees[t].icon)} alt={trees[t].name} onError={hide} />
            </button>
          ))}
        </div>
        {sec && trees[sec].slots.slice(1).map((row, ri) => (
          <div key={ri} className="rp-row">
            {row.map((id) => <RuneBtn key={id} id={id} on={sSel[ri] === id} onClick={() => {
              const n = [...sSel];
              let ord = order.filter((x) => x !== ri);
              if (n[ri] === id) { n[ri] = undefined; }
              else {
                n[ri] = id; ord = [...ord, ri];
                // 2 runes secondaires maximum : on retire la plus ancienne
                while (ord.length > 2) { const old = ord.shift()!; n[old] = undefined; }
              }
              setOrder(ord);
              build(prim, sec, pSel, n);
            }} />)}
          </div>
        ))}
      </div>
      {value?.k && <button type="button" className="del rpk-x" onClick={() => { setOrder([]); onChange(undefined); }}>Effacer les runes</button>}
    </div>
  );
}

// ------------------------------------------------------------------ éditeur d'un joueur
export function PlayerExtrasEditor({ label, champ, value, onChange, enemy }: {
  label: string; champ: string; value: Extras; onChange: (x: Extras) => void; enemy?: boolean;
}) {
  const spells = useSpells();
  const set = <K extends keyof Extras>(k: K, v: Extras[K]) => onChange({ ...value, [k]: v });
  const main = value.items.filter((i) => !TRINKETS.has(i)).slice(0, 6);
  const tk = value.items.find((i) => TRINKETS.has(i)) ?? null;
  const setItems = (m: (number | null)[], t: number | null) => set("items", [...m.filter((x): x is number => !!x), ...(t ? [t] : [])]);
  const slots: (number | null)[] = [...main, ...Array(6 - main.length).fill(null)];
  const spellOpts = SR_SPELLS.filter((k) => spells[k]);
  return (
    <div className="xe">
      <div className="xe-h">{champ ? <Badge c={canonChamp(champ)} /> : null}<b>{label}</b>{champ ? <span className="mut">{canonChamp(champ)}</span> : null}</div>
      <div className="xe-r">
        <label>Niveau<input type="number" min={1} max={30} value={value.lv} onChange={(e) => set("lv", e.target.value)} placeholder="–" /></label>
        {enemy && <label>Pinks<input type="number" min={0} value={value.cw} onChange={(e) => set("cw", e.target.value)} placeholder="–" /></label>}
        {[0, 1].map((i) => (
          <label key={i}>Sort {i + 1}
            <span className="xe-sp">
              {value.sp[i] && spells[value.sp[i]] ? <img src={spellIcon(spells[value.sp[i]].id)} alt="" onError={hide} /> : <span className="xe-sp0" />}
              <select value={value.sp[i] || ""} onChange={(e) => { const n = [...value.sp]; n[i] = +e.target.value; set("sp", n); }}>
                <option value="">—</option>
                {spellOpts.map((k) => <option key={k} value={k}>{spells[k].name}</option>)}
              </select>
            </span>
          </label>
        ))}
      </div>
      <div className="xe-r">
        <span className="xe-l">Items</span>
        <span className="xe-its">
          {slots.map((id, i) => <ItemSlot key={i} id={id} label={`Item ${i + 1}`} onPick={(v) => { const n = [...slots]; n[i] = v; setItems(n, tk); }} />)}
          <span className="xe-sep" />
          <ItemSlot id={tk} round label="Balise" onPick={(v) => setItems(slots, v)} />
          <ItemSlot id={value.rq} label="Quête de rôle" onPick={(v) => set("rq", v)} />
        </span>
      </div>
      <details className="xe-ru">
        <summary>Runes{value.ru?.k ? " ✓" : " (non renseignées)"}</summary>
        <RunePicker value={value.ru} onChange={(ru) => set("ru", ru)} />
      </details>
    </div>
  );
}

// ------------------------------------------------------------------ déroulé de la partie
const DRAKES: [string, string][] = [["FIRE", "Infernal"], ["WATER", "Océan"], ["AIR", "Nuages"], ["EARTH", "Montagne"], ["HEXTECH", "Hextech"], ["CHEMTECH", "Chimtech"], ["ELDER", "Ancestral"]];
const KINDS: [string, string][] = [["kill", "Kill"], ["dragon", "Dragon"], ["grubs", "Larves du Néant"], ["herald", "Héraut"], ["baron", "Baron Nashor"], ["atakhan", "Atakhan"], ["tower", "Tourelle"], ["inhib", "Inhibiteur"]];
const LANES: [string, string][] = [["TOP", "Top"], ["MID", "Mid"], ["BOT", "Bot"]];
const TIERS: [string, string][] = [["OUTER", "T1"], ["INNER", "T2"], ["BASE", "T3"], ["NEXUS", "Nexus"]];
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t) % 60).padStart(2, "0")}`;
const parseT = (v: string) => { const [m, s] = v.split(":").map((x) => parseInt(x, 10) || 0); return v.includes(":") ? m * 60 + s : m * 60; };

export function EventsEditor({ events, onChange, champsUs, champsThem }: {
  events: GameEvent[]; onChange: (e: GameEvent[]) => void; champsUs: string[]; champsThem: string[];
}) {
  const [times, setTimes] = useState<Record<number, string>>({});
  const list = events;
  const set = (i: number, patch: Partial<GameEvent>) => onChange(list.map((e, k) => (k === i ? { ...e, ...patch } : e)));
  const del = (i: number) => onChange(list.filter((_, k) => k !== i));
  const add = () => onChange([...list, { t: list.length ? list[list.length - 1].t + 60 : 300, k: "kill", us: true }]);
  const sortAll = () => { setTimes({}); onChange([...list].sort((a, b) => a.t - b.t)); };
  const kills = list.filter((e) => e.k === "kill");
  return (
    <div className="ev">
      <p className="mut small" style={{ margin: "0 0 8px" }}>
        {kills.length} kills · {list.length - kills.length} objectifs. Ces événements alimentent le graphique « Déroulé de la partie ».
      </p>
      {list.map((e, i) => {
        const [lane, tier] = (e.sub || "").split("|");
        const killers = e.us ? champsUs : champsThem, victims = e.us ? champsThem : champsUs;
        return (
          <div className="ev-r" key={i}>
            <input className="ev-t" value={times[i] ?? mmss(e.t)} title="Moment (min:s)"
              onChange={(x) => setTimes({ ...times, [i]: x.target.value })}
              onBlur={(x) => { set(i, { t: Math.max(0, parseT(x.target.value)) }); const n = { ...times }; delete n[i]; setTimes(n); }} />
            <select value={e.k} onChange={(x) => set(i, { k: x.target.value, sub: undefined, a: undefined, b: undefined })}>
              {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <select value={e.us ? "1" : "0"} onChange={(x) => set(i, { us: x.target.value === "1" })} title="Pour quelle équipe">
              <option value="1">Nous</option><option value="0">Adversaire</option>
            </select>
            {e.k === "kill" && <>
              <select value={e.a || ""} onChange={(x) => set(i, { a: x.target.value || undefined })} title="Tueur">
                <option value="">Tueur…</option>{killers.map((c) => <option key={c}>{c}</option>)}
              </select>
              <span className="mut">→</span>
              <select value={e.b || ""} onChange={(x) => set(i, { b: x.target.value || undefined })} title="Victime">
                <option value="">Victime…</option>{victims.map((c) => <option key={c}>{c}</option>)}
              </select>
            </>}
            {e.k === "dragon" && (
              <select value={e.sub || ""} onChange={(x) => set(i, { sub: x.target.value || undefined })}>
                <option value="">Élément…</option>{DRAKES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            )}
            {(e.k === "tower" || e.k === "inhib") && (
              <select value={lane || ""} onChange={(x) => set(i, { sub: e.k === "tower" ? `${x.target.value}|${tier || "OUTER"}` : x.target.value })}>
                <option value="">Voie…</option>{LANES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            )}
            {e.k === "tower" && (
              <select value={tier || ""} onChange={(x) => set(i, { sub: `${lane || "TOP"}|${x.target.value}` })}>
                {TIERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            )}
            <button type="button" className="del" onClick={() => del(i)} title="Supprimer">✕</button>
          </div>
        );
      })}
      <div className="row" style={{ marginTop: 8, marginBottom: 0 }}>
        <button type="button" onClick={add}>+ Ajouter un événement</button>
        {list.length > 1 && <button type="button" onClick={sortAll}>Trier par moment</button>}
      </div>
    </div>
  );
}
