#!/usr/bin/env python3
"""
scrim_export.py - Exporte une partie depuis le client League of Legends (API locale LCU)
et affiche : first blood, gold @15 min (+ diff vs vis-a-vis), builds avec timers.

Prerequis : Python 3.8+, client LoL ouvert et connecte. Aucune lib externe.

Usage :
    python scrim_export.py                 # derniere partie personnalisee
    python scrim_export.py --any           # derniere partie, tous types confondus
    python scrim_export.py --game-id 1234  # une partie precise
    python scrim_export.py --all           # toutes les parties perso des 20 dernieres
    python scrim_export.py --list          # liste les 20 dernieres parties
    python scrim_export.py --from-raw      # refait les resumes depuis exports/brut (sans le client)
    python scrim_export.py --protocol "lolteam://export?site=...&t=..."
                                           # lance par le bouton « Exporter depuis le client » de la page Importer :
                                           # exporte les parties perso recentes et les envoie directement au site
Options :
    --lockfile CHEMIN   chemin du lockfile si LoL n'est pas dans C:\\Riot Games
    --out DOSSIER       dossier de sortie (defaut : exports/ du projet ; donnees brutes dans exports/brut/)
    --all-items         affiche aussi potions, wards, trinkets
    --no-ddragon        n'affiche que les IDs (pas de telechargement Data Dragon)
"""
import argparse
import base64
import json
import os
import re
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import datetime
from itertools import permutations
from pathlib import Path

DEFAULT_LOCKFILES = [
    r"C:\Riot Games\League of Legends\lockfile",
    r"D:\Riot Games\League of Legends\lockfile",
    "/Applications/League of Legends.app/Contents/LoL/lockfile",
]
DDRAGON = "https://ddragon.leagueoflegends.com"
ROLE_ORDER = ["TOP", "JGL", "MID", "ADC", "SUP"]
# Sites autorises a recevoir les parties (envoi direct) : celui-ci, le serveur local de developpement,
# et ceux listes dans scripts/site.txt (une adresse par ligne).
ALLOWED_SITES = ["https://lol-team-tracker.netlify.app"]


# ---------------------------------------------------------------- connexion LCU
def find_credentials(lockfile_arg):
    """Retourne (port, mot_de_passe) du client, via le lockfile ou la ligne de commande du process."""
    for path in [lockfile_arg] if lockfile_arg else DEFAULT_LOCKFILES:
        if path and os.path.isfile(path):
            # format : name:pid:port:password:protocol
            parts = Path(path).read_text().strip().split(":")
            return parts[2], parts[3]
    if sys.platform == "win32":  # LoL installe ailleurs : on lit les arguments du process
        try:
            out = subprocess.run(
                ["powershell", "-NoProfile", "-Command",
                 "(Get-CimInstance Win32_Process -Filter \"name='LeagueClientUx.exe'\").CommandLine"],
                capture_output=True, text=True, timeout=20).stdout
            port = re.search(r"--app-port=(\d+)", out)
            token = re.search(r"--remoting-auth-token=([\w-]+)", out)
            if port and token:
                return port.group(1), token.group(1)
        except Exception:
            pass
    return None


class LCU:
    def __init__(self, port, password):
        self.base = f"https://127.0.0.1:{port}"
        auth = base64.b64encode(f"riot:{password}".encode()).decode()
        self.headers = {"Authorization": f"Basic {auth}", "Accept": "application/json"}
        # Le client utilise un certificat auto-signe par Riot, uniquement en local.
        self.ctx = ssl.create_default_context()
        self.ctx.check_hostname = False
        self.ctx.verify_mode = ssl.CERT_NONE

    def get(self, path):
        req = urllib.request.Request(self.base + path, headers=self.headers)
        with urllib.request.urlopen(req, context=self.ctx, timeout=15) as r:
            return json.loads(r.read().decode("utf-8"))


# ---------------------------------------------------------------- Data Dragon
def http_json(url):
    with urllib.request.urlopen(url, timeout=15) as r:
        return json.loads(r.read().decode("utf-8"))


