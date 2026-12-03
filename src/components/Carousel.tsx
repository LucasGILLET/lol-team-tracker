/**
 * Carrousel pour téléphone : sur grand écran, le conteneur garde sa mise en page (grille…) ;
 * sous 640 px, les enfants passent sur une seule ligne qu'on fait défiler au doigt, avec des points dessous.
 * `size` : "l" et "m" = une carte entière à la fois, "s" = deux petites tuiles à la fois.
 * `auto` : défilement automatique toutes les 5 s, arrêté dès qu'on touche.
 */
import { useEffect, useRef, useState } from "react";

export function Carousel({ className = "", size = "l", auto, label, children }: {
  className?: string; size?: "l" | "m" | "s"; auto?: boolean; label?: string; children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [cur, setCur] = useState(0);
  const [n, setN] = useState(0); // nombre de « pages » (une page = ce qu'on voit d'un coup)
  const [held, setHeld] = useState(false);
  const kids = () => [...(box.current?.children || [])] as HTMLElement[];
  const pos = (c: HTMLElement) => c.offsetLeft - (kids()[0]?.offsetLeft || 0);
  /** Cartes visibles d'un coup (1, ou 2 pour les petites tuiles). */
  const per = () => {
    const el = box.current, k = kids();
    if (!el || !k.length || !k[0].offsetWidth) return 1;
    return Math.max(1, Math.round(el.clientWidth / k[0].offsetWidth));
  };
  const pageOf = (scroll: number) => {
    const el = box.current!;
    if (scroll >= el.scrollWidth - el.clientWidth - 5) return Math.ceil(kids().length / per()) - 1;
    const k = kids(), step = k[1] ? pos(k[1]) : el.clientWidth; // largeur d'une carte + l'écart
    return Math.round(Math.round(scroll / Math.max(1, step)) / per());
  };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const count = () => { setN(Math.ceil(el.children.length / per())); };
    count();
    const mo = new MutationObserver(count);
    mo.observe(el, { childList: true });
    const ro = new ResizeObserver(count);
    ro.observe(el);
    const onScroll = () => setCur(pageOf(el.scrollLeft));
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => { mo.disconnect(); ro.disconnect(); el.removeEventListener("scroll", onScroll); };
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!auto || !el || held || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const mq = window.matchMedia("(max-width: 640px)");
    const id = window.setInterval(() => {
      if (!mq.matches || document.hidden) return;
      const k = kids();
      const next = k.findIndex((c) => pos(c) > el.scrollLeft + 5);
      const end = el.scrollLeft >= el.scrollWidth - el.clientWidth - 5;
      el.scrollTo({ left: next < 0 || end ? 0 : pos(k[next]), behavior: "smooth" });
    }, 5000);
    return () => window.clearInterval(id);
  }, [auto, held]);

  const go = (i: number) => {
    const el = box.current, c = kids()[i * per()];
    if (el && c) { setHeld(true); el.scrollTo({ left: pos(c), behavior: "smooth" }); }
  };

  return (
    <>
      <div className={`${className} car car-${size}`} ref={box} onPointerDown={() => setHeld(true)} onTouchStart={() => setHeld(true)}>{children}</div>
      {n > 1 && (
        <div className="car-dots" role="tablist" aria-label={label || "Cartes"}>
          {[...Array(n)].map((_, i) => <button key={i} role="tab" aria-selected={i === cur} aria-label={`Page ${i + 1} sur ${n}`} className={i === cur ? "on" : ""} onClick={() => go(i)} />)}
        </div>
      )}
    </>
  );
}
