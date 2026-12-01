/**
 * Carrousel pour téléphone : sur grand écran, le conteneur garde sa mise en page (grille…) ;
 * sous 640 px, les enfants passent sur une seule ligne qu'on fait défiler au doigt, avec des points dessous.
 * `size` règle la largeur d'une carte : "l" (une carte et le début de la suivante), "m", "s" (petites tuiles).
 * `auto` : défilement automatique toutes les 5 s, arrêté dès qu'on touche.
 */
import { useEffect, useRef, useState } from "react";

export function Carousel({ className = "", size = "l", auto, label, children }: {
  className?: string; size?: "l" | "m" | "s"; auto?: boolean; label?: string; children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [cur, setCur] = useState(0);
  const [n, setN] = useState(0);
  const [held, setHeld] = useState(false);
  const kids = () => [...(box.current?.children || [])] as HTMLElement[];
  const pos = (c: HTMLElement) => c.offsetLeft - (kids()[0]?.offsetLeft || 0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const count = () => setN(el.children.length);
    count();
    const mo = new MutationObserver(count);
    mo.observe(el, { childList: true });
    const onScroll = () => {
      const k = kids();
      let best = 0;
      k.forEach((c, i) => { if (Math.abs(pos(c) - el.scrollLeft) < Math.abs(pos(k[best]) - el.scrollLeft)) best = i; });
      // tout au bout, la dernière carte est « active » même si elle ne peut pas être alignée à gauche
      if (el.scrollLeft >= el.scrollWidth - el.clientWidth - 5) best = k.length - 1;
      setCur(best);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => { mo.disconnect(); el.removeEventListener("scroll", onScroll); };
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
    const el = box.current, c = kids()[i];
    if (el && c) { setHeld(true); el.scrollTo({ left: pos(c), behavior: "smooth" }); }
  };

  return (
    <>
      <div className={`${className} car car-${size}`} ref={box} onPointerDown={() => setHeld(true)} onTouchStart={() => setHeld(true)}>{children}</div>
      {n > 1 && (
        <div className="car-dots" role="tablist" aria-label={label || "Cartes"}>
          {[...Array(n)].map((_, i) => <button key={i} role="tab" aria-selected={i === cur} aria-label={`Carte ${i + 1} sur ${n}`} className={i === cur ? "on" : ""} onClick={() => go(i)} />)}
        </div>
      )}
    </>
  );
}
