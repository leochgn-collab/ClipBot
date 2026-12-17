#!/usr/bin/env python3
"""Atelier IA de ClipBot : des vidéos au niveau des meilleurs comptes, avec les crédits gratuits d'IA vidéo.

Les services d'IA vidéo gratuits (Google Flow, Dreamina…) n'ont pas d'accès automatique gratuit : c'est toi
qui génères les clips sur leur site avec tes crédits du jour. ClipBot fait tout le reste :
  1. il écrit le plan de tournage : une fiche par personnage (pour qu'il soit identique dans chaque clip)
     et un prompt prêt à copier pour chaque plan ;
  2. tu lui envoies les clips générés (depuis ton téléphone) ;
  3. il monte la vidéo : clips d'IA + gros plans d'écran faits par ClipBot + accroche + sous-titres mot par mot
     + voix + écran de fin, puis la range dans « À publier ».
Un plan sans clip d'IA est fabriqué par le moteur du serveur, donc la vidéo est toujours complète.
"""

import json
import logging
import re
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path

import reels

log = logging.getLogger("clipbot")
BASE = Path(__file__).resolve().parent
FPS = reels.FPS
MAX_CLIP = 8.0           # durée max d'un clip d'IA vidéo gratuit (secondes)

STYLE = ("Stylized 3D animated cartoon, Pixar-like characters with big expressive eyes, soft studio lighting, "
         "vibrant colors, clean and simple background, smooth natural motion. Vertical 9:16 video")

CHARS = {
    "moi": "a young French man about 18, short dark brown hair, warm tan skin, bright yellow hoodie with white "
           "drawstrings, black headphones around his neck, blue jeans, white sneakers",
    "boss": "a man in his late fifties, balding with grey hair on the sides, rectangular glasses, navy blue suit, "
            "white shirt, red tie",
    "cliente": "a woman in her thirties, long dark brown hair, teal sweater, small gold earrings",
    "client": "a man in his forties, short brown hair, short beard, purple sweater",
    "mamie": "a kind elderly woman, grey hair in a bun, round glasses, purple cardigan",
    "pote": "a young man about 18, curly black hair, dark skin, red t-shirt",
    "prof": "a woman in her forties, brown hair, glasses, beige cardigan",
}
PLACES = {
    "bureau": "a bright modern office with a large window overlooking city buildings, a round wall clock and a green plant",
    "reunion": "a meeting room with a whiteboard showing a rising chart",
    "rue": "a city street with buildings, daytime",
    "chambre": "a cozy teenage bedroom at night, posters on the wall, desk with a laptop",
}
SHOTS = {"large": "Wide shot showing the characters full body", "moyen": "Medium shot, waist up",
         "gros": "Close-up on the face", "tres_gros": "Extreme close-up on the face"}
ACTIONS = {
    "parle": "talking and gesturing with one hand", "explique": "explaining confidently with both hands",
    "telephone": "talking on a phone held to the ear", "tape": "typing quickly on a laptop on a desk",
    "choque": "putting both hands on his head in panic", "montre": "impatiently checking his wristwatch",
    "bras_croises": "with arms crossed", "tient_feuille": "reading a sheet of paper",
    "hanches": "hands on hips with a proud smile", "salue": "waving at the camera",
    "fete": "celebrating with both arms raised", "pointe": "pointing forward", "idle": "standing naturally",
    "telephone_main": "looking at the phone in his hand",
}
EMOTIONS = {"colere": "angry", "choque": "shocked", "content": "happy and confident", "triste": "sad",
            "gene": "embarrassed, a drop of sweat on the forehead", "neutre": "neutral", "dort": "asleep"}


def films():
    return [s for s in reels.all_scripts() if s.get("format") == "film"]


def get_film(fid):
    return next((s for s in films() if s["id"] == fid), None)


def clips_dir(cfg, fid):
    d = reels.resolve(cfg.get("work_dir", "work")) / "atelier" / re.sub(r"[^a-z0-9-]", "", fid)
    d.mkdir(parents=True, exist_ok=True)
    return d


def clip_path(cfg, fid, i):
    return clips_dir(cfg, fid) / f"plan{i}.mp4"


