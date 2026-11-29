/** Champ de saisie de champion avec suggestions illustrées (comme le sélecteur de la v60). */
import { useRef, useState } from "react";
import { norm, useDD } from "../lib/dd";
import { Badge } from "./Champ";

interface Props {
  value: string;
  onChange: (v: string) => void;
  /** Liste séparée par des virgules (bans) : la suggestion porte sur le dernier élément. */
  multi?: boolean;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
}

export function ChampInput({ value, onChange, multi, placeholder = "Champion", className = "ch", style }: Props) {
  const dd = useDD();
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const token = multi ? value.split(",").pop() || "" : value;
  const q = norm(token);
  const items = q ? [...dd.names.filter((n) => norm(n).startsWith(q)), ...dd.names.filter((n) => !norm(n).startsWith(q) && norm(n).includes(q))].slice(0, 8) : [];
  const exact = !multi && dd.names.find((n) => norm(n) === norm(value));

  const pick = (n: string) => {
    if (multi) {
      const m = value.split(",");
      m[m.length - 1] = " " + n;
      onChange(m.join(",").replace(/^ /, "") + ", ");
    } else {
      onChange(n);
      setEditing(false);
    }
    setOpen(false);
    if (multi) ref.current?.focus();
  };

  if (exact && !editing) {
    return (
      <div className="cw">
        <span className="chip" role="button" tabIndex={0} title="Modifier" onClick={() => { setEditing(true); setTimeout(() => ref.current?.select(), 0); }}
          onKeyDown={(e) => { if (e.key === "Enter") setEditing(true); }}>
          <Badge c={exact} />{exact}
        </span>
      </div>
    );
  }

  const rect = ref.current?.getBoundingClientRect();
  return (
    <div className="cw">
      <input ref={ref} className={className} style={style} value={value} placeholder={placeholder} autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); setHi(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          if (!multi && exact) setEditing(false);
          else if (!multi) { const m = dd.names.find((n) => norm(n) === norm(value)); if (m) { onChange(m); setEditing(false); } }
        }}
        onKeyDown={(e) => {
          if (!open || !items.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setHi((hi + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length); }
          else if (e.key === "Enter") { e.preventDefault(); pick(items[hi]); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {open && items.length > 0 && rect && (
        <div className="ddl" style={{ left: rect.left, top: rect.bottom + 2, minWidth: Math.max(rect.width, 240) }}>
          {items.map((n, k) => (
            <div key={n} className={k === hi ? "hi" : ""} onMouseDown={(e) => { e.preventDefault(); pick(n); }}><Badge c={n} />{n}</div>
          ))}
        </div>
      )}
    </div>
  );
}