def load_ddragon():
    """Noms FR des items/champions + sets d'items 'mineurs' (conso/trinket) et 'finis'."""
    try:
        ver = http_json(f"{DDRAGON}/api/versions.json")[0]
        items = http_json(f"{DDRAGON}/cdn/{ver}/data/fr_FR/item.json")["data"]
        champs = http_json(f"{DDRAGON}/cdn/{ver}/data/fr_FR/champion.json")["data"]
    except Exception as e:
        print(f"[!] Data Dragon indisponible ({e}) : affichage des IDs.")
        return {}, {}, set(), set()
    item_names = {int(k): v["name"] for k, v in items.items()}
    minor = {int(k) for k, v in items.items() if {"Consumable", "Trinket"} & set(v.get("tags", []))}
    final = {int(k) for k, v in items.items() if not v.get("into")} - minor
    champ_names = {int(v["key"]): v["name"] for v in champs.values()}
    return item_names, champ_names, minor, final


# ---------------------------------------------------------------- helpers
def mmss(ms):
    s = int(ms // 1000)
    return f"{s // 60:02d}:{s % 60:02d}"


def role_of(p):
    tl = p.get("timeline") or {}
    lane, role = tl.get("lane"), tl.get("role")
    if lane == "TOP":
        return "TOP"
    if lane == "JUNGLE":
        return "JGL"
    if lane in ("MIDDLE", "MID"):
        return "MID"
    if lane in ("BOTTOM", "BOT"):
        return "SUP" if role == "DUO_SUPPORT" else "ADC"
    return None


def player_names(game):
    names = {}
    for ident in game.get("participantIdentities", []):
        pl = ident.get("player") or {}
        name = pl.get("gameName") or pl.get("summonerName") or f"Joueur {ident['participantId']}"
        if pl.get("tagLine"):
            name += "#" + pl["tagLine"]
        names[ident["participantId"]] = name
    return names


def pframe(frame, pid):
    pf = frame.get("participantFrames") or {}
    return pf.get(str(pid)) or pf.get(pid) or {}


def lane_zone(x, y):
    """Zone de la carte (Faille ~ 0..14800) : TOP, MID, BOT, ou None (bases / jungle)."""
    if (x < 3500 and y < 3500) or (x > 11500 and y > 11500):
        return None  # bases / fontaines
    if abs(x - y) < 2000:
        return "MID"
    if x < 3500 or y > 11500:
        return "TOP" if y > x else None
    if y < 3500 or x > 11500:
        return "BOT" if x > y else None
    return None


def infer_roles(parts, frames):
    """{participantId: role}, et la source utilisee ('timeline', 'client' ou None).
    Timeline : jungler = plus de camps a 10 min (Chatiment en departage) ; les 4 autres sont places
    sur TOP/MID/BOT selon leurs positions entre 2 et 10 min ; ADC = plus de CS des deux joueurs bot."""
    early = [f for f in frames if 120_000 <= f.get("timestamp", 0) <= 600_000]
    teams = {t: [p for p in parts if p["teamId"] == t] for t in (100, 200)}
    if len(early) >= 3 and all(len(m) == 5 for m in teams.values()):
        ref = early[-1]
        roles = {}
        for members in teams.values():
            ids = [p["participantId"] for p in members]
            smite = {p["participantId"] for p in members if 11 in (p.get("spell1Id"), p.get("spell2Id"))}
            jgl = max(ids, key=lambda i: (pframe(ref, i).get("jungleMinionsKilled", 0), i in smite))
            votes = {}
            for i in ids:
                pos = [pframe(f, i).get("position") or {} for f in early]
                votes[i] = Counter(lane_zone(p.get("x", 0), p.get("y", 0)) for p in pos if p)
            others = [i for i in ids if i != jgl]
            top, mid, b1, b2 = max(permutations(others), key=lambda o: votes[o[0]]["TOP"] + votes[o[1]]["MID"]
                                   + votes[o[2]]["BOT"] + votes[o[3]]["BOT"])
            cs = lambda i: pframe(ref, i).get("minionsKilled", 0)
            adc, sup = (b1, b2) if cs(b1) >= cs(b2) else (b2, b1)
            roles.update({top: "TOP", jgl: "JGL", mid: "MID", adc: "ADC", sup: "SUP"})
        return roles, "timeline"
    roles = {p["participantId"]: role_of(p) for p in parts}
    if all(sorted(filter(None, (roles[p["participantId"]] for p in m))) == sorted(ROLE_ORDER)
           for m in teams.values()):
        return roles, "client"
    return {}, None


def pair_opponents(participants, roles):
    """{participantId: participantId adverse}. Par role si connu, sinon par ordre du lobby."""
    blue = [p for p in participants if p["teamId"] == 100]
    red = [p for p in participants if p["teamId"] == 200]
    if roles:
        blue.sort(key=lambda p: ROLE_ORDER.index(roles[p["participantId"]]))
        red.sort(key=lambda p: ROLE_ORDER.index(roles[p["participantId"]]))
    else:
        print("[i] Roles non detectes : vis-a-vis = meme position dans le lobby (diff@15 peu fiable).")
    pairs = {}
    for a, b in zip(blue, red):
        pairs[a["participantId"]] = b["participantId"]
        pairs[b["participantId"]] = a["participantId"]
    return pairs


def frame_at(frames, minute):
    target = minute * 60_000
    best = min(frames, key=lambda f: abs(f.get("timestamp", 0) - target), default=None)
    if best is None or abs(best.get("timestamp", 0) - target) > 30_000:
        return None  # partie trop courte
    return best


def extract_builds(frames):
    """Achats par joueur, en retirant les achats annules (ITEM_UNDO)."""
    builds = {}
    events = sorted((e for f in frames for e in f.get("events", [])), key=lambda e: e.get("timestamp", 0))
    for e in events:
        pid, kind = e.get("participantId"), e.get("type")
        if kind == "ITEM_PURCHASED":
            builds.setdefault(pid, []).append((e["timestamp"], e["itemId"]))
        elif kind == "ITEM_UNDO":
            lst = builds.get(pid, [])
            for i in range(len(lst) - 1, -1, -1):
                if lst[i][1] == e.get("beforeId"):
                    del lst[i]
                    break
    return builds, events


# ---------------------------------------------------------------- main
def allowed_site(site):
    """Le lien lolteam:// peut etre ouvert par n'importe quelle page web : on n'envoie qu'aux sites connus."""
    site = site.rstrip("/")
    u = urllib.parse.urlparse(site)
    if u.scheme == "http" and u.hostname in ("localhost", "127.0.0.1"):
        return True
    extra = Path(__file__).resolve().parent / "site.txt"
    sites = ALLOWED_SITES + ([l.strip().rstrip("/") for l in extra.read_text(encoding="utf-8").splitlines() if l.strip()]
                             if extra.exists() else [])
    return u.scheme == "https" and site in sites


def upload(site, ticket, summary, kind="summary"):
    """Envoie un resume (ou un enregistrement live) au site (page Importer) ; renvoie None si c'est bon, sinon l'erreur."""
    data = json.dumps({kind: summary}, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(site.rstrip("/") + "/api/export/upload", data=data, method="POST", headers={
        "content-type": "application/json", "authorization": "Bearer " + ticket, "user-agent": "scrim-export"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            r.read()
        return None
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode("utf-8")).get("error") or f"HTTP {e.code}"
        except Exception:
            return f"HTTP {e.code}"
    except (urllib.error.URLError, OSError) as e:
        return str(e)


def upload_lives(site, ticket, out_dir):
    """Envoie aussi les timers d'items enregistres par live_recorder.py (live_*.json des 3 derniers jours)."""
    here = Path(__file__).resolve().parent
    dirs = {Path(out_dir).resolve(), (here / "exports").resolve(), (Path.cwd() / "exports").resolve()}
    files = sorted({f.resolve() for d in dirs if d.is_dir() for f in d.glob("live_*.json")
                    if time.time() - f.stat().st_mtime < 3 * 86400})
    sent = 0
    for f in files:
        try:
            live = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            print(f"[!] {f.name} illisible, ignore.")
            continue
        if not isinstance(live, dict) or "recordedAt" not in live:
            continue
        err = upload(site, ticket, live, "live")
        if err:
            print(f"[!] Echec de l'envoi de {f.name} : {err}")
        else:
            sent += 1
    if sent:
        print(f"{sent} enregistrement(s) live envoye(s) (timers d'items).")


def main():
    ap = argparse.ArgumentParser(description="Export de parties LoL via le client local")
    ap.add_argument("--game-id", type=int)
    ap.add_argument("--any", action="store_true")
    ap.add_argument("--all", action="store_true", help="exporte toutes les parties perso recentes")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--lockfile")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parent.parent / "exports"))
    ap.add_argument("--all-items", action="store_true")
    ap.add_argument("--no-ddragon", action="store_true")
    ap.add_argument("--from-raw", action="store_true",
                    help="refait les resumes depuis les donnees brutes deja exportees (exports/brut), sans le client")
    ap.add_argument("--protocol", help="lien lolteam://export?site=...&t=... (bouton de la page Importer)")
    args = ap.parse_args()
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    # Lance depuis le site : toutes les parties perso recentes, puis envoi direct.
    site = ticket = None
    if args.protocol:
        q = urllib.parse.parse_qs(urllib.parse.urlparse(args.protocol).query)
        site, ticket = (q.get("site") or [""])[0], (q.get("t") or [""])[0]
        if not site or not ticket:
            sys.exit("[x] Lien d'export incomplet : relance l'export depuis la page Importer du site.")
        if not allowed_site(site):
            sys.exit(f"[x] Envoi refuse : {site} n'est pas un site connu. Ajoute son adresse dans scripts/site.txt si c'est bien le tien.")
        args.all = True
        print(f"Export vers {site}" + "\n")

    if args.from_raw:
        raw = Path(args.out) / "brut"
        ids = [args.game_id] if args.game_id else sorted(int(f.stem.split("_")[1]) for f in raw.glob("game_*.json"))
        if not ids:
            sys.exit(f"[x] Aucune donnee brute dans {raw}.")
        dd = ({}, {}, set(), set()) if args.no_ddragon else load_ddragon()
        lcu = RawFiles(raw)
        sent = 0
        for game_id in ids:
            prev = Path(args.out) / f"summary_{game_id}.json"
            me_name = json.loads(prev.read_text(encoding="utf-8")).get("me", "") if prev.exists() else ""
            summary = export_game(lcu, game_id, args, dd, me_name)
            print()
            if site and summary:
                err = upload(site, ticket, summary)
                print(f"[!] Echec de l'envoi de la partie {game_id} : {err}" if err else f"Partie {game_id} envoyee au site.")
                sent += 0 if err else 1
        if site:
            upload_lives(site, ticket, args.out)
            print(f"=== {sent} partie(s) envoyee(s) au site ===")
        return

    creds = find_credentials(args.lockfile)
    if not creds:
        sys.exit("[x] Client LoL introuvable. Lance le client (connecte), ou passe --lockfile <chemin>.")
    lcu = LCU(*creds)

    try:
        me = lcu.get("/lol-summoner/v1/current-summoner")
        games = lcu.get("/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=20")
    except (urllib.error.URLError, ConnectionError) as e:
        sys.exit(f"[x] Impossible de joindre le client ({e}). Est-il bien connecte ?")
    games = (games.get("games") or {}).get("games") or []
    print(f"Connecte en tant que {me.get('gameName') or me.get('displayName')} - {len(games)} parties recentes\n")

    if args.list:
        for g in games:
            date = datetime.fromtimestamp(g["gameCreation"] / 1000).strftime("%d/%m %H:%M")
            print(f"  {g['gameId']}  {date}  {g.get('gameType', '?'):<14} {g.get('gameMode', '?'):<10} "
                  f"{g.get('gameDuration', 0) // 60} min")
        return

    pool = games if args.any else [g for g in games if g.get("gameType") == "CUSTOM_GAME"
                                   and g.get("gameMode") != "PRACTICETOOL"]
    if args.game_id:
        ids = [args.game_id]
    elif not pool:
        sys.exit("[x] Aucune partie personnalisee dans les 20 dernieres. Essaie --any ou --list.")
    elif args.all:
        ids = [g["gameId"] for g in sorted(pool, key=lambda g: g["gameCreation"])]
    else:
        ids = [max(pool, key=lambda g: g["gameCreation"])["gameId"]]

    dd = ({}, {}, set(), set()) if args.no_ddragon else load_ddragon()
    me_name = me.get("gameName") or me.get("displayName")
    if me.get("tagLine"):
        me_name += "#" + me["tagLine"]
    sent, failed = 0, []
    for game_id in ids:
        summary = export_game(lcu, game_id, args, dd, me_name)
        print()
        if site and summary:
            err = upload(site, ticket, summary)
            if err:
                failed.append(f"{game_id} : {err}")
            else:
                sent += 1
    if site:
        upload_lives(site, ticket, args.out)
        print(f"=== {sent} partie(s) envoyee(s) au site ===")
        for f in failed:
            print(f"[!] Echec de l'envoi de la partie {f}")
        if failed:
            sys.exit(1)


class RawFiles:
    """Remplace le client : relit les données brutes déjà exportées (exports/brut)."""
    def __init__(self, folder):
        self.folder = folder

    def get(self, path):
        gid = path.rstrip("/").split("/")[-1]
        kind = "timeline" if "game-timelines" in path else "game"
        f = self.folder / f"{kind}_{gid}.json"
        if not f.exists():
            raise urllib.error.HTTPError(path, 404, "absent des donnees brutes", None, None)
        return json.loads(f.read_text(encoding="utf-8"))


def export_game(lcu, game_id, args, dd, me_name):
    game = lcu.get(f"/lol-match-history/v1/games/{game_id}")
    timeline = None
    try:
        timeline = lcu.get(f"/lol-match-history/v1/game-timelines/{game_id}")
        timeline = timeline.get("info", timeline)  # au cas ou le format serait type Match-V5
    except urllib.error.HTTPError as e:
        print(f"[!] Timeline indisponible pour cette partie (HTTP {e.code}).")

    item_names, champ_names, minor, final = dd
    names = player_names(game)
    parts = game.get("participants", [])
    frames = (timeline or {}).get("frames") or []
    roles, role_src = infer_roles(parts, frames)
    if role_src == "timeline":
        print("[i] Roles deduits des positions en debut de partie (2-10 min).")
    pairs = pair_opponents(parts, roles)

    # --- en-tete
    date = datetime.fromtimestamp(game["gameCreation"] / 1000).strftime("%d/%m/%Y %H:%M")
    print(f"=== Partie {game_id} - {date} - {game.get('gameType')} - {game.get('gameDuration', 0) // 60} min ===")

    # --- first blood
    fb_killer = next((p for p in parts if (p.get("stats") or {}).get("firstBloodKill")), None)
    fb_event = None
    builds, events = extract_builds(frames)
    for e in events:
        if e.get("type") == "CHAMPION_KILL":
            fb_event = e
            break
    first_blood = None
    if fb_killer or fb_event:
        killer_id = fb_killer["participantId"] if fb_killer else fb_event.get("killerId")
        first_blood = {"killer": killer_id}
        line = f"First blood : {names.get(killer_id, killer_id)}"
        if fb_event:
            first_blood.update(time_ms=fb_event["timestamp"], victim=fb_event.get("victimId"),
                               assists=fb_event.get("assistingParticipantIds", []))
            line += f" sur {names.get(fb_event.get('victimId'), '?')} a {mmss(fb_event['timestamp'])}"
            if first_blood["assists"]:
                line += " (assist : " + ", ".join(names.get(a, str(a)) for a in first_blood["assists"]) + ")"
        print(line)

    # --- gold @15
    f15 = frame_at(frames, 15) if frames else None
    pf15 = (f15 or {}).get("participantFrames") or {}

    def pf(pid):
        return pf15.get(str(pid)) or pf15.get(pid) or {}

    # --- gold @25 et solo kills / deaths (kill sans aucune assistance)
    f25 = frame_at(frames, 25) if frames else None
    pf25 = (f25 or {}).get("participantFrames") or {}

    def gold25(pid):
        return (pf25.get(str(pid)) or pf25.get(pid) or {}).get("totalGold")

    solo_k, solo_d = {}, {}
    for e in events:
        if e.get("type") == "CHAMPION_KILL" and e.get("killerId") and not e.get("assistingParticipantIds"):
            solo_k[e["killerId"]] = solo_k.get(e["killerId"], 0) + 1
            solo_d[e.get("victimId")] = solo_d.get(e.get("victimId"), 0) + 1

    # --- déroulé de la partie : kills et objectifs horodatés (pour le graphique de l'app)
    team_of = {p["participantId"]: p["teamId"] for p in parts}
    champ_of = {p["participantId"]: p["championId"] for p in parts}
    timeline_events = []
    for e in events:
        t, kind = round(e.get("timestamp", 0) / 1000), e.get("type")
        if kind == "CHAMPION_KILL":
            k, v = e.get("killerId"), e.get("victimId")
            team = team_of.get(k) if k else (300 - team_of.get(v, 100))  # exécuté : point pour l'équipe adverse
            pos = e.get("position") or {}
            timeline_events.append({"t": t, "type": "kill", "team": team, "killer": champ_of.get(k), "victim": champ_of.get(v),
                                    "assists": [champ_of.get(a) for a in e.get("assistingParticipantIds") or []],
                                    "x": pos.get("x"), "y": pos.get("y")})
        elif kind == "ELITE_MONSTER_KILL":
            team = e.get("killerTeamId") or team_of.get(e.get("killerId"))
            timeline_events.append({"t": t, "type": (e.get("monsterType") or "").lower(),
                                    "sub": e.get("monsterSubType") or None, "team": team})
        elif kind == "BUILDING_KILL":
            lost = e.get("teamId")
            timeline_events.append({"t": t, "type": "tower" if e.get("buildingType") == "TOWER_BUILDING" else "inhib",
                                    "lane": e.get("laneType"), "tier": e.get("towerType"),
                                    "team": 300 - lost if lost in (100, 200) else None})

    summary_players = []
    print("\nJoueur                     Champion        Role  KDA       Gold@15  Diff@15  CS@15")
    for p in sorted(parts, key=lambda p: (p["teamId"], p["participantId"])):
        pid, st = p["participantId"], p.get("stats") or {}
        champ = champ_names.get(p["championId"], str(p["championId"]))
        role = roles.get(pid, "-")
        g15, opp = pf(pid).get("totalGold"), pf(pairs.get(pid)).get("totalGold")
        diff = g15 - opp if g15 is not None and opp is not None else None
        cs15 = (pf(pid).get("minionsKilled", 0) + pf(pid).get("jungleMinionsKilled", 0)) if f15 else None
        kda = f"{st.get('kills', 0)}/{st.get('deaths', 0)}/{st.get('assists', 0)}"
        team = "BLEU" if p["teamId"] == 100 else "ROUGE"
        print(f"[{team:<5}] {names.get(pid, pid)[:18]:<18} {champ[:15]:<15} {role:<5} {kda:<9} "
              f"{g15 if g15 is not None else 'n/a':>7}  {f'{diff:+d}' if diff is not None else 'n/a':>7}  "
              f"{cs15 if cs15 is not None else 'n/a':>5}")
        build = [(t, i) for t, i in builds.get(pid, []) if args.all_items or i not in minor]
        summary_players.append({
            "participantId": pid, "name": names.get(pid), "team": p["teamId"], "win": st.get("win"),
            "championId": p["championId"], "champion": champ, "role": roles.get(pid),
            "kills": st.get("kills"), "deaths": st.get("deaths"), "assists": st.get("assists"),
            "firstBloodKill": st.get("firstBloodKill"), "firstBloodAssist": st.get("firstBloodAssist"),
            "goldAt15": g15, "goldDiffAt15": diff, "csAt15": cs15,
            "goldDiffAt25": (gold25(pid) - gold25(pairs.get(pid)))
            if f25 and gold25(pid) is not None and gold25(pairs.get(pid)) is not None else None,
            "soloKills": solo_k.get(pid, 0) if frames else None,
            "soloDeaths": solo_d.get(pid, 0) if frames else None,
            "cs": st.get("totalMinionsKilled", 0) + st.get("neutralMinionsKilled", 0),
            "goldEarned": st.get("goldEarned"),
            "damage": st.get("totalDamageDealtToChampions"),
            "visionScore": st.get("visionScore"),
            "wardsPlaced": st.get("wardsPlaced"),
            "wardsKilled": st.get("wardsKilled"),
            "controlWards": st.get("visionWardsBoughtInGame"),
            "spells": [p.get("spell1Id"), p.get("spell2Id")],
            "level": st.get("champLevel"),
            # runes : clé de voûte (perk0), les 6 runes, arbre principal et arbre secondaire
            "runes": {"keystone": st.get("perk0"), "primary": st.get("perkPrimaryStyle"), "sub": st.get("perkSubStyle"),
                      "perks": [st.get(f"perk{i}") for i in range(6) if st.get(f"perk{i}")]},
            "roleBoundItem": st.get("roleBoundItem") or None,  # emplacement de la quête de rôle
            # or total du joueur à chaque minute (graphique de répartition de l'or au fil de la game)
            "goldFrames": [((f.get("participantFrames") or {}).get(str(pid)) or {}).get("totalGold") or 0 for f in frames],
            # position sur la carte à chaque minute (stats de placement : zones, proximité, carte de chaleur)
            "posFrames": [[(pframe(f, pid).get("position") or {}).get("x", 0), (pframe(f, pid).get("position") or {}).get("y", 0)]
                          for f in frames],
            "build": [{"time_ms": t, "time": mmss(t), "itemId": i, "item": item_names.get(i)} for t, i in build],
            "finalItems": [{"itemId": i, "item": item_names.get(i)}
                           for i in (st.get(f"item{k}", 0) for k in range(7)) if i],
        })
    if frames and not f15:
        print("[i] Partie de moins de 15 min : pas de stats @15.")

    # --- builds
    if not any(builds.values()):
        # La timeline du client (LCU) ne contient pas les achats : seulement kills, objectifs, batiments.
        print("\nBuild final (la timeline du client ne contient pas les timers d'achat) :")
        for sp in summary_players:
            print(f"- {sp['name']} ({sp['champion']}) : "
                  + ", ".join(str(i["item"] or i["itemId"]) for i in sp["finalItems"]))
    elif frames:
        print("\nBuilds (* = item fini) :")
        for sp in summary_players:
            items = "  ".join(f"{b['time']} {b['item'] or b['itemId']}{'*' if b['itemId'] in final else ''}"
                              for b in sp["build"])
            print(f"- {sp['name']} ({sp['champion']}) : {items or 'aucun achat'}")
    if not frames:
        print("\n[!] Pas de timeline -> pas de gold@15 pour cette partie.")

    # --- sauvegarde
    out = Path(args.out)
    raw = out / "brut"  # données brutes du client, inutiles pour l'import
    raw.mkdir(parents=True, exist_ok=True)
    (raw / f"game_{game_id}.json").write_text(json.dumps(game, ensure_ascii=False, indent=2), encoding="utf-8")
    if timeline:
        (raw / f"timeline_{game_id}.json").write_text(json.dumps(timeline, ensure_ascii=False, indent=2),
                                                      encoding="utf-8")
    summary = {"gameId": game_id, "me": me_name, "date": game["gameCreation"], "gameType": game.get("gameType"),
               "durationSec": game.get("gameDuration"), "hasTimeline": bool(frames),
               "patch": ".".join(str(game.get("gameVersion", "")).split(".")[:2]),
               "events": timeline_events,
               "bans": {str(t.get("teamId")): [b.get("championId") for b in (t.get("bans") or []) if b.get("championId", -1) > 0]
                        for t in game.get("teams", [])},
               "firstBlood": first_blood, "players": summary_players}
    (out / f"summary_{game_id}.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nJSON enregistres dans {out.resolve()}")
    return summary


if __name__ == "__main__":
    main()
