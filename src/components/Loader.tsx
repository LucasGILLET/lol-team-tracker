/**
 * Écran de chargement aux couleurs de l'app : l'hexagone doré de l'icône parcouru par une lumière,
 * l'épée au centre. Mêmes classes que l'écran affiché par index.html avant le JavaScript
 * (styles dans index.html), pour un enchaînement sans saut.
 */
export function Loader({ label = "Chargement" }: { label?: string }) {
  const hex = "M50 4 89.8 27v46L50 96 10.2 73V27z";
  return (
    <div className="boot" role="status" aria-live="polite">
      <svg className="boot-hex" viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <linearGradient id="bootBg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: "var(--ac-hi)" }} /><stop offset=".55" style={{ stopColor: "var(--ac)" }} /><stop offset="1" style={{ stopColor: "var(--ac-lo)" }} />
          </linearGradient>
        </defs>
        <path className="bh-core" d="M50 12 82.9 31v38L50 88 17.1 69V31z" />
        <path className="bh-base" pathLength={100} d={hex} />
        <path className="bh-run" pathLength={100} d={hex} />
        <path className="bh-run b" pathLength={100} d={hex} />
        <g className="bh-sw">
          <g transform="translate(33 33) scale(1.4)">
            <path d="M21 3l-.5 5.5L11 18l-5-5L15.5 3.5z" /><path d="M4.5 14.5l5 5-1.4 1.4-5-5z" /><path d="M3.2 17.8l3 3-2.3 1.9a1 1 0 0 1-1.4 0 1 1 0 0 1 0-1.4z" />
          </g>
        </g>
      </svg>
      <div className="boot-t"><b>Team Tracker LoL</b><span>{label}</span></div>
    </div>
  );
}
