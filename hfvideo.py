#!/usr/bin/env python3
"""Moteur IA vidéo automatique et gratuit de ClipBot : des modèles ouverts (Wan, LTX…) hébergés sur Hugging Face.

Avec un compte Hugging Face gratuit et son jeton, ClipBot appelle tout seul ces modèles par leur accès officiel
(gradio_client). Le quota gratuit est petit (quelques minutes de GPU par jour, environ 2 à 3 clips) : quand un
moteur répond « quota dépassé », ClipBot le met de côté 24 h et passe au suivant, puis au moteur du serveur.
Les moteurs sont une simple liste d'« espaces » Hugging Face, modifiable dans la page Reels : si l'un tombe en
panne ou disparaît, on en met un autre.
"""

import json
import logging
import random
import shutil
import time
from pathlib import Path

log = logging.getLogger("clipbot")
BASE = Path(__file__).resolve().parent
DEFAULT_SPACES = ["zerogpu-aoti/wan2-2-fp8da-aoti", "Lightricks/ltx-video-distilled"]
TOKEN_FILE = BASE / "secrets" / "hf_token"
STATE = BASE / "work" / "hf_state.json"
QUOTA_WORDS = ("quota", "exceeded", "limit reached", "too many requests", "429")


def token():
    try:
        return TOKEN_FILE.read_text().strip() or None
    except OSError:
        return None


def spaces(cfg):
    sp = ((cfg.get("reels") or {}).get("hf") or {}).get("spaces")
    return [s for s in (sp or DEFAULT_SPACES) if isinstance(s, str) and "/" in s]


def _state():
    try:
        return json.loads(STATE.read_text())
    except (OSError, ValueError):
        return {}


def _save(st):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(st, indent=1))


def available(cfg):
    """Moteurs utilisables maintenant (ni en quota dépassé, ni en panne récente)."""
    st, now = _state(), time.time()
    return [s for s in spaces(cfg) if st.get(s, {}).get("pause_jusqu", 0) < now]


def _pause(space, hours, why):
    st = _state()
    st[space] = {"pause_jusqu": time.time() + hours * 3600, "raison": why[:200], "le": time.strftime("%d/%m %H:%M")}
    _save(st)


def _endpoint(client):
    """Trouve tout seul la fonction de l'espace qui fabrique une vidéo à partir d'un texte."""
    info = client.view_api(return_format="dict", print_info=False) or {}
    best = None
    for name, ep in (info.get("named_endpoints") or {}).items():
        params = ep.get("parameters") or []
        names = [(p.get("parameter_name") or p.get("label") or "").lower() for p in params]
        if not any("prompt" in n for n in names):
            continue
        rets = json.dumps(ep.get("returns") or []).lower()
        score = ("video" in rets) * 2 + ("generate" in name or "infer" in name) + (not any("image" in n for n in names[:1]))
        if best is None or score > best[0]:
            best = (score, name, params)
    if not best:
        raise RuntimeError("aucune fonction texte → vidéo trouvée dans cet espace")
    return best[1], best[2]


def _args(params, prompt):
    """Remplit les paramètres par leur nom : texte, format vertical, durée courte ; le reste garde sa valeur par défaut."""
    kw = {}
    for p in params:
        n = p.get("parameter_name")
        if not n:
            continue
        low = n.lower()
        if low in ("prompt", "input_prompt", "text_prompt", "prompt_text") or (low.endswith("prompt") and "neg" not in low):
            kw[n] = prompt
        elif "neg" in low and "prompt" in low:
            kw[n] = "text, subtitles, watermark, logo, blurry, distorted face, extra fingers, low quality"
        elif low in ("height",):
            kw[n] = 832
        elif low in ("width",):
            kw[n] = 480
        elif low in ("seed",):
            kw[n] = random.randint(1, 2 ** 31 - 1)
        elif low in ("randomize_seed",):
            kw[n] = False
        elif p.get("parameter_has_default"):
            continue
        elif "image" in low:
            kw[n] = None
    return kw


def _video_from(result):
    """Le résultat peut être un chemin, un dict {video: …} ou un tuple : on cherche le fichier vidéo."""
    items = result if isinstance(result, (list, tuple)) else [result]
    for it in items:
        if isinstance(it, dict):
            it = it.get("video") or it.get("path") or it.get("value")
            if isinstance(it, dict):
                it = it.get("path")
        if isinstance(it, str) and Path(it).suffix.lower() in (".mp4", ".webm", ".mov", ".gif") and Path(it).exists():
            return Path(it)
    return None


def generate(cfg, prompt, out_path):
    """Essaie les moteurs dans l'ordre ; renvoie le nom du moteur utilisé, ou None si aucun n'a pu."""
    tok = token()
    if not tok:
        return None
    try:
        from gradio_client import Client
    except ImportError:
        log.warning("gradio_client absent : relance update.sh")
        return None
    for space in available(cfg):
        try:
            log.info("   IA vidéo : %s…", space)
            client = Client(space, hf_token=tok, verbose=False)
            api, params = _endpoint(client)
            res = client.predict(api_name=api, **_args(params, prompt))
            vid = _video_from(res)
            if not vid:
                raise RuntimeError("l'espace n'a pas renvoyé de vidéo")
            shutil.copy(vid, out_path)
            log.info("   ✓ clip IA reçu de %s", space)
            return space
        except Exception as e:
            msg = str(e)
            if any(w in msg.lower() for w in QUOTA_WORDS):
                log.info("   %s : quota gratuit épuisé, moteur suivant", space)
                _pause(space, 24, "quota du jour épuisé")
            else:
                log.warning("   %s indisponible (%s), moteur suivant", space, msg[:160])
                _pause(space, 3, msg)
    return None


def status(cfg):
    st, now = _state(), time.time()
    out = []
    for s in spaces(cfg):
        e = st.get(s, {})
        paused = e.get("pause_jusqu", 0) > now
        out.append({"space": s, "ok": not paused, "raison": e.get("raison") if paused else "",
                    "reprise": time.strftime("%d/%m %H:%M", time.localtime(e["pause_jusqu"])) if paused else ""})
    return out
