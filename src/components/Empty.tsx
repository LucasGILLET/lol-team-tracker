/** Page ou liste vide : une icône, un titre, une phrase et l'action pour commencer. */
import type { ReactNode } from "react";
import type { Tab } from "../lib/types";
import { NavIcon } from "./MobileNav";

/** `small` : version compacte, posée dans une carte (pas de grand halo). */
export function Empty({ icon, title, children, action, small }: { icon: Tab; title: string; children?: ReactNode; action?: ReactNode; small?: boolean }) {
  return (
    <div className={`pn empty2${small ? " e2-sm" : ""}`}>
      <span className="e2-ic"><NavIcon tab={icon} /></span>
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action && <div className="e2-act">{action}</div>}
    </div>
  );
}
