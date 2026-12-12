"""Créneaux de publication « intelligents » : quelques clips par jour, aux heures où le public est là.

Partagé par clipbot.py (décide s'il faut publier) et web.py (affiche le prochain créneau).
Uniquement la bibliothèque standard.
"""
import zlib
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Paris")

# Heures où le public des clips de streamers (beaucoup d'ados et de jeunes adultes) est sur son téléphone :
# pause de midi, sortie des cours, avant et après le dîner, et en fin de soirée.
DEFAULT_SLOTS = {
    "semaine": ["12:30", "17:00", "18:30", "20:00", "21:30"],
    "weekend": ["11:30", "14:00", "17:00", "19:30", "21:30"],
}
JITTER_MIN = 10          # ± 10 min chaque jour, pour ne pas publier pile à la même minute (moins « robot »)
CATCH_UP_HOURS = 3       # un créneau raté depuis plus de 3 h n'est pas rattrapé
MIN_GAP_MIN = 45         # jamais deux clips à moins de 45 min
PREP_MIN = 20            # on commence à préparer (montage) 20 min avant : le clip sort pile à l'heure


def mode(cfg):
    return (cfg.get("schedule") or {}).get("mode", "creneaux")


def parse_slots(text):
    """« 12:30, 17h, 20h15 » -> ["12:30", "17:00", "20:15"] (triés, valides seulement)."""
    out = []
    for part in str(text or "").replace(";", ",").replace(" ", ",").split(","):
        p = part.strip().lower().replace("h", ":")
        if not p:
            continue
        h, _, m = p.partition(":")
        try:
            h, m = int(h), int(m or 0)
        except ValueError:
            continue
        if 0 <= h <= 23 and 0 <= m <= 59:
            out.append(f"{h:02d}:{m:02d}")
    return sorted(set(out))


def slots_for(cfg, day):
    """Créneaux (datetime Paris) d'une journée, avec leur petit décalage du jour."""
    key = "weekend" if day.weekday() >= 5 else "semaine"
    raw = ((cfg.get("schedule") or {}).get("slots") or {}).get(key) or DEFAULT_SLOTS[key]
    out = []
    for i, s in enumerate(parse_slots(",".join(raw) if isinstance(raw, list) else raw)):
        h, m = map(int, s.split(":"))
        j = zlib.crc32(f"{day.isoformat()}-{i}".encode()) % (2 * JITTER_MIN + 1) - JITTER_MIN
        out.append(datetime(day.year, day.month, day.day, h, m, tzinfo=TZ) + timedelta(minutes=j))
    return sorted(out)


def status(cfg, posted_since, last_post, now=None):
    """(faut-il publier maintenant ?, heure du prochain créneau).
    posted_since(dt_utc) -> nombre de clips publiés depuis dt ; last_post -> datetime UTC ou None."""
    now = now or datetime.now(TZ)
    today = slots_for(cfg, now.date())
    # créneaux passés depuis moins de 3 h : chacun doit avoir eu son clip (les plus vieux sont abandonnés)
    # + le créneau qui arrive dans moins de 20 min : on prépare le clip maintenant, il partira à l'heure
    window = [s for s in today if s <= now + timedelta(minutes=PREP_MIN)
              and now - s <= timedelta(hours=CATCH_UP_HOURS)]
    if window and posted_since(window[0].astimezone(timezone.utc)) < len(window):
        if last_post and now - last_post < timedelta(minutes=MIN_GAP_MIN):
            return False, last_post.astimezone(TZ) + timedelta(minutes=MIN_GAP_MIN)
        # heure de publication : le créneau à remplir (pas avant), au plus tôt maintenant
        todo = window[posted_since(window[0].astimezone(timezone.utc))]
        return True, max(now, todo)
    nxt = next((s for s in today if s > now), None)
    if nxt is None:
        for d in range(1, 8):
            nd = slots_for(cfg, (now + timedelta(days=d)).date())
            if nd:
                nxt = nd[0]
                break
    return False, nxt


def describe(dt, now=None):
    now = now or datetime.now(TZ)
    if dt is None:
        return "aucun créneau"
    dt = dt.astimezone(TZ)
    if dt.date() == now.date():
        return "vers " + dt.strftime("%H:%M")
    if dt.date() == (now + timedelta(days=1)).date():
        return "demain vers " + dt.strftime("%H:%M")
    return dt.strftime("%d/%m vers %H:%M")
