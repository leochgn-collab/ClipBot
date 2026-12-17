#!/usr/bin/env python3
"""Reels animés : le personnage RedifStream présente des outils de Claude et des plugins.

À chaque créneau choisi (Réglages → Reels animés), ClipBot :
  1. prend un script (bibliothèque reels_scripts.json + tes scripts, ou ton IA locale Ollama si tu l'as réglée) ;
  2. fait la voix off (edge-tts, voix française gratuite) avec le minutage de chaque mot ;
  3. anime le personnage dans Chromium (reels/template.html), image par image ;
  4. assemble la vidéo 1080×1920 avec ffmpeg et la range dans « À publier » (mode manuel).

    python reels.py -c config.yaml           # fabrique un reel maintenant (test)
"""

import asyncio
import json
import logging
import random
import re
import shutil
import subprocess
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

log = logging.getLogger("clipbot")
BASE = Path(__file__).resolve().parent
LIBRARY = BASE / "reels_scripts.json"        # scripts fournis avec ClipBot
PERSO = BASE / "reels_perso.json"            # tes scripts (ajoutés depuis l'interface)
TEMPLATE = BASE / "reels" / "template.html"
FPS = 30
PANEL_TYPES = {"liste", "horloge", "chat", "terminal", "fichier", "navigateur"}
POSES = {"montre", "surpris", "dort", "salue", "reflechit", "telephone", "triste", "enerve", "content", "tape"}
THEMES = ["nuit", "jour", "gaming", "coucher", "bureau", "menthe"]    # ambiances (reels/template.html)


def resolve(p):
    p = Path(p)
    return p if p.is_absolute() else BASE / p


def rcfg(cfg):
    return cfg.get("reels") or {}


# --------------------------------------------------------------------------
# Scripts
# --------------------------------------------------------------------------
def _load(path):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def all_scripts():
    """Bibliothèque + tes scripts, chacun vérifié (les scripts invalides sont ignorés)."""
    out = []
    for s in _load(LIBRARY) + [dict(x, source="perso") for x in _load(PERSO) if isinstance(x, dict)]:
        if s.get("format") == "film" and s.get("plans") and "hook" not in s:
            s["hook"] = {"lines": s["plans"][0].get("titre") or [s["id"]]}      # pour les listes et l'historique
        err = check_script(s)
        if err:
            log.warning("Script de reel « %s » ignoré : %s", s.get("id", "?"), err)
        else:
            out.append(s)
    return out


def check_script(s):
    """Renvoie un message d'erreur, ou None si le script est utilisable."""
    if not isinstance(s, dict) or not re.fullmatch(r"[a-z0-9-]{2,60}", str(s.get("id", ""))):
        return "id manquant (lettres minuscules, chiffres et tirets)"
    if s.get("format") == "film":
        pass
    hook = s.get("hook") or {}
    if s.get("format") != "film" and not (isinstance(hook.get("lines"), list) and len(hook["lines"]) == 3 and hook.get("voice")):
        return "accroche : 3 lignes (« lines ») et une phrase (« voice ») obligatoires"
    if s.get("format") == "film":                        # film : une suite de plans courts
        plans = s.get("plans") or []
        if not 3 <= len(plans) <= 18:
            return "un film a de 3 à 18 plans"
        for i, pl in enumerate(plans, 1):
            if pl.get("plan") not in ("large", "moyen", "gros", "tres_gros", "ecran"):
                return f"plan {i} : « plan » = large, moyen, gros, tres_gros ou ecran"
            if pl.get("qui") and pl["qui"] not in (s.get("persos") or {}) and pl["qui"] != "voix":
                return f"plan {i} : personnage « {pl['qui']} » absent de « persos »"
        if not (s.get("plans")[0].get("titre")):
            return "le 1er plan doit avoir un « titre » (accroche, 3 lignes)"
        return None
    steps = s.get("steps") or []
    if not 1 <= len(steps) <= (10 if s.get("format") == "sms" else 5):
        return "de 1 à 5 étapes (10 messages pour une conversation)"
    for i, st in enumerate(steps, 1):
        if s.get("format") == "sms":                   # conversation : chaque étape = un message
            if not st.get("text") or st.get("side") not in ("moi", "autre"):
                return f"message {i} : « text » et « side » (moi / autre) obligatoires"
            continue
        if (not st.get("title") and s.get("format") != "sketch") or not st.get("voice"):
            return f"étape {i} : « title » et « voice » obligatoires"
        if len(st["voice"]) > 220:
            return f"étape {i} : phrase trop longue (220 caractères max)"
        p = st.get("panel") or {}
        if s.get("format") == "sketch" and not p:
            continue                       # sketch : une scène peut n'avoir que le personnage
        if p.get("type") not in PANEL_TYPES:
            return f"étape {i} : panneau inconnu ({p.get('type')}), au choix : {', '.join(sorted(PANEL_TYPES))}"
        if st.get("pose") and st["pose"] not in POSES:
            return f"étape {i} : pose inconnue ({st['pose']})"
    cta = s.get("cta") or {}
    if not (isinstance(cta.get("lines"), list) and len(cta["lines"]) == 3 and cta.get("voice")):
        return "fin : 3 lignes (« lines ») et une phrase (« voice ») obligatoires"
    return None


