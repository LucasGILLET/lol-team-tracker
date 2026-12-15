/**
 * Postes où chaque champion est considéré comme jouable (pas seulement son poste principal).
 * Sert à la rangée « À classer » des pools. Les noms sont ceux de la liste CHAMPS (src/lib/dd.ts).
 * À compléter à chaque nouveau champion ; les champions absents d'ici sont rattrapés par la méta pro et la soloQ.
 */
const BY_ROLE: Record<string, string[]> = {
  Top: [
    "Aatrox", "Akali", "Ambessa", "Aurora", "Camille", "Cassiopeia", "Cho'Gath", "Darius", "Dr. Mundo", "Fiora", "Galio",
    "Gangplank", "Garen", "Gnar", "Gragas", "Gwen", "Heimerdinger", "Illaoi", "Irelia", "Jax", "Jayce", "K'Sante", "Kayle",
    "Kennen", "Kled", "Malphite", "Mordekaiser", "Nasus", "Olaf", "Ornn", "Pantheon", "Poppy", "Quinn", "Renekton", "Riven",
    "Rumble", "Ryze", "Sett", "Shen", "Singed", "Sion", "Skarner", "Smolder", "Tahm Kench", "Teemo", "Trundle", "Tryndamere",
    "Urgot", "Varus", "Vayne", "Vladimir", "Volibear", "Warwick", "Wukong", "Yasuo", "Yone", "Yorick", "Zac",
  ],
  Jungle: [
    "Ambessa", "Amumu", "Bel'Veth", "Brand", "Briar", "Diana", "Dr. Mundo", "Ekko", "Elise", "Evelynn", "Fiddlesticks",
    "Gragas", "Graves", "Hecarim", "Ivern", "Jarvan IV", "Jax", "Karthus", "Kayn", "Kha'Zix", "Kindred", "Lee Sin", "Lillia",
    "Maokai", "Master Yi", "Naafiri", "Nidalee", "Nocturne", "Nunu & Willump", "Olaf", "Pantheon", "Poppy", "Qiyana",
    "Rammus", "Rek'Sai", "Rengar", "Sejuani", "Shaco", "Shyvana", "Skarner", "Sylas", "Taliyah", "Talon", "Trundle", "Udyr",
    "Vi", "Viego", "Volibear", "Warwick", "Wukong", "Xin Zhao", "Zac", "Zed", "Zyra",
  ],
  Mid: [
    "Ahri", "Akali", "Akshan", "Anivia", "Annie", "Aurelion Sol", "Aurora", "Azir", "Brand", "Cassiopeia", "Corki", "Diana",
    "Ekko", "Fizz", "Galio", "Gragas", "Heimerdinger", "Hwei", "Irelia", "Jayce", "Kassadin", "Katarina", "Kayle", "LeBlanc",
    "Lissandra", "Locke", "Lux", "Malzahar", "Mel", "Naafiri", "Neeko", "Orianna", "Pantheon", "Qiyana", "Ryze", "Seraphine",
    "Smolder", "Swain", "Sylas", "Syndra", "Taliyah", "Talon", "Tristana", "Twisted Fate", "Veigar", "Vel'Koz", "Vex",
    "Viktor", "Vladimir", "Xerath", "Yasuo", "Yone", "Zed", "Ziggs", "Zoe",
  ],
  ADC: [
    "Aphelios", "Ashe", "Caitlyn", "Corki", "Draven", "Ezreal", "Jhin", "Jinx", "Kai'Sa", "Kalista", "Kog'Maw", "Lucian",
    "Mel", "Miss Fortune", "Nilah", "Samira", "Senna", "Seraphine", "Sivir", "Smolder", "Swain", "Tristana", "Twitch",
    "Varus", "Vayne", "Xayah", "Yasuo", "Yunara", "Zeri", "Ziggs",
  ],
  Support: [
    "Alistar", "Annie", "Ashe", "Bard", "Blitzcrank", "Brand", "Braum", "Galio", "Heimerdinger", "Hwei", "Janna", "Karma",
    "Leona", "Lulu", "Lux", "Maokai", "Mel", "Milio", "Morgana", "Nami", "Nautilus", "Neeko", "Pantheon", "Poppy", "Pyke",
    "Rakan", "Rell", "Renata Glasc", "Senna", "Seraphine", "Shaco", "Sona", "Soraka", "Swain", "Tahm Kench", "Taric",
    "Thresh", "Vel'Koz", "Xerath", "Yuumi", "Zilean", "Zyra",
  ],
};

/** Champions considérés comme jouables à ce poste (Top, Jungle, Mid, ADC, Support), par ordre alphabétique. */
export const playableAt = (role: string): readonly string[] => BY_ROLE[role] || [];
