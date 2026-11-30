/** Calculs de stats portés de la v60 (mêmes formules). */
import { byDate, fD, nf } from "./format";
import { splash } from "./dd";
import type { Game, Pick, Player, Series, TeamState } from "./types";

const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((t, x) => t + f(x), 0);
const EMPTY_PICK: Pick = { pid: "", champ: "", k: 0, d: 0, a: 0, cs: 0, g: 0 };

export interface Agg { k: number; d: number; a: number; cs: number; kda: number; kp: number | null; cspm: number | null; vspm: number | null }
export interface BoLine { gi: number; p: Pick; e: Pick; tk: number; ek: number; min: number }
export interface BoRow { pl: Player; L: BoLine[]; A: Agg; B: Agg; gl: BoLine[]; gd: number }

export function boData(S: TeamState, s: Series) {
  const G = s.games;
  const pls = S.players.filter((p) => G.some((g) => g.picks.some((x) => x.pid === p.id)));
  const agg = (L: BoLine[], key: "p" | "e", tkey: "tk" | "ek"): Agg => {
    const P = L.map((x) => x[key]);
    const k = sum(P, (x) => x.k), d = sum(P, (x) => x.d), a = sum(P, (x) => x.a), cs = sum(P, (x) => x.cs || 0);
    const tk = sum(L, (x) => x[tkey]);
    const cl = L.filter((x) => x[key].cs > 0 && x.min > 0);
    const vl = L.filter((x) => x[key].vs != null && x.min > 0);
    return {
      k, d, a, cs, kda: (k + a) / Math.max(1, d), kp: tk ? Math.round((100 * (k + a)) / tk) : null,
      cspm: cl.length ? sum(cl, (x) => x[key].cs) / sum(cl, (x) => x.min) : null,
      vspm: vl.length ? sum(vl, (x) => x[key].vs || 0) / sum(vl, (x) => x.min) : null,
    };
  };
  const D: BoRow[] = pls.map((pl) => {
    const L = G.map((g, gi) => {
      const j = g.picks.findIndex((x) => x.pid === pl.id);
      if (j < 0) return null;
      const E = g.epicks || [];
      return { gi, p: g.picks[j], e: E[j] || EMPTY_PICK, tk: sum(g.picks, (x) => x.k), ek: sum(E, (x) => x.k), min: (g.dur || 0) / 60 };
    }).filter((x): x is BoLine => !!x);
    const A = agg(L, "p", "tk"), B = agg(L, "e", "ek");
    const gl = L.filter((x) => x.p.g || x.e.g);
    const gd = sum(gl, (x) => (x.p.g || 0) - (x.e.g || 0));
    return { pl, L, A, B, gl, gd };
  });
  // Meilleur joueur : KP, écart d'or, CS/min et KDA, chacun normalisé de 0 à 1 sur les deux équipes, puis moyenné.
  type Ent = { k: string; kp: number | null; kda: number; cs: number | null; gd: number | null; n?: number[]; sc?: number | null };
  const ent: Ent[] = [];
  D.forEach((d, i) => {
    ent.push({ k: "p" + i, kp: d.A.kp, kda: d.A.kda, cs: d.A.cspm, gd: d.gl.length ? d.gd : null });
    ent.push({ k: "e" + i, kp: d.B.kp, kda: d.B.kda, cs: d.B.cspm, gd: d.gl.length ? -d.gd : null });
  });
  (["kp", "kda", "cs", "gd"] as const).forEach((m) => {
    const v = ent.map((e) => e[m]).filter((x): x is number => x != null);
    if (!v.length) return;
    const lo = Math.min(...v), hi = Math.max(...v);
    ent.forEach((e) => { const x = e[m]; if (x == null) return; (e.n ||= []).push(hi > lo ? (x - lo) / (hi - lo) : 0.5); });
  });
  ent.forEach((e) => { e.sc = e.n ? e.n.reduce((a, b) => a + b, 0) / e.n.length : null; });
  const bestE = ent.filter((e) => e.sc != null).sort((a, b) => (b.sc! - a.sc!) || b.kda - a.kda)[0];
  const bk = bestE && ent.length > 1 ? bestE.k : null;
  const bs = bestE ? bestE.sc! : 0;
  return { pls, D, bk, bs };
}

export function splashOf(S: TeamState, s: Series): string {
  try {
    const d = boData(S, s);
    let c = "";
    if (d.bk) {
      const x = d.D[+d.bk.slice(1)], key = d.bk[0] as "p" | "e";
      const m: Record<string, { k: number; d: number; a: number; n: number }> = {};
      x.L.forEach((y) => {
        const q = y[key], n = q.champ;
        if (!n) return;
        const u = (m[n] ||= { k: 0, d: 0, a: 0, n: 0 });
        u.k += q.k; u.d += q.d; u.a += q.a; u.n++;
      });
      const kd = (u: { k: number; d: number; a: number }) => (u.k + u.a) / Math.max(1, u.d);
      const t = Object.entries(m).sort((a, b) => kd(b[1]) - kd(a[1]) || b[1].n - a[1].n)[0];
      c = t ? t[0] : "";
    }
    if (!c) {
      const g = s.games.find((g) => g.picks.some((p) => p.champ));
      c = g ? g.picks.find((p) => p.champ)!.champ : "";
    }
    return c ? splash(c) : "";
  } catch {
    return "";
  }
}

