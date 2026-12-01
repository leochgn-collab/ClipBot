"""Publication par navigateur (Playwright) sur TikTok Studio et YouTube Studio.

Le navigateur utilise TON compte grâce à un profil persistant, initialisé
avec les cookies exportés depuis ton navigateur (format Netscape, cookies.txt).

⚠️ L'automatisation de ces sites est contraire à leurs conditions d'utilisation
et peut casser à chaque modification de leur interface. Les sélecteurs sont
modifiables dans config.yaml (section publish.browser.selectors).
"""

import logging
import random
import time
from pathlib import Path

log = logging.getLogger("clipbot.browser")

DEFAULT_SELECTORS = {
    "tiktok": {
        "upload_url": "https://www.tiktok.com/tiktokstudio/upload?lang=fr",
        "file_input": "input[type=file]",
        "caption": "div[contenteditable='true']",
        "post_button": "button[data-e2e='post_video_button']",
        # Boutons de confirmation possibles après « Publier » (FR / EN)
        "confirm_texts": ["Publier maintenant", "Post now", "Publier quand même", "Post anyway",
                          "Continuer", "Continue", "Publier", "Post"],
        "success_texts": ["Vidéo publiée", "Ta vidéo a été publiée", "Votre vidéo a été publiée",
                          "Your video has been published", "Video published", "Gérer tes publications",
                          "Manage your posts", "Téléchargement de la vidéo en cours", "Your video is being uploaded"],
        "success_url_part": "/tiktokstudio/content",
    },
    "instagram": {
        "home_url": "https://www.instagram.com/",
        "login_url": "https://www.instagram.com/accounts/login/",
        # bouton « Créer » de la barre de gauche, puis « Publication » s'il y a un sous-menu
        "create_labels": ["Nouvelle publication", "New post", "Créer", "Create"],
        "create_sub_texts": ["Publication", "Post"],
        "file_input": "div[role='dialog'] input[type=file], input[type=file][accept*='video']",
        "next_texts": ["Suivant", "Next"],
        "share_texts": ["Partager", "Share"],
        "caption": "div[role='dialog'] div[contenteditable='true'][role='textbox'], div[aria-label*='légende'][contenteditable='true'], div[aria-label*='caption'][contenteditable='true']",
        "ok_texts": ["OK"],
        "success_texts": ["Votre reel a été partagé", "Votre publication a été partagée", "Your reel has been shared",
                          "Your post has been shared", "Reel partagé", "Reel shared"],
    },
    "youtube": {
        "upload_url": "https://www.youtube.com/upload",
        "file_input": "input[type=file]",
        "title": "#title-textarea #textbox",
        "description": "#description-textarea #textbox, #description-container #textbox",
        "not_for_kids": "tp-yt-paper-radio-button[name='VIDEO_MADE_FOR_KIDS_NOT_MFK']",
        "next_button": "#next-button",
        "visibility": {"public": "tp-yt-paper-radio-button[name='PUBLIC']",
                       "unlisted": "tp-yt-paper-radio-button[name='UNLISTED']",
                       "private": "tp-yt-paper-radio-button[name='PRIVATE']"},
        "video_link": "span.video-url-fadeable a, a.ytcp-video-info",
        "done_button": "#done-button",
    },
}


def _pause(a=0.6, b=1.8):
    time.sleep(random.uniform(a, b))


def load_netscape_cookies(path):
    """Lit un cookies.txt (format Netscape) et le convertit pour Playwright."""
    cookies = []
    for line in Path(path).read_text(encoding="utf-8", errors="ignore").splitlines():
        http_only = False
        if line.startswith("#HttpOnly_"):
            http_only, line = True, line[len("#HttpOnly_"):]
        if not line.strip() or line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) < 7:
            continue
        domain, _flag, path_, secure, expires, name, value = parts[:7]
        c = {"name": name, "value": value.strip(), "domain": domain, "path": path_,
             "secure": secure.upper() == "TRUE", "httpOnly": http_only, "sameSite": "Lax"}
        if expires.strip() not in ("", "0"):
            c["expires"] = float(expires)
        cookies.append(c)
    return cookies


