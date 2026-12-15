/** Données Data Dragon (noms et identifiants des champions), en cache 24 h comme dans la v60. */
import { useSyncExternalStore } from "react";

export const CHAMPS = "Aatrox,Ahri,Akali,Akshan,Alistar,Ambessa,Amumu,Anivia,Annie,Aphelios,Ashe,Aurelion Sol,Aurora,Azir,Bard,Bel'Veth,Blitzcrank,Brand,Braum,Briar,Caitlyn,Camille,Cassiopeia,Cho'Gath,Corki,Darius,Diana,Dr. Mundo,Draven,Ekko,Elise,Evelynn,Ezreal,Fiddlesticks,Fiora,Fizz,Galio,Gangplank,Garen,Gnar,Gragas,Graves,Gwen,Hecarim,Heimerdinger,Hwei,Illaoi,Irelia,Ivern,Janna,Jarvan IV,Jax,Jayce,Jhin,Jinx,K'Sante,Kai'Sa,Kalista,Karma,Karthus,Kassadin,Katarina,Kayle,Kayn,Kennen,Kha'Zix,Kindred,Kled,Kog'Maw,LeBlanc,Lee Sin,Leona,Lillia,Lissandra,Locke,Lucian,Lulu,Lux,Malphite,Malzahar,Maokai,Master Yi,Mel,Milio,Miss Fortune,Mordekaiser,Morgana,Naafiri,Nami,Nasus,Nautilus,Neeko,Nidalee,Nilah,Nocturne,Nunu & Willump,Olaf,Orianna,Ornn,Pantheon,Poppy,Pyke,Qiyana,Quinn,Rakan,Rammus,Rek'Sai,Rell,Renata Glasc,Renekton,Rengar,Riven,Rumble,Ryze,Samira,Sejuani,Senna,Seraphine,Sett,Shaco,Shen,Shyvana,Singed,Sion,Sivir,Skarner,Smolder,Sona,Soraka,Swain,Sylas,Syndra,Tahm Kench,Taliyah,Talon,Taric,Teemo,Thresh,Tristana,Trundle,Tryndamere,Twisted Fate,Twitch,Udyr,Urgot,Varus,Vayne,Veigar,Vel'Koz,Vex,Vi,Viego,Viktor,Vladimir,Volibear,Warwick,Wukong,Xayah,Xerath,Xin Zhao,Yasuo,Yone,Yorick,Yunara,Yuumi,Zac,Zed,Zeri,Ziggs,Zilean,Zoe,Zyra".split(",");

const SPECIAL: Record<string, string> = {
  "Kai'Sa": "Kaisa", "Cho'Gath": "Chogath", "Kha'Zix": "Khazix", "Vel'Koz": "Velkoz", "Bel'Veth": "Belveth",
  LeBlanc: "Leblanc", Wukong: "MonkeyKing", "Nunu & Willump": "Nunu", "Renata Glasc": "Renata",
};

export const norm = (x: string) => String(x).toLowerCase().replace(/[^a-z0-9]/g, "");

interface DDList { id: string; name: string; key: number }
interface DDState { v: string | null; byNorm: Record<string, string>; byKey: Record<number, string>; byId: Record<string, string>; names: string[] }

let st: DDState = build(null, []);
const subs = new Set<() => void>();