def state_file(cfg):
    return resolve(cfg.get("work_dir", "work")) / "reels_state.json"


def load_state(cfg):
    try:
        return json.loads(state_file(cfg).read_text())
    except (OSError, ValueError):
        return {"used": [], "made": []}


def save_state(cfg, st):
    f = state_file(cfg)
    f.parent.mkdir(parents=True, exist_ok=True)
    st["made"] = st.get("made", [])[-200:]
    f.write_text(json.dumps(st, ensure_ascii=False, indent=1))


FACTS = """Fonctions de Claude que tu peux citer (n'invente rien d'autre) :
- Connecteurs : relier Claude à Gmail, Google Drive, Google Agenda, Notion, Slack, GitHub… pour qu'il y cherche l'info.
- Skills : des instructions enregistrées pour qu'il refasse une tâche toujours de la même façon.
- Plugins : des packs qui regroupent skills, commandes et connecteurs (vente, juridique, finance, marketing…).
- Tâches planifiées : une tâche qui se lance toute seule à l'heure choisie (ex. chaque matin).
- Projets : regrouper conversations, fichiers et instructions par sujet.
- Mémoire : Claude retient le contexte d'une conversation à l'autre ; réglable et désactivable.
- Fichiers : il crée de vrais fichiers Excel, PowerPoint, Word et PDF.
- Artifacts : il crée des mini-applis et pages web qu'on peut partager par lien.
- Recherche web et mode Recherche (rapport complet avec sources).
- Claude Code : agent de code dans le terminal qui lit le projet, corrige, lance les tests, fait les commits.
- Claude in Chrome : extension qui agit dans le navigateur (cliquer, remplir) avec ta permission.
- MCP : standard ouvert créé par Anthropic pour brancher Claude sur n'importe quel outil.
- Mode vocal dans l'appli mobile."""