def _merge(defaults, overrides):
    out = dict(defaults)
    for k, v in (overrides or {}).items():
        out[k] = _merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


class BrowserSession:
    """Un seul navigateur pour tout le passage, fermé à la fin."""

    def __init__(self, bcfg, resolve, shots_dir):
        from playwright.sync_api import sync_playwright

        self.cfg = bcfg
        self.shots = shots_dir
        self.shots.mkdir(parents=True, exist_ok=True)
        self.sel = {k: _merge(v, (bcfg.get("selectors") or {}).get(k))
                    for k, v in DEFAULT_SELECTORS.items()}
        self._pw = sync_playwright().start()
        self.ctx = self._pw.chromium.launch_persistent_context(
            str(resolve(bcfg.get("profile_dir", "secrets/browser-profile"))),
            headless=bcfg.get("headless", False),  # False + xvfb-run = moins détectable
            locale="fr-FR", timezone_id="Europe/Paris",
            viewport={"width": 1366, "height": 900},
            args=["--disable-blink-features=AutomationControlled"],
        )
        # Les cookies du fichier ne sont importés qu'UNE fois (ou quand tu en envoies de nouveaux) :
        # ensuite le profil du navigateur les rafraîchit tout seul. Les réinjecter à chaque passage
        # écrasait la session rafraîchie et Google déconnectait ClipBot.
        for key in ("tiktok_cookies", "youtube_cookies"):
            if not bcfg.get(key):
                continue
            src = resolve(bcfg[key])
            if not src.exists():
                continue
            marker = src.with_name("." + src.name + ".importe")
            if marker.exists() and marker.stat().st_mtime >= src.stat().st_mtime:
                continue
            self.ctx.add_cookies(load_netscape_cookies(src))
            marker.write_text(str(time.time()))
            log.info("Cookies %s importés dans le profil du navigateur", key.split("_")[0])
        self.ctx.set_default_timeout(bcfg.get("timeout_s", 60) * 1000)

    def close(self):
        """Ferme le navigateur. S'il est déjà fermé (plantage de Chromium, arrêt demandé…), on ne plante pas."""
        for step in (self.ctx.close, self._pw.stop):
            try:
                step()
            except Exception as e:
                log.info("Fermeture du navigateur : %s", str(e).splitlines()[0][:120])

    def tiktok_qr_login(self, out_png, status_file, max_wait=300):
        """Connexion TikTok par QR code, sans cookies :
        affiche la page « Se connecter avec un QR code », enregistre le QR en image (mis à jour quand il change)
        et attend que tu le scannes avec l'app TikTok. La session reste dans le profil du navigateur."""
        import json as _json

        def status(state, msg=""):
            status_file.write_text(_json.dumps({"state": state, "msg": msg, "t": time.time()}, ensure_ascii=False))

        def logged():
            return any(c["name"] == "sessionid" and "tiktok" in c.get("domain", "")
                       for c in self.ctx.cookies("https://www.tiktok.com"))

        if logged():
            status("ok", "Déjà connecté à TikTok")
            return True
        page = self.ctx.new_page()
        try:
            status("wait", "Ouverture de TikTok…")
            page.goto("https://www.tiktok.com/login/qrcode", wait_until="domcontentloaded")
            _pause(3, 5)
            for txt in ("Refuser les cookies optionnels", "Decline optional cookies", "Tout refuser"):
                try:   # bandeau cookies : on refuse s'il est là, sans attendre s'il n'y est pas
                    btn = page.get_by_text(txt).first
                    if btn.count() and btn.is_visible():
                        btn.click(timeout=3_000)
                        break
                except Exception:
                    pass
            deadline = time.time() + max_wait
            qr_sel = "canvas, img[src^='data:image'], [data-e2e='qr-code'] img, div[class*='qrcode'] img"
            last = b""
            while time.time() < deadline:
                if logged() or "/login" not in page.url:
                    _pause(2, 3)
                    if logged():
                        status("ok", "Connecté à TikTok ✅")
                        log.info("TikTok : connexion par QR code réussie")
                        return True
                # le QR expire au bout de ~2 min : TikTok propose « Actualiser »
                for txt in ("Actualiser", "Refresh"):
                    try:
                        btn = page.get_by_text(txt, exact=True).first
                        if btn.is_visible():
                            btn.click(timeout=2_000)
                    except Exception:
                        pass
                try:
                    qr = page.locator(qr_sel).first
                    qr.wait_for(state="visible", timeout=10_000)
                    img = qr.screenshot()
                    if img != last:
                        out_png.write_bytes(img)
                        last = img
                        status("qr", "Scanne le QR code avec l'app TikTok")
                except Exception:
                    self.screenshot(page, "tiktok-qr")
                    status("wait", "QR code pas encore affiché…")
                time.sleep(3)
            status("expired", "Temps écoulé : relance « Afficher le QR code »")
            return False
        except Exception as e:
            self.screenshot(page, "tiktok-qr-erreur")
            status("error", str(e)[:200])
            raise
        finally:
            page.close()

    LOGIN_CHECKS = {
        "instagram": ("https://www.instagram.com", "sessionid"),
        "tiktok": ("https://www.tiktok.com", "sessionid"),
        "youtube": ("https://www.youtube.com", "SAPISID"),
    }
    LOGIN_URLS = {
        "instagram": "https://www.instagram.com/accounts/login/",
        "tiktok": "https://www.tiktok.com/login",
        "youtube": "https://accounts.google.com/ServiceLogin?service=youtube",
    }

    def is_logged(self, site):
        url, name = self.LOGIN_CHECKS[site]
        return any(c["name"] == name and c.get("value") for c in self.ctx.cookies(url))

    def remote_login(self, site, out_img, status_file, cmd_dir, max_wait=900):
        """Navigateur à distance : la page de connexion est envoyée en image à l'interface web,
        tes appuis et ce que tu tapes sur le téléphone sont rejoués ici. Rien de ce que tu tapes n'est
        enregistré (ni journal, ni fichier gardé). S'arrête dès que le compte est connecté."""
        import json as _json

        def status(state, msg=""):
            status_file.write_text(_json.dumps({"state": state, "msg": msg, "t": time.time()}, ensure_ascii=False))

        cmd_dir.mkdir(parents=True, exist_ok=True)
        for f in cmd_dir.glob("*.json"):
            f.unlink(missing_ok=True)
        if self.is_logged(site):
            status("ok", "Déjà connecté ✅")
            return True
        page = self.ctx.new_page()
        W, H = 420, 860                       # format téléphone : lisible sur ton écran
        page.set_viewport_size({"width": W, "height": H})
        try:
            status("wait", "Ouverture de la page de connexion…")
            page.goto(self.LOGIN_URLS[site], wait_until="domcontentloaded")
            _pause(2, 3)
            deadline = time.time() + max_wait
            last = b""
            while time.time() < deadline:
                for f in sorted(cmd_dir.glob("*.json")):
                    try:
                        c = _json.loads(f.read_text())
                    except (OSError, ValueError):
                        c = {}
                    f.unlink(missing_ok=True)
                    a = c.get("a")
                    try:
                        if a == "click":
                            page.mouse.click(float(c["x"]) * W, float(c["y"]) * H)
                        elif a == "type":
                            page.keyboard.type(str(c.get("text", ""))[:200], delay=random.randint(40, 90))
                        elif a == "key" and c.get("k") in ("Enter", "Backspace", "Tab", "Escape"):
                            page.keyboard.press(c["k"])
                        elif a == "scroll":
                            page.mouse.wheel(0, 400 if c.get("dir") == "down" else -400)
                        elif a == "reload":
                            page.goto(self.LOGIN_URLS[site], wait_until="domcontentloaded")
                        elif a == "close":
                            status("closed", "Fermé")
                            return self.is_logged(site)
                    except Exception as e:
                        log.warning("Navigateur à distance : action %s impossible (%s)", a, str(e)[:120])
                    _pause(0.3, 0.6)
                if self.is_logged(site):
                    _pause(2, 3)
                    status("ok", "Connecté ✅ : ClipBot peut publier")
                    log.info("%s : connexion réussie depuis le navigateur à distance", site)
                    return True
                try:
                    img = page.screenshot(type="jpeg", quality=70)
                    if img != last:
                        tmp = out_img.with_suffix(".tmp")
                        tmp.write_bytes(img)
                        tmp.replace(out_img)
                        last = img
                    status("live", "Touche l'image pour cliquer, tape le texte en dessous")
                except Exception:
                    pass
                time.sleep(0.8)
            status("expired", "Temps écoulé : relance la connexion")
            return False
        except Exception as e:
            status("error", str(e)[:200])
            raise
        finally:
            page.close()

    def screenshot(self, page, name):
        path = self.shots / f"{int(time.time())}-{name}.png"
        try:
            page.screenshot(path=str(path), full_page=True)
        except Exception:
            return None
        return path

    def check_logins(self):
        """Ouvre les deux studios et fait une capture : vérifie que tu es connecté."""
        res = {}
        for name, url in (("tiktok", self.sel["tiktok"]["upload_url"]),
                          ("youtube", self.sel["youtube"]["upload_url"])):
            page = self.ctx.new_page()
            page.goto(url, wait_until="domcontentloaded")
            _pause(4, 6)
            logged = page.locator(self.sel[name]["file_input"]).count() > 0
            res[name] = (logged, self.screenshot(page, f"check-{name}"), page.url)
            page.close()
        return res