def char_desc(script, pid):
    st = (script.get("persos") or {}).get(pid, {}).get("style", pid)
    return CHARS.get(st, CHARS["moi"])


def fiche(script):
    """Prompts d'image de référence : à générer une fois, puis à donner à l'IA vidéo comme « ingrédient »."""
    out = []
    for pid, p in (script.get("persos") or {}).items():
        out.append({"id": pid, "nom": p.get("nom", pid),
                    "prompt": f"{STYLE.replace('Vertical 9:16 video', 'character reference sheet')}. "
                              f"Full body of {char_desc(script, pid)}, front view, neutral pose, plain light background."})
    return out


def prompts(script):
    """Un prompt par plan à faire en IA (les gros plans d'écran sont faits par ClipBot)."""
    out = []
    for i, pl in enumerate(script["plans"]):
        if pl.get("plan") == "ecran":
            out.append({"i": i, "ia": False, "texte": "Fait par ClipBot (écran du téléphone)", "dit": pl.get("dit", "")})
            continue
        who = []
        for pp in pl.get("persos") or []:
            d = f"{char_desc(script, pp['id'])}, {ACTIONS.get(pp.get('action', 'idle'), 'standing')}, " \
                f"looking {EMOTIONS.get(pp.get('emo', 'neutre'), 'neutral')}"
            if pp.get("de") is not None:
                d += ", walking into the frame from the right"
            who.append(d)
        parts = [STYLE, SHOTS.get(pl["plan"], "Medium shot") + ".",
                 "Characters: " + "; and ".join(who) + "." if who else "",
                 f"Setting: {PLACES.get(pl.get('lieu', 'bureau'), PLACES['bureau'])}"
                 + (f", the wall clock shows {pl['heure']}" if pl.get("heure") else "") + "."]
        if pl.get("dit") and pl.get("qui") not in (None, "voix"):
            speaker = (script.get("persos") or {}).get(pl["qui"], {}).get("nom", pl["qui"])
            parts.append(f'The {"young man in the yellow hoodie" if pl["qui"] == "moi" else speaker} says in French, '
                         f'with natural lip sync: "{pl["dit"]}"')
        if pl.get("secousse"):
            parts.append("Quick camera shake for comedic effect.")
        parts.append("No text, no subtitles, no logo on screen. Duration about 6 to 8 seconds.")
        out.append({"i": i, "ia": True, "texte": " ".join(p for p in parts if p), "dit": pl.get("dit", ""),
                    "facultatif": not pl.get("dit")})
    return out


# --------------------------------------------------------------------------
# Montage
# --------------------------------------------------------------------------
def _has_audio(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
                        "-of", "csv=p=0", str(path)], capture_output=True, text=True, timeout=60)
    return bool(r.stdout.strip())


def _overlay_frames(shots, persos, idx, work, length):
    """Calque transparent (accroche + sous-titres) d'un plan, au même style que le moteur du serveur."""
    from playwright.sync_api import sync_playwright
    page_dir = work / "page_ov"
    if not page_dir.exists():
        shutil.copytree(BASE / "reels", page_dir)
    sh = dict(shots[idx], t0=0.0, t1=length)
    data = {"persos": persos, "shots": [sh], "overlay": True}
    html = (page_dir / "film.html").read_text(encoding="utf-8").replace(
        "<script>", "<script>window.SCRIPT=" + json.dumps(data, ensure_ascii=False) + ";</script><script>", 1)
    html = html.replace("<html>", '<html class="overlay">', 1)
    (page_dir / f"ov{idx}.html").write_text(html, encoding="utf-8")
    out = work / f"ov{idx}.mov"
    with sync_playwright() as p:
        try:
            b = p.chromium.launch(args=["--no-sandbox", "--disable-gpu"])
        except Exception:
            exe = next((x for x in ("/usr/bin/chromium", "/usr/bin/google-chrome") if Path(x).exists()), None)
            b = p.chromium.launch(args=["--no-sandbox", "--disable-gpu"], executable_path=exe)
        try:
            pg = b.new_page(viewport={"width": 1080, "height": 1920})
            pg.goto((page_dir / f"ov{idx}.html").as_uri())
            pg.wait_for_timeout(300)
            ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(FPS),
                                   "-c:v", "png", "-i", "-", "-c:v", "qtrle", str(out)], stdin=subprocess.PIPE)
            # le calque change peu : une image sur deux suffit, ffmpeg la double
            n = round(length * FPS)
            last = None
            for f in range(n):
                if f % 2 == 0 or last is None:
                    pg.evaluate(f"draw({f / FPS})")
                    last = pg.screenshot(type="png", omit_background=True)
                ff.stdin.write(last)
            ff.stdin.close()
            if ff.wait() != 0:
                raise RuntimeError("calque des sous-titres impossible")
        finally:
            b.close()
    return out