def llm_script(cfg, used_ids, topic=None):
    """Demande un nouveau script à ton IA locale (Ollama). Renvoie None si pas réglé ou raté."""
    llm = rcfg(cfg).get("llm") or {}
    url, model = (llm.get("url") or "").rstrip("/"), llm.get("model") or ""
    if not url or not model:
        return None
    theme = rcfg(cfg).get("theme", "tech")
    example = next((x for x in _load(LIBRARY) if x.get("theme", "claude") == (theme if theme != "tous" else "tech")),
                   (_load(LIBRARY) or [{}])[0])
    sujet = ("des astuces tech du quotidien utiles à tout le monde (téléphone, ordinateur, Wi-Fi, sécurité, "
             "arnaques). Ne donne que des astuces exactes et vérifiables, valables aujourd'hui.\n"
             if theme != "claude" else
             "les outils de Claude (l'IA d'Anthropic) et ses plugins.\n" + FACTS + "\n")
    prompt = (
        "Tu écris le script d'un reel Instagram/TikTok de 25 secondes, en français, ton direct et clair, sur "
        + sujet + "\n"
        + (f"Sujet imposé : {topic}\n" if topic else "") +
        "Réponds UNIQUEMENT avec un objet JSON au même format que cet exemple"
        + ("" if topic else f", avec un sujet DIFFÉRENT de ceux-ci : {', '.join(used_ids[-30:]) or 'aucun'}") + ".\n"
        "Règles : « id » en minuscules avec tirets ; hook.lines = 3 lignes courtes (la 2e en MAJUSCULES, 1 à 2 mots) ; "
        "3 étapes ; chaque « voice » fait moins de 130 caractères ; panneaux possibles : "
        "liste (items, style « coches » ou « interrupteurs »), horloge (from, to, done), chat (user, reply), "
        "terminal (lines), fichier (name, label), navigateur (url, steps) ; poses : montre, surpris, dort, salue, reflechit.\n\n"
        "Exemple :\n" + json.dumps(example, ensure_ascii=False))
    try:
        r = requests.post(url + "/api/generate", json={"model": model, "prompt": prompt, "format": "json",
                                                       "stream": False, "options": {"temperature": 0.9}},
                          timeout=int(llm.get("timeout", 300)))
        r.raise_for_status()
        s = json.loads(r.json().get("response") or "{}")
    except Exception as e:
        log.warning("IA locale (Ollama) indisponible pour le script : %s", str(e)[:200])
        return None
    s["id"] = re.sub(r"[^a-z0-9-]", "-", str(s.get("id") or "ia").lower())[:40].strip("-") or "ia"
    s["id"] = f"ia-{s['id']}-{datetime.now():%m%d%H%M}"
    err = check_script(s)
    if err:
        log.warning("Script de l'IA locale inutilisable (%s) : on prend la bibliothèque", err)
        return None
    s["source"] = "ia"
    log.info("Script écrit par l'IA locale : %s", s["id"])
    return s


def topic_file(cfg):
    return resolve(cfg.get("work_dir", "work")) / "reel_sujet.txt"


def pick_script(cfg, st, only=None):
    scripts = all_scripts()
    if only == "sujet":                  # sujet libre écrit dans l'interface : l'IA locale écrit le script
        try:
            topic = topic_file(cfg).read_text(encoding="utf-8").strip()[:300]
        except OSError:
            topic = ""
        return llm_script(cfg, st.get("used", []), topic or None) if topic else None
    if only:
        return next((s for s in scripts if s["id"] == only), None)
    s = llm_script(cfg, st.get("used", []))
    if s:
        return s
    theme = rcfg(cfg).get("theme", "plugins")           # thème des reels automatiques
    if theme in ("tech", "claude", "plugins"):
        scripts = [s for s in scripts if s.get("source") == "perso" or s.get("theme", "claude") == theme]
    fresh = [s for s in scripts if s["id"] not in st.get("used", [])]
    if not fresh:
        return None
    perso = [s for s in fresh if s.get("source") == "perso"]     # tes idées passent en premier
    if perso:
        return perso[0]
    # varier : pas le même genre de vidéo que la dernière fois
    last = (st.get("made") or [{}])[-1].get("genre")
    other = [s for s in fresh if s.get("genre") != last]
    return random.choice(other or fresh)


# --------------------------------------------------------------------------
# Voix off (edge-tts) + minutage des mots
# --------------------------------------------------------------------------
def _clean_voice(text):
    text = re.sub(r"[\U0001F000-\U0001FFFF\u2600-\u27BF\uFE0F]", "", str(text))      # pas d'émojis lus à voix haute
    return re.sub(r"\s+", " ", text).strip()