class BrowserTikTok:
    def __init__(self, session):
        self.s = session
        self.sel = session.sel["tiktok"]

    def _dismiss_popups(self, page, hard=False):
        """Ferme les bulles « nouveautés », la vérification du contenu, les bandeaux… qui gênent les clics."""
        # Fenêtre « Activer les vérifications automatiques du contenu ? » : on répond « Annuler »
        # (aucun réglage du compte n'est changé ; la vidéo est publiée normalement)
        for kw in ("vérifications automatiques", "automatic content check", "Vérifications du contenu"):
            try:
                box = page.locator(f"div[role='dialog']:has-text('{kw}'), div[class*='Modal']:has-text('{kw}')").first
                if box.count() and box.is_visible():
                    for name in ("Annuler", "Cancel", "Plus tard", "Not now"):
                        btn = box.get_by_role("button", name=name, exact=True).first
                        if btn.count() and btn.is_visible():
                            btn.click(timeout=3_000)
                            log.info("TikTok : fenêtre « vérifications automatiques » fermée (%s)", name)
                            _pause(0.5, 1)
                            break
            except Exception:
                pass
        for txt in ("Compris", "J'ai compris", "Got it", "OK", "Plus tard", "Pas maintenant", "Not now",
                    "Ignorer", "Skip", "Fermer", "Close"):
            try:
                btn = page.get_by_role("button", name=txt, exact=True).first
                if btn.count() and btn.is_visible():
                    btn.click(timeout=3_000)
                    _pause(0.4, 0.8)
            except Exception:
                pass
        page.keyboard.press("Escape")
        if hard:   # bulles de visite guidée (react-joyride) et calques transparents
            page.evaluate("""() => document.querySelectorAll(
                '[class*="joyride"], [class*="Joyride"], [class*="tooltip-overlay"], [class*="TUXModal-overlay"], [data-test-id="spotlight"]'
            ).forEach(e => e.remove())""")
        _pause(0.3, 0.6)

    def upload(self, path, meta):
        page = self.s.ctx.new_page()
        try:
            page.goto(self.sel["upload_url"], wait_until="domcontentloaded")
            _pause(2, 4)
            page.locator(self.sel["file_input"]).first.set_input_files(str(path))
            log.info("TikTok : vidéo envoyée, attente du traitement…")

            editor = page.locator(self.sel["caption"]).first
            editor.wait_for(state="visible", timeout=120_000)
            _pause()
            self._dismiss_popups(page)
            try:
                editor.click(timeout=10_000)
            except Exception:
                # une bulle d'aide / fenêtre TikTok passe devant la légende : on la retire et on force
                self._dismiss_popups(page, hard=True)
                try:
                    editor.click(timeout=8_000)
                except Exception:
                    editor.click(force=True, timeout=8_000)
                    editor.evaluate("el => el.focus()")
            page.keyboard.press("Control+A")
            page.keyboard.press("Delete")
            for word in meta["tiktok_caption"].split(" "):
                page.keyboard.type(word, delay=random.randint(25, 70))
                if word.startswith("#"):
                    _pause(1.0, 1.6)          # laisse la suggestion de hashtag apparaître
                    page.keyboard.press("Escape")
                page.keyboard.type(" ")
            _pause()

            post = page.locator(self.sel["post_button"]).first
            deadline = time.time() + 600
            while time.time() < deadline:
                if post.is_visible() and post.is_enabled() and post.get_attribute("aria-disabled") != "true":
                    break
                time.sleep(3)
            else:
                raise RuntimeError("le bouton Publier ne s'est jamais activé")
            _pause(1.5, 3)
            self._dismiss_popups(page)
            try:
                post.click(timeout=15_000)
            except Exception:
                self._dismiss_popups(page, hard=True)
                post.click(force=True, timeout=10_000)

            # Après « Publier » : fenêtres de confirmation possibles (« Publier maintenant »,
            # vérification du contenu « Publier quand même »…), puis la page « Contenu » ou un message de réussite.
            deadline = time.time() + 180
            while time.time() < deadline:
                _pause(2, 3)
                if self.sel["success_url_part"] in page.url:
                    return "navigateur"
                for t in self.sel["success_texts"]:
                    try:
                        if page.get_by_text(t).first.is_visible():
                            return "navigateur"
                    except Exception:
                        pass
                for text in self.sel["confirm_texts"]:
                    try:
                        btn = page.locator(f"div[role='dialog'] button:has-text('{text}')")
                        if btn.count() and btn.first.is_visible():
                            btn.first.click(timeout=5_000)
                            log.info("TikTok : confirmation « %s »", text)
                            break
                    except Exception:
                        pass
            # Pas de confirmation claire : la vidéo est peut-être quand même en ligne.
            # On ne réessaie PAS tout seul (risque de doublon) : à vérifier sur le profil.
            shot = self.s.screenshot(page, "tiktok-incertain")
            log.warning("TikTok : publication non confirmée, à vérifier sur ton profil (capture : %s)", shot)
            return "a-verifier"
        except Exception:
            self.s.screenshot(page, "tiktok-erreur")
            raise
        finally:
            page.close()


