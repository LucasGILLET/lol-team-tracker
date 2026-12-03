/**
 * Popup commune de l'application :
 * - rendue dans <body> (jamais piégée par un parent de la page) ;
 * - Échap ou un clic à côté la ferme (seulement la popup du dessus si plusieurs sont ouvertes) ;
 * - la touche Tab reste dans la popup, le focus revient où il était à la fermeture ;
 * - la page derrière ne défile plus.
 */
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const stack: symbol[] = [];
let locked = 0;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({ label, onClose, className = "", children }: {
  label: string; onClose: () => void; className?: string; children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const id = Symbol("modal");
    stack.push(id);
    const last = document.activeElement as HTMLElement | null;
    // Focus sur le premier champ de saisie s'il y en a un, sinon sur le bouton Fermer.
    const el = box.current;
    const first = el?.querySelector<HTMLElement>("[data-autofocus]") || el?.querySelector<HTMLElement>(".gdm-x");
    first?.focus({ preventScroll: true });
    if (!locked++) document.body.style.overflow = "hidden";

    const key = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      if (e.key === "Escape") {
        // Une liste de suggestions ouverte (recherche de champion) se ferme d'abord.
        if (document.querySelector(".ddl")) return;
        e.preventDefault();
        closeRef.current();
      } else if (e.key === "Tab" && el) {
        const list = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
        if (!list.length) return;
        const a = list[0], z = list[list.length - 1];
        if (e.shiftKey && (document.activeElement === a || !el.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && (document.activeElement === z || !el.contains(document.activeElement))) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      stack.splice(stack.indexOf(id), 1);
      if (!--locked) document.body.style.overflow = "";
      if (last?.isConnected) last.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div className="gdm on" onMouseDown={(e) => { if (e.target === e.currentTarget) closeRef.current(); }}>
      <div ref={box} className={`gdm-c ${className}`} role="dialog" aria-modal="true" aria-label={label}>
        <button type="button" className="gdm-x" onClick={() => closeRef.current()} aria-label="Fermer">✕</button>
        {children}
      </div>
    </div>,
    document.body,
  );
}