/** Champion « signature » d'un joueur (score composite, petits échantillons ramenés vers sa moyenne). */
export function plBest(S: TeamState, pid: string): string {
  type O = { n: number; w: number; kr: number; cs: number; mn: number; gd: number; gn: number };
  const m: Record<string, O> = {};
  const T = { n: 0, kr: 0, cs: 0, mn: 0 };
  S.scrims.forEach((s) => s.games.forEach((g) => {
    const j = g.picks.findIndex((x) => x.pid === pid);
    if (j < 0) return;
    const p = g.picks[j];
    if (!p.champ) return;
    const e = (g.epicks || [])[j], mn = (g.dur || 0) / 60, kr = (p.k + p.a) / Math.max(1, p.d);
    const o = (m[p.champ] ||= { n: 0, w: 0, kr: 0, cs: 0, mn: 0, gd: 0, gn: 0 });
    o.n++; o.kr += kr; if (g.win) o.w++; T.n++; T.kr += kr;
    if (p.cs > 0 && mn > 0) { o.cs += p.cs; o.mn += mn; T.cs += p.cs; T.mn += mn; }
    if (e && p.g > 0 && e.g > 0) { o.gd += p.g - e.g; o.gn++; }
  }));
  const E = Object.entries(m);
  if (!E.length) return "";
  const ka = T.kr / T.n, ca = T.mn ? T.cs / T.mn : 0;
  const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const sc = (o: O) => {
    const P: [number, number][] = [[0.3, (o.w + 2) / (o.n + 4)], [0.25, cl((o.kr + 4 * ka) / (o.n + 4), 0, 6) / 6], [0.15, Math.min(o.n, 5) / 5]];
    if (o.gn) P.push([0.15, (cl(o.gd / (o.gn + 3), -2000, 2000) + 2000) / 4000]);
    if (o.mn && ca) P.push([0.1, cl(o.cs / o.mn / ca, 0.5, 1.5) - 0.5]);
    return P.reduce((t, x) => t + x[0] * x[1], 0) / P.reduce((t, x) => t + x[0], 0);
  };
  E.sort((a, b) => sc(b[1]) - sc(a[1]) || b[1].n - a[1].n);
  return E[0][0];
}

export interface PlRow { s: Series; g: Game; gi: number; p: Pick; e: Pick | null; tk: number; win: boolean; min: number }
export function plRows(S: TeamState, pid: string): PlRow[] {
  const R: PlRow[] = [];
  // Ordre chronologique inverse : séries les plus récentes d'abord, et dans une série G3, G2, G1.
  [...S.scrims].sort((a, b) => byDate(b, a)).forEach((s) => s.games.map((g, gi) => ({ g, gi })).reverse().forEach(({ g, gi }) => {
    const j = g.picks.findIndex((x) => x.pid === pid);
    if (j < 0) return;
    R.push({ s, g, gi, p: g.picks[j], e: (g.epicks || [])[j] || null, tk: sum(g.picks, (x) => x.k), win: g.win, min: (g.dur || 0) / 60 });
  }));
  return R;
}

export interface Axis { l: string; a: number; b: number; f: (x: PlRow) => number | null | undefined; t: (v: number) => string }
export const RD_AX: Axis[] = [
  { l: "KDA", a: 0, b: 8, f: (x) => (x.p.k + x.p.a) / Math.max(1, x.p.d), t: (v) => v.toFixed(2) },
  { l: "CS / min", a: 0, b: 10, f: (x) => (x.p.cs > 0 && x.min > 0 ? x.p.cs / x.min : null), t: (v) => v.toFixed(1) },
  { l: "Or / min", a: 200, b: 600, f: (x) => (x.p.g > 0 && x.min > 0 ? x.p.g / x.min : null), t: (v) => nf(Math.round(v)) },
  { l: "Dégâts / min", a: 0, b: 1200, f: (x) => (x.p.dmg != null && x.min > 0 ? x.p.dmg / x.min : null), t: (v) => nf(Math.round(v)) },
  { l: "Participation kills", a: 0, b: 100, f: (x) => (x.tk > 0 ? (100 * (x.p.k + x.p.a)) / x.tk : null), t: (v) => Math.round(v) + "%" },
  { l: "Gold diff @15", a: -1500, b: 1500, f: (x) => x.p.gd15, t: (v) => fD(Math.round(v)) },
  { l: "Gold diff @25", a: -3000, b: 3000, f: (x) => x.p.gd25, t: (v) => fD(Math.round(v)) },
  { l: "Solo kills", a: 0, b: 3, f: (x) => x.p.sk, t: (v) => v.toFixed(1) },
  { l: "Vision / min", a: 0, b: 3, f: (x) => (x.p.vs != null && x.min > 0 ? x.p.vs / x.min : null), t: (v) => v.toFixed(2) },
];
export function rdMean(rows: PlRow[], ax: Axis): number | null {
  const v = rows.map(ax.f).filter((x): x is number => x != null && isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