class BrowserYouTube:
    def __init__(self, session, privacy="public"):
        self.s = session
        self.sel = session.sel["youtube"]
        self.privacy = privacy

    def _focus(self, page, selector):
        """Met le curseur dans le champ. Pas de touche Échap : dans la fenêtre d'import, Échap propose
        de fermer l'import et bloquait tout le reste."""
        box = page.locator(selector).first
        box.wait_for(state="visible", timeout=30_000)
        try:
            box.click(timeout=8_000)
            return
        except Exception:
            pass
        try:
            box.scroll_into_view_if_needed(timeout=5_000)
            box.click(timeout=5_000)
            return
        except Exception:
            pass
        # une bulle d'aide passe devant : on place le curseur directement
        box.evaluate("el => { el.scrollIntoView({block: 'center'}); el.focus(); "
                     "const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); "
                     "const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }")

    def _fill(self, page, selector, text, required=True):
        try:
            self._focus(page, selector)
        except Exception as e:
            if required:
                raise
            log.warning("YouTube : champ %s inaccessible (%s), on continue sans", selector, str(e)[:120])
            return
        page.keyboard.press("Control+A")
        page.keyboard.press("Delete")
        # insert_text : fiable avec les emojis et les accents (type() perdait des lignes)
        for line_no, line in enumerate(text.split("\n")):
            if line_no:
                page.keyboard.press("Enter")
            if line:
                page.keyboard.insert_text(line)
            time.sleep(random.uniform(0.05, 0.2))
        _pause()

    def _open_upload_dialog(self, page):
        """Studio s'ouvre parfois sur « Contenu de la chaîne » sans la fenêtre d'import :
        on ferme ce qui gêne et on clique nous-mêmes sur « Importer des vidéos »."""
        dialog = page.locator("ytcp-uploads-dialog ytcp-uploads-file-picker, ytcp-uploads-file-picker")
        for attempt in range(3):
            try:
                dialog.first.wait_for(state="visible", timeout=10_000)
                return
            except Exception:
                pass
            page.keyboard.press("Escape")
            _pause()
            for sel in ("ytcp-button#upload-button", "#upload-icon", "ytcp-button:has-text('Importer des vidéos')",
                        "button:has-text('Importer des vidéos')", "text=Importer des vidéos"):
                btn = page.locator(sel).first
                try:
                    if btn.count() and btn.is_visible():
                        btn.click(timeout=10_000)
                        break
                except Exception:
                    continue
            else:
                try:   # menu « Créer » → « Importer des vidéos »
                    page.locator("#create-icon, ytcp-button:has-text('Créer')").first.click(timeout=10_000)
                    _pause()
                    page.locator("tp-yt-paper-item:has-text('Importer'), #text-item-0").first.click(timeout=10_000)
                except Exception:
                    if attempt == 1:
                        page.goto(self.sel["upload_url"], wait_until="domcontentloaded")
                        _pause(3, 5)
        try:
            dialog.first.wait_for(state="visible", timeout=15_000)
        except Exception:
            body = (page.locator("body").inner_text(timeout=5_000) or "").lower()
            if "limite quotidienne" in body or "daily upload limit" in body or "limite d'importation" in body:
                raise RuntimeError("YouTube : limite quotidienne d'importation atteinte (réessai demain). "
                                   "Valider la chaîne par téléphone dans YouTube Studio augmente la limite.")
            raise RuntimeError("YouTube Studio n'ouvre pas la fenêtre d'import (bouton « Importer des vidéos » "
                               "introuvable) : voir la capture youtube-erreur")

    def upload(self, path, meta):
        page = self.s.ctx.new_page()
        try:
            page.goto(self.sel["upload_url"], wait_until="domcontentloaded")
            _pause(3, 5)
            if "accounts.google" in page.url:
                raise RuntimeError("non connecté à YouTube : réexporte tes cookies")
            self._open_upload_dialog(page)
            page.locator("ytcp-uploads-dialog input[type=file], " + self.sel["file_input"]).first \
                .set_input_files(str(path))
            log.info("YouTube : vidéo envoyée, remplissage des champs…")
            page.locator(self.sel["title"]).first.wait_for(state="visible", timeout=120_000)

            self._fill(page, self.sel["title"], meta["title"])
            # la description n'est pas indispensable : si le champ résiste, on publie quand même
            self._fill(page, self.sel["description"], meta["description"], required=False)
            page.locator(self.sel["not_for_kids"]).first.click()
            _pause()

            for _ in range(3):  # Détails → Éléments vidéo → Vérifications → Visibilité
                page.locator(self.sel["next_button"]).first.click()
                _pause(1.5, 2.5)

            page.locator(self.sel["visibility"][self.privacy]).first.click()
            _pause()

            link = ""
            loc = page.locator(self.sel["video_link"]).first
            try:
                loc.wait_for(state="visible", timeout=60_000)
                link = loc.get_attribute("href") or loc.inner_text()
            except Exception:
                pass

            done = page.locator(self.sel["done_button"]).first
            deadline = time.time() + 900
            while time.time() < deadline:
                if done.is_enabled() and done.get_attribute("aria-disabled") != "true":
                    break
                time.sleep(5)
            else:
                raise RuntimeError("le bouton Publier n'est jamais devenu actif")
            done.click()
            _pause(4, 6)
            vid = link.rstrip("/").split("/")[-1] if link else "navigateur"
            return vid
        except Exception:
            self.s.screenshot(page, "youtube-erreur")
            raise
        finally:
            page.close()


