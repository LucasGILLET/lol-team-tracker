/** Page de runes complète d'un joueur (fenêtre), présentée comme dans le jeu. */
import { Modal } from "./Modal";
import { runeIcon, useRunes, useRuneTrees } from "../lib/dd";
import type { Pick } from "../lib/types";

export function RunePage({ p, title, onClose }: { p: Pick; title: string; onClose: () => void }) {
  const runes = useRunes();
  const trees = useRuneTrees();

  const chosen = new Set(p.ru?.l || (p.ru?.k ? [p.ru.k] : []));
  const prim = p.ru?.p ? trees[p.ru.p] : undefined;
  const sec = p.ru?.s ? trees[p.ru.s] : undefined;
  const hide = (e: React.SyntheticEvent<HTMLImageElement>) => { e.currentTarget.style.visibility = "hidden"; };
  const Rune = ({ id, big }: { id: number; big?: boolean }) => {
    const r = runes[id];
    const on = chosen.has(id);
    return (
      <span className={`rp-r${on ? " on" : ""}${big ? " big" : ""}`} title={r?.name || String(id)}>
        {r ? <img src={runeIcon(r.icon)} alt={r.name} loading="lazy" decoding="async" onError={hide} /> : null}
      </span>
    );
  };
  const Tree = ({ id, t, rows, label }: { id?: number; t?: (typeof trees)[number]; rows: number[][]; label: string }) => (
    <div className="rp-t">
      <div className="rp-th">
        {t ? <img src={runeIcon(t.icon)} alt="" onError={hide} /> : <span className="rp-ph" />}
        <div><small>{label}</small><b>{t?.name || (id ? `Arbre ${id}` : "—")}</b></div>
      </div>
      {rows.length ? rows.map((row, i) => (
        <div key={i} className={`rp-row${i === 0 && label === "Principal" ? " ks" : ""}`}>
          {row.map((rid) => <Rune key={rid} id={rid} big={i === 0 && label === "Principal"} />)}
        </div>
      )) : <p className="mut small">Détail indisponible.</p>}
    </div>
  );

  return (
    <Modal className="rp" label={`Runes : ${title}`} onClose={onClose}>
        <h2>Runes</h2>
        <div className="gdm-s">{title}</div>
        <div className="rp-g">
          <Tree id={p.ru?.p} t={prim} rows={prim ? prim.slots : []} label="Principal" />
          <Tree id={p.ru?.s} t={sec} rows={sec ? sec.slots.slice(1) : []} label="Secondaire" />
        </div>
        <p className="mut small" style={{ margin: "12px 0 0" }}>Les fragments de stats ne sont pas fournis par le client et ne peuvent donc pas être affichés.</p>
    </Modal>
  );
}
