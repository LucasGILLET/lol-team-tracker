/** Visuels de champions (icône ronde, portrait, illustration), avec les mêmes replis que la v60. */
import { useState } from "react";
import { chId, ddVer, useDD } from "../lib/dd";
import { hue } from "../lib/format";

/** Étape de repli d'image, remise à zéro quand le champion change. */
function useStep(c: string | undefined): [number, () => void] {
  const [s, setS] = useState({ c, step: 0 });
  const step = s.c === c ? s.step : 0;
  return [step, () => setS({ c, step: step + 1 })];
}

const SQ = (id: string) => `https://ddragon.leagueoflegends.com/cdn/${ddVer()}/img/champion/${id}.png`;
// Recadrage carré (~40 Ko) : bien plus léger que l'illustration 1280×720 (~100 Ko) pour les petits portraits.
const TILE = (id: string, skin = 0) => `https://ddragon.leagueoflegends.com/cdn/img/champion/tiles/${id}_${skin}.jpg`;
const LOADING = (id: string) => `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${id}_0.jpg`;

export function Letters({ c }: { c: string }) {
  const i = c.replace(/[^A-Za-z]/g, "").slice(0, 2);
  return <span className="bg" style={{ background: `hsl(${hue(c)},55%,45%)` }}>{i}</span>;
}

/** Petite pastille ronde (listes, bans, sélecteur). */
export function Badge({ c }: { c: string }) {
  useDD();
  const id = chId(c);
  const [step, next] = useStep(c);
  if (step > 1) return <Letters c={c} />;
  return (
    <img className="ic" src={step ? LOADING(id) : SQ(id)} style={step ? { objectPosition: "50% 14%" } : undefined}
      onError={next} loading="lazy" decoding="async" alt="" />
  );
}

/** Portrait rectangulaire du tableau de match (avec le skin joué s'il est connu, sinon le skin de base). */
export function Portrait({ c, lv, skin }: { c: string; lv?: number | null; skin?: number | null }) {
  useDD();
  const [step, next] = useStep(c + ":" + (skin || 0));
  if (!c) return <span className="pt" />;
  const id = chId(c);
  // Un skin sans image (certains chromas) retombe sur le skin de base, puis sur l'icône.
  const srcs = skin ? [TILE(id, skin), TILE(id), SQ(id)] : [TILE(id), SQ(id)];
  return (
    <span className="pt">
      {step >= srcs.length ? <span className="ph" /> : (
        <img className="tile" src={srcs[step]} onError={next} loading="lazy" decoding="async" alt="" />
      )}
      {lv ? <i className="lvl" title={`Niveau ${lv}`}>{lv}</i> : null}
    </span>
  );
}

/** Image de champion aux dimensions données (pages stats). */
export function PpImg({ c, w, h }: { c?: string; w: number; h: number }) {
  useDD();
  const [step, next] = useStep(c);
  if (!c) return <span className="pp-img" style={{ width: w, height: h }} />;
  const id = chId(c);
  return (
    <span className="pp-img" style={{ width: w, height: h }}>
      {step > 1 ? <span className="ph" /> : (
        <img className="tile" src={step ? SQ(id) : TILE(id)} onError={next} loading="lazy" decoding="async" alt="" />
      )}
    </span>
  );
}

/** Pastille colorée avec initiales (adversaires). */
export function OppAvatar({ n }: { n: string }) {
  const i = String(n).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
  return <span className="tk-av" style={{ background: `hsl(${hue(n)},48%,36%)` }}>{i}</span>;
}