# Dynamisme de la voix : vitesse, hauteur, et respiration entre deux scènes
STYLES = {"calme": ("+0%", "+0Hz", 0.55), "dynamique": ("+15%", "+3Hz", 0.35), "tres": ("+25%", "+6Hz", 0.25)}


async def _tts_one(text, voice, rate, path, pitch="+0Hz"):
    import edge_tts
    words = []
    com = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch, boundary="WordBoundary")
    with open(path, "wb") as f:
        async for ch in com.stream():
            if ch["type"] == "audio":
                f.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                words.append({"w": ch["text"], "s": ch["offset"] / 1e7, "e": (ch["offset"] + ch["duration"]) / 1e7})
    return words


# Voix des personnages du film : (voix, hauteur) — chacun sa voix, pour qu'on les reconnaisse
CHAR_VOICES = {"boss": ("fr-FR-HenriNeural", "-6Hz"), "client": ("fr-FR-HenriNeural", "+4Hz"),
               "pote": ("fr-FR-RemyMultilingualNeural", "+8Hz"), "cliente": ("fr-FR-DeniseNeural", "+0Hz"),
               "mamie": ("fr-FR-VivienneMultilingualNeural", "-4Hz"), "prof": ("fr-FR-DeniseNeural", "-3Hz")}