class BrowserInstagram:
    """Publication d'un Reel sur instagram.com (ordinateur) : Créer → vidéo → Suivant → légende → Partager."""

    def __init__(self, session):
        self.s = session
        self.sel = session.sel["instagram"]

    def _click_text(self, page, texts, scope="", timeout=4_000):
        for t in texts:
            for loc in (page.locator(f"{scope} div[role='button']:text-is('{t}')"),
                        page.locator(f"{scope} button:text-is('{t}')"),
                        page.get_by_role("button", name=t, exact=True)):
                try:
                    el = loc.last if scope else loc.first
                    if el.count() and el.is_visible():
                        el.click(timeout=timeout)
                        return t
                except Exception:
                    pass
        return None

    def _dismiss(self, page):
        for t in ("Plus tard", "Pas maintenant", "Not now", "Not Now", "Annuler", "Cancel"):
            try:
                btn = page.get_by_role("button", name=t, exact=True).first
                if btn.count() and btn.is_visible():
                    btn.click(timeout=2_000)
                    _pause(0.5, 1)
            except Exception:
                pass

    def upload(self, path, meta):
        if not self.s.is_logged("instagram"):
            raise RuntimeError("Instagram : pas connecté (Réglages → Instagram → Se connecter)")
        page = self.s.ctx.new_page()
        try:
            page.goto(self.sel["home_url"], wait_until="domcontentloaded")
            _pause(3, 5)
            self._dismiss(page)                         # « Activer les notifications ? » etc.
            # 1) Créer
            opened = False
            for lab in self.sel["create_labels"]:
                loc = page.locator(f"svg[aria-label='{lab}']").first
                try:
                    if loc.count() and loc.is_visible():
                        loc.click(timeout=5_000)
                        opened = True
                        break
                except Exception:
                    pass
            if not opened:
                raise RuntimeError("Instagram : bouton « Créer » introuvable")
            _pause(1, 2)
            for t in self.sel["create_sub_texts"]:      # sous-menu « Publication / Reel / Live »
                try:
                    it = page.locator(f"a:has-text('{t}'), div[role='button']:has-text('{t}'), span:text-is('{t}')").first
                    if it.count() and it.is_visible():
                        it.click(timeout=3_000)
                        _pause(1, 2)
                        break
                except Exception:
                    pass
            # 2) Vidéo
            page.locator(self.sel["file_input"]).first.set_input_files(str(path))
            log.info("Instagram : vidéo envoyée, préparation…")
            _pause(3, 5)
            self._click_text(page, self.sel["ok_texts"], "div[role='dialog']")  # « les vidéos sont des reels »
            # 3) Recadrage : format d'origine (9:16), puis Suivant ×2 (recadrage → retouches → légende)
            try:
                crop = page.locator("svg[aria-label*='recadrage'], svg[aria-label*='Select crop'], "
                                    "svg[aria-label*='crop']").first
                if crop.count() and crop.is_visible():
                    crop.click(timeout=3_000)
                    _pause(0.5, 1)
                    for t in ("Original", "D'origine", "9:16"):
                        o = page.locator(f"div[role='dialog'] span:text-is('{t}')").first
                        if o.count() and o.is_visible():
                            o.click(timeout=3_000)
                            break
                    crop.click(timeout=3_000)
            except Exception:
                pass
            for _ in range(2):
                if not self._click_text(page, self.sel["next_texts"], "div[role='dialog']", 10_000):
                    raise RuntimeError("Instagram : bouton « Suivant » introuvable")
                _pause(2, 3)
            # 4) Légende
            cap = page.locator(self.sel["caption"]).first
            cap.wait_for(state="visible", timeout=30_000)
            cap.click()
            for word in meta.get("instagram_caption", meta["tiktok_caption"]).split(" "):
                page.keyboard.type(word, delay=random.randint(20, 60))
                if word.startswith("#"):
                    _pause(0.8, 1.3)
                    page.keyboard.press("Escape")       # ferme la liste de suggestions de hashtags
                page.keyboard.type(" ")
            _pause(1, 2)
            # 5) Partager, puis attendre la confirmation (l'envoi d'une vidéo peut prendre quelques minutes)
            if not self._click_text(page, self.sel["share_texts"], "div[role='dialog']", 10_000):
                raise RuntimeError("Instagram : bouton « Partager » introuvable")
            deadline = time.time() + 600
            while time.time() < deadline:
                for t in self.sel["success_texts"]:
                    try:
                        if page.get_by_text(t).first.is_visible():
                            log.info("Instagram : Reel partagé")
                            return "navigateur"
                    except Exception:
                        pass
                time.sleep(3)
            shot = self.s.screenshot(page, "instagram-incertain")
            raise RuntimeError(f"Instagram : partage non confirmé (capture : {shot})")
        except Exception:
            self.s.screenshot(page, "instagram-erreur")
            raise
        finally:
            page.close()