function build(v: string | null, l: DDList[]): DDState {
  const byNorm: Record<string, string> = {};
  const byKey: Record<number, string> = {};
  const byId: Record<string, string> = {};
  l.forEach((x) => { byNorm[norm(x.name)] = x.id; byKey[x.key] = x.name; byId[x.id] = x.name; });
  const names = [...new Set([...CHAMPS, ...l.map((x) => x.name)])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { v, byNorm, byKey, byId, names };
}

try {
  const c = JSON.parse(localStorage.getItem("ddcache2") || "null");
  if (c && c.l) st = build(c.v, c.l);
} catch { /* pas de cache */ }

export async function loadDD() {
  try {
    const c = JSON.parse(localStorage.getItem("ddcache2") || "null");
    if (c && c.t && Date.now() - c.t < 864e5) return;
  } catch { /* ignore */ }
  try {
    const v = (await (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")).json())[0] as string;
    const j = await (await fetch(`https://ddragon.leagueoflegends.com/cdn/${v}/data/en_US/champion.json`)).json();
    const l: DDList[] = Object.values(j.data as Record<string, { id: string; name: string; key: string }>)
      .map((x) => ({ id: x.id, name: x.name, key: +x.key }));
    st = build(v, l);
    try { localStorage.setItem("ddcache2", JSON.stringify({ v, l, t: Date.now() })); } catch { /* ignore */ }
    subs.forEach((f) => f());
  } catch {
    console.warn("Data Dragon indisponible, pastilles utilisées à la place.");
  }
}

export const useDD = () =>
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => st);

export const ddVer = () => st.v || "15.24.1";
export const guessId = (c: string) => SPECIAL[c] || String(c).replace(/[^A-Za-z0-9]/g, "");
export const chId = (c: string) => st.byNorm[norm(c)] || guessId(c);
export const champByKey = (key: number) => st.byKey[key] || "";
const UNSPECIAL = Object.fromEntries(Object.entries(SPECIAL).map(([n, id]) => [id, n]));
/** Nom d'un champion à partir de son identifiant Riot (« MonkeyKing » → « Wukong »). */
export const champById = (id: string) => st.byId[id] || UNSPECIAL[id] || st.names.find((x) => norm(x) === norm(id)) || id;
/** Nom officiel d'un champion à partir d'une saisie approximative. */
export const canonChamp = (n: string) => {
  const k = norm(n);
  return st.names.find((x) => norm(x) === k) || n.trim();
};
// ------------------------------------------------------------------ items (noms français, pour les infobulles)
let items: Record<number, string> = {};
const itemSubs = new Set<() => void>();
try {
  const c = JSON.parse(localStorage.getItem("dditems") || "null");
  if (c && c.m) items = c.m;
} catch { /* pas de cache */ }

// Sorts d'invocateur : identifiant numérique -> { id d'image, nom français }
let spells: Record<number, { id: string; name: string }> = {};
try {
  const c = JSON.parse(localStorage.getItem("ddspells") || "null");
  if (c && c.m) spells = c.m;
} catch { /* pas de cache */ }

// Runes et arbres de runes : identifiant -> { nom français, chemin de l'icône }
let runes: Record<number, { name: string; icon: string }> = {};
// Structure des arbres (pour afficher une page de runes complète) : arbre -> lignes de runes
export interface RuneTree { name: string; icon: string; slots: number[][] }
let runeTrees: Record<number, RuneTree> = {};
try {
  const c = JSON.parse(localStorage.getItem("ddrunes") || "null");
  if (c && c.m) runes = c.m;
  if (c && c.t) runeTrees = c.t;
} catch { /* pas de cache */ }

export async function loadItems() {
  try {
    const c = JSON.parse(localStorage.getItem("dditems") || "null");
    const s = JSON.parse(localStorage.getItem("ddspells") || "null");
    const r = JSON.parse(localStorage.getItem("ddrunes") || "null");
    if (c && c.t && Date.now() - c.t < 864e5 && s && s.m && r && r.m && r.t) return;
  } catch { /* ignore */ }
  try {
    const v = st.v || (await (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")).json())[0];
    const [j, sj, rj] = await Promise.all([
      fetch(`https://ddragon.leagueoflegends.com/cdn/${v}/data/fr_FR/item.json`).then((r) => r.json()),
      fetch(`https://ddragon.leagueoflegends.com/cdn/${v}/data/fr_FR/summoner.json`).then((r) => r.json()),
      fetch(`https://ddragon.leagueoflegends.com/cdn/${v}/data/fr_FR/runesReforged.json`).then((r) => r.json()),
    ]);
    type RuneJ = { id: number; name: string; icon: string };
    const rm: Record<number, { name: string; icon: string }> = {};
    const tr: Record<number, RuneTree> = {};
    (rj as (RuneJ & { slots: { runes: RuneJ[] }[] })[]).forEach((st) => {
      rm[st.id] = { name: st.name, icon: st.icon };
      tr[st.id] = { name: st.name, icon: st.icon, slots: st.slots.map((sl) => sl.runes.map((r) => r.id)) };
      st.slots.forEach((sl) => sl.runes.forEach((r) => { rm[r.id] = { name: r.name, icon: r.icon }; }));
    });
    runes = rm;
    runeTrees = tr;
    const m: Record<number, string> = {};
    Object.entries(j.data as Record<string, { name: string }>).forEach(([id, x]) => { m[+id] = x.name; });
    const sm: Record<number, { id: string; name: string }> = {};
    Object.values(sj.data as Record<string, { id: string; key: string; name: string }>).forEach((x) => { sm[+x.key] = { id: x.id, name: x.name }; });
    items = m;
    spells = sm;
    try {
      localStorage.setItem("dditems", JSON.stringify({ m, t: Date.now() }));
      localStorage.setItem("ddspells", JSON.stringify({ m: sm }));
      localStorage.setItem("ddrunes", JSON.stringify({ m: rm, t: tr }));
    } catch { /* ignore */ }
    itemSubs.forEach((f) => f());
  } catch { /* noms indisponibles : les icônes restent affichées */ }
}
export const useSpells = () =>
  useSyncExternalStore((f) => { itemSubs.add(f); return () => { itemSubs.delete(f); }; }, () => spells);
export const useRunes = () =>
  useSyncExternalStore((f) => { itemSubs.add(f); return () => { itemSubs.delete(f); }; }, () => runes);
export const useRuneTrees = () =>
  useSyncExternalStore((f) => { itemSubs.add(f); return () => { itemSubs.delete(f); }; }, () => runeTrees);
export const runeIcon = (path: string) => `https://ddragon.leagueoflegends.com/cdn/img/${path}`;
export const spellIcon = (imgId: string) => `https://ddragon.leagueoflegends.com/cdn/${ddVer()}/img/spell/${imgId}.png`;
export const useItemNames = () =>
  useSyncExternalStore((f) => { itemSubs.add(f); return () => { itemSubs.delete(f); }; }, () => items);
export const itemIcon = (id: number) => `https://ddragon.leagueoflegends.com/cdn/${ddVer()}/img/item/${id}.png`;

export const splash = (c: string) => `https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${chId(c)}_0.jpg`;