def voice_envelope(path, fps=FPS):
    """Volume de la voix image par image (0 à 1) : la bouche du personnage suit vraiment ce qu'il dit."""
    from array import array
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "s16le", "-ac", "1", "-ar", "16000", "-"],
                       capture_output=True, timeout=120)
    a = array("h")
    a.frombytes(r.stdout[: len(r.stdout) // 2 * 2])
    step = 16000 // fps
    env = []
    for i in range(0, len(a), step):
        chunk = a[i:i + step]
        if not chunk:
            break
        env.append((sum(x * x for x in chunk[::4]) / max(1, len(chunk[::4]))) ** 0.5)
    top = sorted(env)[int(len(env) * 0.95)] if env else 1
    return [round(min(1.0, e / (top or 1)), 2) for e in env]


def build_film(cfg, script, work):
    """Plans du film : chaque réplique a sa voix, sa durée, ses mots minutés et l'enveloppe de la bouche."""
    rc = rcfg(cfg)
    rate, pitch, gap = STYLES.get(rc.get("style", "dynamique"), STYLES["dynamique"])
    me_voice = rc.get("voice", "fr-FR-RemyMultilingualNeural")
    persos = script.get("persos") or {}
    with_voice = rc.get("voix", True)
    t, shots, audio = 0.0, [], []
    for i, pl in enumerate(script["plans"]):
        sh = dict(pl)
        text = _clean_voice(pl.get("dit", ""))
        words, dur, env, mp3 = [], 0.0, [], None
        if text and with_voice:
            style = (persos.get(pl.get("qui")) or {}).get("style", pl.get("qui"))
            v, ptch = (me_voice, pitch) if style == "moi" else CHAR_VOICES.get(style, (rc.get("voice2", "fr-FR-DeniseNeural"), "+0Hz"))
            mp3 = work / f"voix{i}.mp3"
            try:
                words = asyncio.run(_tts_one(text, v, rate, mp3, ptch))
                dur = media_duration(mp3)
                env = voice_envelope(mp3)
            except Exception as e:
                log.warning("Voix off impossible (%s) : film sans voix", str(e)[:200])
                with_voice, mp3, words, dur, env = False, None, [], 0.0, []
        if text and not dur:
            dur = max(1.0, len(text) / 15.0)
        length = round(max(1.1, float(pl.get("duree") or 0), (dur + gap) if text else 1.4), 3)
        sh.update(t0=round(t, 3), t1=round(t + length, 3), env=env,
                  words=caption_words(text, words, dur) if text else [],
                  nom=(persos.get(pl.get("qui")) or {}).get("nom", pl.get("qui")))
        shots.append(sh)
        audio.append(mp3)
        t += length
    return shots, (audio if any(audio) else [])


def media_duration(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True, timeout=60)
    return float(r.stdout.strip() or 0)


def caption_words(text, words, dur):
    """Mots à afficher (avec la ponctuation du texte) et leur moment.
    Sans minutage de la voix : réparti selon la longueur des mots."""
    shown = []
    for w in text.split():                 # « : », « ? », « ! » restent collés au mot d'avant
        if shown and not re.search(r"\w", w):
            shown[-1] += " " + w
        else:
            shown.append(w)
    if words and len(words) >= 0.6 * len(shown):
        # on recale la ponctuation du texte sur les mots minutés, dans l'ordre
        out, j = [], 0
        for w in shown:
            core = re.sub(r"\W", "", w.lower())
            k = j
            while k < len(words) and re.sub(r"\W", "", words[k]["w"].lower()) != core and k < j + 3:
                k += 1
            if k < len(words) and re.sub(r"\W", "", words[k]["w"].lower()) == core:
                j = k
            ref = words[min(j, len(words) - 1)]
            out.append({"w": w, "s": round(ref["s"], 3), "e": round(ref["e"], 3)})
            if k < len(words) and re.sub(r"\W", "", words[k]["w"].lower()) == core:
                j += 1
        return out
    total = sum(len(w) + 2 for w in shown) or 1
    t, out = 0.15, []
    span = max(0.5, dur - 0.35)
    for w in shown:
        d = span * (len(w) + 2) / total
        out.append({"w": w, "s": round(t, 3), "e": round(t + d * 0.9, 3)})
        t += d
    return out


def build_scenes(cfg, script, work):
    """Voix de chaque scène puis minutage : la scène dure le temps de sa phrase + une respiration."""
    rc = rcfg(cfg)
    voice = rc.get("voice", "fr-FR-RemyMultilingualNeural")
    rate, pitch, gap = STYLES.get(rc.get("style", "dynamique"), STYLES["dynamique"])
    parts = [{"kind": "hook", "lines": script["hook"]["lines"], "voice": script["hook"]["voice"],
              "pose": script["hook"].get("pose", "surpris")}]
    sketch = script.get("format") == "sketch"
    if script.get("format") == "sms":
        parts = [{"kind": "hook", "lines": script["hook"]["lines"], "voice": script["hook"]["voice"]}]
        for st in script["steps"]:
            parts.append({"kind": "msg", "side": st["side"], "text": st["text"], "time": st.get("time"),
                          "shake": st.get("shake", False), "voice": st.get("voice") or st["text"],
                          "voix": "autre" if st["side"] == "autre" else "moi"})
        script = dict(script, steps=[])
    for i, st in enumerate(script["steps"], 1):
        panel = st.get("panel") or None
        if sketch:      # mini-histoire : titre de scène, personne qui parle, émotions
            parts.append({"kind": "scene", "title": st.get("title", ""), "voice": st["voice"], "panel": panel,
                          "speaker": st.get("speaker"), "self": not st.get("speaker"),
                          "speakerColor": st.get("speaker_color"), "voix": "autre" if st.get("speaker") else "moi",
                          "pose": st.get("pose") or "montre"})
            continue
        parts.append({"kind": "step", "step": str(i), "title": st["title"],
                      "sub": st.get("sub", "" if "claude" in st["title"].lower() else "dans Claude"),
                      "voice": st["voice"], "panel": panel,
                      "pose": st.get("pose") or ("dort" if panel["type"] == "horloge" else "montre")})
    cta = script["cta"]
    parts.append({"kind": "cta", "lines": cta["lines"], "voice": cta["voice"], "pose": "salue",
                  "panel": {"type": "cta", "word": cta.get("word", "CLAUDE")}})
    with_voice = rc.get("voix", True)
    t, scenes, audio = 0.0, [], []
    for i, p in enumerate(parts):
        text = _clean_voice(p.pop("voice"))
        words, dur = [], 0.0
        if with_voice:
            mp3 = work / f"voix{i}.mp3"
            try:
                v = rc.get("voice2", "fr-FR-DeniseNeural") if p.get("voix") == "autre" else voice
                words = asyncio.run(_tts_one(text, v, rate, mp3, pitch))
                dur = media_duration(mp3)
                audio.append(mp3)
            except Exception as e:
                log.warning("Voix off impossible (%s) : reel sans voix", str(e)[:200])
                with_voice = False
                audio = []
        if not dur:
            dur = max(2.5, len(text) / 15.0)        # ≈ vitesse de lecture des sous-titres
        length = round(min(9.0, max(1.5 if p["kind"] == "msg" else 2.6, dur + gap)), 3)
        p.update(t0=round(t, 3), t1=round(t + length, 3), words=caption_words(text, words, dur), audio_dur=dur)
        scenes.append(p)
        t += length
    return scenes, (audio if with_voice and len(audio) == len(parts) else [])


# --------------------------------------------------------------------------
# Rendu
# --------------------------------------------------------------------------
def film(scenes, script, work, cfg, theme="nuit"):
    """Filme chaque scène dans Chromium (un fichier par scène), puis les assemble."""
    from playwright.sync_api import sync_playwright
    page_dir = work / "page"
    if not (BASE / "reels" / "template.html").exists():
        raise RuntimeError("dossier reels/ absent dans /opt/clipbot : relance « bash /opt/clipbot-src/update.sh »")
    shutil.copytree(BASE / "reels", page_dir)
    data = {"scenes": scenes, "brand": rcfg(cfg).get("brand", ""), "theme": theme,
            "format": script.get("format"), "contact": script.get("contact"), "avatarColor": script.get("avatar_color")}
    tpl = "template.html"
    if script.get("format") == "film":
        data, tpl = {"persos": script.get("persos") or {}, "shots": scenes}, "film.html"
    html = (page_dir / tpl).read_text(encoding="utf-8").replace(
        "<script>", "<script>window.SCRIPT=" + json.dumps(data, ensure_ascii=False) + ";</script><script>", 1)
    (page_dir / "reel.html").write_text(html, encoding="utf-8")
    files = []
    with sync_playwright() as p:
        args = ["--no-sandbox", "--disable-gpu"]
        try:
            b = p.chromium.launch(args=args)
        except Exception:
            exe = next((x for x in ("/usr/bin/chromium", "/usr/bin/google-chrome") if Path(x).exists()), None)
            if not exe:
                raise
            b = p.chromium.launch(args=args, executable_path=exe)
        try:
            pg = b.new_page(viewport={"width": 1080, "height": 1920})
            pg.goto((page_dir / "reel.html").as_uri())
            pg.wait_for_timeout(500)
            pg.evaluate("document.fonts.ready")
            for i, sc in enumerate(scenes):
                out, tmp = work / f"scene{i}.mp4", work / f"scene{i}.part.mp4"
                n = round((sc["t1"] - sc["t0"]) * FPS)
                ff = subprocess.Popen(
                    ["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg",
                     "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p",
                     "-r", str(FPS), "-f", "mp4", str(tmp)], stdin=subprocess.PIPE)
                for f in range(n):
                    pg.evaluate(f"draw({sc['t0'] + f / FPS})")
                    ff.stdin.write(pg.screenshot(type="jpeg", quality=92))
                ff.stdin.close()
                if ff.wait() != 0:
                    raise RuntimeError(f"ffmpeg a échoué sur la scène {i + 1}")
                tmp.rename(out)
                files.append(out)
                log.info("   scène %d/%d filmée", i + 1, len(scenes))
        finally:
            b.close()
    return files


def assemble(files, scenes, audio, work):
    lst = work / "scenes.txt"
    lst.write_text("".join(f"file '{f.name}'\n" for f in files))
    video = work / "video.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst.name,
                    "-c", "copy", video.name], cwd=work, check=True, timeout=600)
    final = work / "reel.mp4"
    if audio:
        # chaque phrase calée au début de sa scène (complétée par du silence)
        inputs, chains = [], []
        for i, (a, sc) in enumerate(zip(audio, scenes)):
            inputs += ["-i", a.name] if a else ["-f", "lavfi", "-t", f"{sc['t1'] - sc['t0']:.3f}", "-i", "anullsrc=r=44100:cl=mono"]
            chains.append(f"[{i + 1}:a]aresample=44100,apad=whole_dur={sc['t1'] - sc['t0']:.3f},"
                          f"atrim=0:{sc['t1'] - sc['t0']:.3f}[a{i}]")
        mix = ";".join(chains) + ";" + "".join(f"[a{i}]" for i in range(len(audio))) + \
            f"concat=n={len(audio)}:v=0:a=1,loudnorm=I=-14:TP=-1.5[out]"
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", video.name] + inputs + \
              ["-filter_complex", mix, "-map", "0:v", "-map", "[out]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
               "-movflags", "+faststart", "-shortest", final.name]
    else:
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", video.name, "-f", "lavfi", "-i",
               "anullsrc=r=44100:cl=stereo", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac",
               "-shortest", "-movflags", "+faststart", final.name]
    subprocess.run(cmd, cwd=work, check=True, timeout=600)
    return final