def make(cfg, fid, dry_run=False):
    """Monte le film fid avec les clips d'IA reçus (et le moteur du serveur pour le reste)."""
    import clipbot
    script = get_film(fid)
    if not script:
        raise RuntimeError(f"film « {fid} » introuvable")
    clipbot.progress("Atelier IA : voix et minutage", fid)
    work = Path(tempfile.mkdtemp(prefix="atelier-", dir=reels.resolve(cfg.get("work_dir", "work"))))
    try:
        shots, audio = reels.build_film(cfg, script, work)
        audio = audio or [None] * len(shots)
        ai = {}
        for i, sh in enumerate(shots):
            cp = clip_path(cfg, fid, i)
            if cp.exists() and sh.get("plan") != "ecran":
                ai[i] = cp
        log.info("Atelier IA « %s » : %d clip(s) d'IA, %d plan(s) faits par le serveur", fid, len(ai), len(shots) - len(ai))
        # durée des plans d'IA = durée du clip (8 s max) ; sa propre voix est gardée s'il en a une
        t = 0.0
        for i, sh in enumerate(shots):
            length = sh["t1"] - sh["t0"]
            if i in ai:
                d = min(MAX_CLIP, reels.media_duration(ai[i]) or length)
                keep = _has_audio(ai[i]) and rcfg_keep_audio(cfg)
                if keep:
                    words = sh.get("words") or []
                    if words:            # sous-titres recalés sur la durée du clip
                        k = (d - 0.5) / max(0.5, words[-1]["e"])
                        sh["words"] = [dict(w, s=round(0.2 + w["s"] * k, 3), e=round(0.2 + w["e"] * k, 3)) for w in words]
                    wav = work / f"clip{i}.wav"
                    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(ai[i]), "-t", f"{d:.3f}", "-vn",
                                    "-ac", "2", "-ar", "44100", str(wav)], check=True, timeout=120)
                    audio[i] = wav
                    length = d
                else:
                    length = max(length, min(d, length + 1.0))
            sh["t0"], sh["t1"] = round(t, 3), round(t + length, 3)
            t += length
        # plans du serveur (écrans + plans sans clip)
        clipbot.progress("Atelier IA : plans du serveur", f"{len(shots) - len(ai)} plan(s)")
        files = reels.film(shots, script, work, cfg)
        # remplace les plans d'IA par le clip recadré en 9:16 + calque accroche / sous-titres
        for i, cp in ai.items():
            clipbot.progress("Atelier IA : clips", f"plan {i + 1}")
            length = shots[i]["t1"] - shots[i]["t0"]
            ov = _overlay_frames(shots, script.get("persos") or {}, i, work, length)
            tmp, out = work / f"ai{i}.part.mp4", files[i]
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(cp), "-i", str(ov), "-filter_complex",
                            f"[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps={FPS},"
                            f"setsar=1,tpad=stop_mode=clone:stop_duration={MAX_CLIP}[v];[v][1:v]overlay=0:0:shortest=0,"
                            f"trim=duration={length:.3f},format=yuv420p[o]", "-map", "[o]", "-an",
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-r", str(FPS), "-f", "mp4", str(tmp)],
                           check=True, timeout=900)
            tmp.replace(out)
        final = reels.assemble(files, shots, audio if any(audio) else [], work)
        caption = (script.get("legende") or " ".join(script["hook"]["lines"])).strip()
        tags = " ".join("#" + re.sub(r"\W", "", h) for h in script.get("hashtags") or ["claude", "ia"])
        meta = {"title": caption.split("\n")[0][:95], "description": f"{caption}\n\n{tags}",
                "tiktok_caption": f"{caption} {tags}"[:2200], "instagram_caption": f"{caption}\n\n{tags}"[:2200]}
        if dry_run:
            prev = reels.resolve("preview")
            prev.mkdir(exist_ok=True)
            dest = prev / f"atelier_{fid}.mp4"
            shutil.copy(final, dest)
            return dest
        state = clipbot.State(reels.resolve(cfg.get("state_db", "clipbot.db")))
        c = {"source_id": f"reel:atelier-{fid}:{datetime.now():%Y%m%d%H%M}", "platform": "reel",
             "channel": (cfg.get("reels") or {}).get("name", "Reels Claude") + " · IA", "title": " ".join(script["hook"]["lines"]),
             "kind": "reel"}
        clipbot.prepare_manual(cfg, state, c, final, meta)
        shutil.rmtree(clips_dir(cfg, fid), ignore_errors=True)       # clips utilisés : on libère la place
        return final
    finally:
        shutil.rmtree(work, ignore_errors=True)


