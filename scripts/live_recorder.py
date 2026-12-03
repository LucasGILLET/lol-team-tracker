#!/usr/bin/env python3
"""
live_recorder.py - Enregistre en direct les timers d'achat d'items de TOUS les joueurs
pendant une partie LoL (perso, scrim, normale...), via la Live Client Data API du jeu.

Prerequis : Python 3.8+, aucune lib externe. A lancer sur le PC d'un joueur de la partie
(ou d'un spectateur), AVANT ou PENDANT la game. Le script attend que la partie demarre,
enregistre, puis sauvegarde tout seul quand la partie se termine (ou sur Ctrl+C).

Usage :
    python live_recorder.py                  # sondage toutes les 2 s
    python live_recorder.py --interval 1     # plus precis, un peu plus de requetes
    python live_recorder.py --all-items      # garde aussi potions, wards, trinkets
    python live_recorder.py --out exports    # dossier de sortie (defaut : ./exports)

Precision : un achat est date a +/- l'intervalle de sondage (2 s par defaut), en temps de jeu.
Limite : le gold des AUTRES joueurs n'est pas expose par cette API (seulement le tien) ;
le gold@15 de tout le monde se recupere apres la partie avec scrim_export.py.
"""
import argparse
import json
import ssl
import sys
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime
from pathlib import Path

API = "https://127.0.0.1:2999/liveclientdata/allgamedata"
TRINKETS = {3340, 3363, 3364, 3330}  # balise, lentille, alteration, epouvantail de Fiddle
UNDO_WINDOW = 10.0  # s de jeu : item achete puis disparu aussi vite = annule / fusionne aussitot

# Le jeu sert l'API en HTTPS avec un certificat auto-signe, uniquement en local.
CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def fetch():
    """Donnees de la partie en cours, ou None si aucune partie n'est en cours / chargement."""
    try:
        with urllib.request.urlopen(API, context=CTX, timeout=3) as r:
            data = json.loads(r.read().decode("utf-8"))
        return data if data.get("allPlayers") and "gameData" in data else None
    except (urllib.error.URLError, ConnectionError, TimeoutError, ValueError, OSError):
        return None


def mmss(sec):
    s = int(sec)
    return f"{s // 60:02d}:{s % 60:02d}"


def player_key(p):
    return p.get("riotId") or p.get("summonerName") or p.get("championName")