def make_reel(cfg, only=None, dry_run=False):
    """Fabrique un reel. Renvoie le chemin de la vidéo prête (ou None)."""
    import clipbot
    st = load_state(cfg)
    script = pick_script(cfg, st, only)
    if not script and only == "sujet":
        msg = ("Sujet libre impossible : il faut ton IA locale (Ollama) réglée dans la page Reels, "
               "ou ajoute le script toi-même.")
        log.warning(msg)
        clipbot.notify(cfg, "🎞️ Reels : sujet libre impossible", msg, 4, ["warning"])
        return None
    if not script and only:
        log.warning("Script de reel « %s » introuvable.", only)
        return None
    if not script:
        msg = "Plus de script de reel neuf : ajoute des idées dans Réglages → Reels animés (ou règle ton IA locale)."
        log.warning(msg)
        clipbot.notify(cfg, "🎞️ Reels : plus de scripts", msg, 4, ["warning"])
        return None
    log.info("🎞️ Reel animé : « %s »", " ".join(script["hook"]["lines"]))
    clipbot.progress("Reel animé : voix off", script["id"])
    work_root = resolve(cfg.get("work_dir", "work"))
    work_root.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="reel-", dir=work_root))
    try:
        if script.get("format") == "film":
            scenes, audio = build_film(cfg, script, work)
        else:
            scenes, audio = build_scenes(cfg, script, work)
        clipbot.progress("Reel animé : animation", f"{len(scenes)} scènes, {scenes[-1]['t1']:.0f} s")
        # une ambiance différente à chaque reel (sauf si le script en impose une) : miniatures variées
        theme = script.get("decor") if script.get("decor") in THEMES else \
            THEMES[len(st.get("made", [])) % len(THEMES)]
        files = film(scenes, script, work, cfg, theme)
        clipbot.progress("Reel animé : assemblage", script["id"])
        final = assemble(files, scenes, audio, work)
        caption = (script.get("legende") or " ".join(script["hook"]["lines"])).strip()
        tags = " ".join("#" + re.sub(r"\W", "", h) for h in script.get("hashtags") or ["claude", "ia", "astuce"])
        meta = {"title": (script.get("titre") or caption.split("\n")[0])[:95],
                "description": f"{caption}\n\n{tags}",
                "tiktok_caption": f"{caption} {tags}"[:2200],
                "instagram_caption": f"{caption}\n\n{tags}"[:2200]}
        if dry_run:
            prev = resolve("preview")
            prev.mkdir(exist_ok=True)
            dest = prev / f"reel_{script['id']}.mp4"
            shutil.copy(final, dest)
            log.info("   [essai] reel enregistré dans %s", dest)
            return dest
        state = clipbot.State(resolve(cfg.get("state_db", "clipbot.db")))
        c = {"source_id": f"reel:{script['id']}:{datetime.now():%Y%m%d%H%M}", "platform": "reel",
             "channel": rcfg(cfg).get("name", "Reels Claude"), "title": " ".join(script["hook"]["lines"]),
             "kind": "reel"}
        clipbot.prepare_manual(cfg, state, c, final, meta)
        if script["id"] not in st.setdefault("used", []):
            st["used"].append(script["id"])
        st.setdefault("made", []).append({"t": datetime.now(timezone.utc).isoformat(), "id": script["id"],
                                          "genre": script.get("genre")})
        if script.get("source") == "ia":            # on garde le script de l'IA pour le relire / le refaire
            st.setdefault("ia_scripts", []).append(script)
            st["ia_scripts"] = st["ia_scripts"][-50:]
        save_state(cfg, st)
        return final
    finally:
        shutil.rmtree(work, ignore_errors=True)