def rcfg_keep_audio(cfg):
    """Garder la voix générée par l'IA vidéo (sinon : voix off de ClipBot)."""
    return (cfg.get("reels") or {}).get("atelier_voix_ia", True)


def maybe_remind(cfg):
    """Rappel ntfy une fois par jour : « tes crédits d'IA vidéo sont rechargés »."""
    rc = cfg.get("reels") or {}
    hour = rc.get("atelier_rappel")
    if not hour:
        return
    import clipbot
    import horaires
    now = datetime.now(horaires.TZ)
    try:
        h, m = (int(x) for x in str(hour).split(":"))
    except ValueError:
        return
    st = reels.load_state(cfg)
    if now.hour * 60 + now.minute < h * 60 + m or st.get("rappel_atelier") == now.strftime("%Y-%m-%d"):
        return
    st["rappel_atelier"] = now.strftime("%Y-%m-%d")
    reels.save_state(cfg, st)
    clipbot.notify(cfg, "🎬 Crédits d'IA vidéo rechargés",
                   "Fais la vidéo IA du jour : ouvre ClipBot → Atelier IA, copie les prompts dans Google Flow, "
                   "puis envoie les clips. ClipBot monte le reste.", 3, ["clapper"],
                   click=clipbot.web_url(cfg, "/atelier"))


# --------------------------------------------------------------------------
# Mode automatique : clips générés par le moteur IA gratuit (Hugging Face), le reste par le serveur
# --------------------------------------------------------------------------
def auto(cfg, dry_run=False):
    """Choisit un film, fait générer ses plans les plus importants par l'IA (quota gratuit), monte le tout.
    Sans jeton ou sans quota : le film est fait entièrement par le serveur. Renvoie la vidéo."""
    import clipbot
    import hfvideo
    st = reels.load_state(cfg)
    fl = [s for s in films() if s["id"] not in st.get("used", [])] or films()
    if not fl:
        return reels.make_reel(cfg, dry_run=dry_run)
    script = fl[0]
    fid = script["id"]
    n_max = int(((cfg.get("reels") or {}).get("hf") or {}).get("max_clips", 3))
    todo = [p for p in prompts(script) if p["ia"] and not p.get("facultatif")]
    todo = todo[:n_max]
    got = 0
    if hfvideo.token():
        for p in todo:
            cp = clip_path(cfg, fid, p["i"])
            if cp.exists():
                got += 1
                continue
            clipbot.progress("IA vidéo automatique", f"plan {p['i'] + 1} ({got}/{len(todo)})")
            # prompt plus court pour ces modèles : style + plan + personnages + lieu (sans la réplique)
            short = p["texte"].split(" The ")[0].split(" says in French")[0]
            if not hfvideo.generate(cfg, short, cp):
                break                      # plus de quota nulle part : le serveur fait le reste
            got += 1
    log.info("Film automatique « %s » : %d plan(s) en IA, le reste par le serveur", fid, got)
    out = make(cfg, fid, dry_run=dry_run)
    if not dry_run:
        st = reels.load_state(cfg)
        if fid not in st.setdefault("used", []):
            st["used"].append(fid)
        from datetime import timezone
        st.setdefault("made", []).append({"t": datetime.now(timezone.utc).isoformat(), "id": fid, "genre": "film"})
        reels.save_state(cfg, st)
    return out