class Recorder:
    def __init__(self, all_items):
        self.all_items = all_items
        self.players = {}     # key -> infos fixes
        self.inventory = {}   # key -> Counter(itemID)
        self.purchases = {}   # key -> [ {time, itemId, item} ]
        self.removals = {}    # key -> [ {time, itemId, item} ] (vendu / fusionne / consomme)
        self.snapshots = []   # une photo par minute
        self.events = []
        self.last_minute = -1
        self.game_time = 0.0
        self.game_mode = None
        self.started_at = datetime.now()

    def keep(self, it):
        return self.all_items or not (it.get("consumable") or it.get("itemID") in TRINKETS)

    def update(self, data):
        self.game_time = float(data["gameData"].get("gameTime", 0))
        self.game_mode = data["gameData"].get("gameMode")
        t = self.game_time

        for p in data["allPlayers"]:
            key = player_key(p)
            if key not in self.players:
                self.players[key] = {"name": key, "champion": p.get("championName"),
                                     "team": p.get("team"), "position": p.get("position") or None,
                                     # skin joue (numero du skin du champion, 0 = skin de base)
                                     "skin": p.get("skinID"), "skinName": p.get("skinName") or None}
                self.inventory[key] = Counter()
                self.purchases[key] = []
                self.removals[key] = []
                # premiere lecture : les items deja presents sont dates "au plus tard" maintenant
            names = {it["itemID"]: it.get("displayName") for it in p.get("items", [])}
            # count = nombre d'exemplaires (ex : 2 Lames de Doran)
            now = Counter()
            for it in p.get("items", []):
                if self.keep(it):
                    now[it["itemID"]] += 1
            before = self.inventory[key]

            for item_id, n in (now - before).items():          # nouveaux items
                for _ in range(n):
                    self.purchases[key].append({"time": round(t, 1), "itemId": item_id,
                                                "item": names.get(item_id)})
                    print(f"[{mmss(t)}] {self.players[key]['champion']:<12} + {names.get(item_id, item_id)}")
            for item_id, n in (before - now).items():          # items disparus
                for _ in range(n):
                    recent = [x for x in self.purchases[key]
                              if x["itemId"] == item_id and t - x["time"] <= UNDO_WINDOW]
                    if recent:  # achat annule (ou composant fusionne dans la foulee) -> on l'efface
                        self.purchases[key].remove(recent[-1])
                    else:
                        self.removals[key].append({"time": round(t, 1), "itemId": item_id,
                                                   "item": self._last_name(key, item_id)})
            self.inventory[key] = now

        # photo par minute (scores, niveau, items ; gold seulement pour le joueur local)
        minute = int(t // 60)
        if minute > self.last_minute:
            self.last_minute = minute
            active = data.get("activePlayer") or {}
            self.snapshots.append({
                "minute": minute, "time": round(t, 1),
                "activePlayer": {"name": active.get("riotId") or active.get("summonerName"),
                                 "currentGold": active.get("currentGold")},
                "players": {player_key(p): {"level": p.get("level"), **(p.get("scores") or {}),
                                            "items": [it["itemID"] for it in p.get("items", [])]}
                            for p in data["allPlayers"]},
            })

        # evenements du jeu (FirstBlood, ChampionKill, DragonKill, TurretKilled...) deja horodates
        evs = (data.get("events") or {}).get("Events") or []
        if len(evs) > len(self.events):
            for e in evs[len(self.events):]:
                if e.get("EventName") == "FirstBlood":
                    print(f"[{mmss(e.get('EventTime', 0))}] FIRST BLOOD : {e.get('Recipient')}")
            self.events = evs

    def _last_name(self, key, item_id):
        for x in reversed(self.purchases[key]):
            if x["itemId"] == item_id:
                return x["item"]
        return None

    def save(self, out_dir):
        out = Path(out_dir)
        out.mkdir(parents=True, exist_ok=True)
        path = out / f"live_{self.started_at:%Y%m%d_%H%M%S}.json"
        fb = next((e for e in self.events if e.get("EventName") == "FirstBlood"), None)
        result = {
            "recordedAt": self.started_at.isoformat(timespec="seconds"),
            "gameMode": self.game_mode, "lastGameTime": round(self.game_time, 1),
            "firstBlood": {"player": fb.get("Recipient"), "time": fb.get("EventTime")} if fb else None,
            "players": [{**info, "purchases": self.purchases[k], "removals": self.removals[k]}
                        for k, info in self.players.items()],
            "snapshots": self.snapshots, "events": self.events,
        }
        path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        return path

    def print_summary(self):
        print("\n=== Builds avec timers ===")
        for team in ("ORDER", "CHAOS"):
            print(f"\n-- Equipe {'BLEUE' if team == 'ORDER' else 'ROUGE'} --")
            for k, info in self.players.items():
                if info["team"] == team:
                    items = "  ".join(f"{mmss(x['time'])} {x['item'] or x['itemId']}" for x in self.purchases[k])
                    print(f"{info['champion']} ({info['name']}) : {items or 'aucun achat'}")


def main():
    ap = argparse.ArgumentParser(description="Enregistre les timers d'items en direct")
    ap.add_argument("--interval", type=float, default=2.0)
    ap.add_argument("--all-items", action="store_true")
    ap.add_argument("--out", default="exports")
    args = ap.parse_args()
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    print("En attente d'une partie... (Ctrl+C pour quitter)")
    rec, misses = None, 0
    try:
        while True:
            data = fetch()
            if data:
                misses = 0
                if rec is None:
                    rec = Recorder(args.all_items)
                    print(f"Partie detectee ({data['gameData'].get('gameMode')}) - enregistrement en cours.\n")
                rec.update(data)
                if rec.last_minute >= 0 and int(rec.game_time) % 60 < args.interval:
                    rec.save(args.out)  # sauvegarde de securite chaque minute
            elif rec is not None:
                misses += 1
                if misses * args.interval >= 10:  # API muette depuis 10 s -> partie terminee
                    break
            time.sleep(args.interval)
    except KeyboardInterrupt:
        print("\nArret demande.")

    if rec is None:
        print("Aucune partie enregistree.")
        return
    rec.print_summary()
    print(f"\nEnregistre dans {rec.save(args.out).resolve()}")


if __name__ == "__main__":
    main()