# --------------------------------------------------------------------------
# Rythme : un reel à chaque créneau choisi
# --------------------------------------------------------------------------
def due_slot(cfg, st, now=None):
    """Créneau du jour déjà passé (depuis moins de 3 h) pour lequel aucun reel n'a été fait."""
    import horaires
    now = now or datetime.now(horaires.TZ)
    slots = rcfg(cfg).get("slots") or ["13:00", "19:30"]
    last = None
    for m in st.get("made", [])[-1:]:
        last = datetime.fromisoformat(m["t"]).astimezone(horaires.TZ)
    for s in sorted(slots, reverse=True):
        try:
            h, mi = (int(x) for x in str(s).split(":"))
        except ValueError:
            continue
        slot = now.replace(hour=h, minute=mi, second=0, microsecond=0)
        if slot <= now:
            if now - slot > timedelta(hours=3):
                return None
            return slot if not last or last < slot else None
    return None


def maybe_make(cfg):
    """Appelé à chaque passage automatique de ClipBot (toutes les 15 min)."""
    if not rcfg(cfg).get("enabled") or cfg.get("paused"):
        return
    st = load_state(cfg)
    slot = due_slot(cfg, st)
    if not slot:
        return
    log.info("Créneau reel de %s : fabrication d'un reel animé", slot.strftime("%H:%M"))
    try:
        if rcfg(cfg).get("moteur") == "ia":
            import atelier
            atelier.auto(cfg)             # IA gratuite (Hugging Face) tant qu'il y a du quota, sinon le serveur
        else:
            make_reel(cfg)
    except Exception as e:
        log.exception("Reel animé raté")
        import clipbot
        clipbot.notify(cfg, "❌ ClipBot : reel animé raté", str(e)[:300], 4, ["warning"])
        st = load_state(cfg)        # on ne réessaie pas en boucle sur ce créneau
        st.setdefault("made", []).append({"t": datetime.now(timezone.utc).isoformat(), "id": "erreur"})
        save_state(cfg, st)


if __name__ == "__main__":
    import argparse
    import yaml
    ap = argparse.ArgumentParser()
    ap.add_argument("-c", "--config", default=str(BASE / "config.yaml"))
    ap.add_argument("--script", help="id du script à utiliser")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    print(make_reel(yaml.safe_load(open(a.config, encoding="utf-8")), a.script, a.dry_run))
