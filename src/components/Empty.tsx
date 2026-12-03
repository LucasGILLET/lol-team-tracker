/** Page ou liste vide : une icône, un titre, une phrase et l'action pour commencer. */
import type { ReactNode } from "react";
import type { Tab } from "../lib/types";
import { NavIcon } from "./MobileNav";

export function Empty({ icon, title, children, action }: { icon: Tab; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="pn empty2">
      <span className="e2-ic"><NavIcon tab={icon} /></span>
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
