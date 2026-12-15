# ClipBot

Récupère automatiquement des clips de créateurs **qui t'ont donné leur autorisation**,
les monte en vertical (caméra + jeu, sous-titres) et les **prépare** pour YouTube Shorts, TikTok et Instagram.
**ClipBot ne publie jamais lui-même** : tu publies depuis ton téléphone (page « À publier »). Notification ntfy à chaque vidéo prête ou erreur.

## Installation et mises à jour depuis GitHub

```bash
apt install -y git
git clone https://github.com/TON-COMPTE/ClipBot.git /opt/clipbot-src
cd /opt/clipbot-src && bash install.sh      # première installation
bash /opt/clipbot-src/update.sh             # chaque mise à jour ensuite
```

`update.sh` récupère la dernière version, garde tes réglages, cookies, mot de passe et historique,
et ajoute seulement les nouveaux réglages.

## Interface web (http://IP-DU-CT:8080, réseau local uniquement)

Sur téléphone, l'interface passe en mode appli : barre de menu en bas, listes en cartes.
iPhone : Safari → Partager → « Sur l'écran d'accueil » (l'icône est ton logo).


- **Tableau de bord** : clips publiés, erreurs, boutons Lancer / Essai sans publier.
- **Historique** : chaque clip, avec Réessayer (erreur) ou Oublier.
- **Chaînes** : streamers autorisés (pseudo Twitch + vues minimum).
- **Réglages** : rythme, clés Twitch, **jeux autorisés** (ex. `Grand Theft Auto VI`), titre de secours,
  textes, **logo dans la vidéo** (envoi du PNG, position haut/bas, taille), ntfy.
- **Cookies** : cookies.txt pour les téléchargements YouTube (seulement si YouTube bloque).
- **Captures** et **Logs** : aperçus vidéo, captures d'erreur, journal.

Mot de passe : `runuser -u clipbot -- /opt/clipbot/venv/bin/python /opt/clipbot/web.py --set-password`
(double authentification facultative : `--setup-2fa`).

## Fonctionnement

1. **Twitch** : clips les plus vus des dernières 48 h (API officielle Helix).
   **Rediffusions Twitch** : plusieurs moments forts par live, trouvés de trois façons :
   passages repris par des **comptes de clippers YouTube / TikTok** (retrouvés dans le live par empreinte
   sonore, même accélérés, avec musique ou coupés — prioritaires), passages clippés par les viewers, et
   moments forts détectés par un **modèle qui apprend** à partir de tous ces passages clippés (au volume
   sonore tant qu'il a moins de 12 exemples). Un passage déjà publié n'est jamais repris.
   Banc d'essai (lives de test, 300+ Shorts déformés) : ~93 % retrouvés à ±1 s, quasi aucun faux positif.
   **YouTube** : moments les plus revus des vidéos récentes (heatmap « Most replayed »).
2. Téléchargement avec yt-dlp (seulement l'extrait utile pour YouTube).
3. Montage ffmpeg 1080×1920, 30 i/s, ≤ 59 s, sous-titres auto (faster-whisper).
4. Vidéo + textes rangés dans « À publier », notification ntfy.
5. Base SQLite : un clip n'est jamais posté deux fois ; limites par passage et par 24 h.

## Installation (conteneur Debian sur Proxmox)

Prévois un CT Debian 13 avec 2 cœurs, 4 Go de RAM (Whisper) et 15 Go de disque.

```bash
cd clipbot
bash install.sh
nano /opt/clipbot/config.yaml
```

## Publication : toujours par toi

ClipBot fait tout sauf le dernier geste : il trouve le moment fort, monte la vidéo, prépare le titre,
la description et les légendes, puis t'envoie une **notification ntfy** à chaque créneau.
Dans l'interface, page **📲 À publier** :
1. **Partager la vidéo** → choisis TikTok, YouTube ou Instagram (partage direct sur téléphone en HTTPS) ;
2. **Copier** la légende et colle-la ;
3. sur TikTok, ajoute un son tendance (volume très bas) ;
4. **J'ai publié** (colle le lien du Short YouTube si tu veux que ClipBot apprenne de ses vues).

Les plateformes voient une vraie appli sur un vrai téléphone : plus de signal « robot ».
Les vidéos non publiées sont effacées au bout de 7 jours.

## Reels animés (Claude & plugins)

Menu **🎞️ Reels** : le personnage RedifStream présente un outil de Claude ou un plugin (connecteurs, skills,
Claude Code, MCP…). ClipBot fait la voix off (edge-tts, gratuit), l'animation (Chromium) et les sous-titres,
puis range la vidéo dans **📲 À publier** avec sa légende. Un reel à chaque créneau choisi.
- Bibliothèque de 12 scripts (`reels_scripts.json`) ; ajoute les tiens depuis la page (ils passent en premier).
- Facultatif : ton IA locale (Ollama) écrit un nouveau script à chaque fois.
- Les reels ne comptent pas dans le rythme des clips de streamers.

## Test puis automatisation

```bash
cd /opt/clipbot
runuser -u clipbot -- venv/bin/python clipbot.py --dry-run -v   # vidéos dans preview/, rien n'est publié
systemctl enable --now clipbot.timer                       # 12h, 17h, 19h, 21h
journalctl -u clipbot -f                                   # logs
```

## Bon à savoir
- Garde une preuve écrite de chaque autorisation (message, mail, contrat de clipping).
- La description crédite automatiquement le créateur avec un lien vers sa chaîne.
- Si YouTube bloque yt-dlp (« Sign in to confirm you're not a bot »), exporte un `cookies.txt`
  et renseigne `ytdlp_cookies` dans la config.
- Mets à jour yt-dlp régulièrement : `/opt/clipbot/venv/bin/pip install -U yt-dlp`.
