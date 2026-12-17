# Duel de foot — jeu interactif pour live TikTok

Deux équipes s'affrontent avec les cadeaux du live. Chaque cadeau ajoute ses pièces à la jauge de son équipe. À 30 pièces, l'attaquant tire et marque. La première équipe à 3 buts gagne le match, puis un nouveau match démarre. Le compteur « matchs gagnés » est gardé d'un live à l'autre.

Les spectateurs participent aussi gratuitement :
- en écrivant **psg** ou **om** dans le chat (1 point, une fois toutes les 10 secondes par personne) ;
- avec leurs **likes**, qui comptent pour l'équipe qu'ils ont choisie.

## Lancer (Windows)

1. Installe **Node.js** (version LTS) depuis https://nodejs.org
2. Double-clique sur **lancer.bat** et entre ton pseudo TikTok. La première fois, il installe ce qu'il faut et ouvre le jeu.
3. Pour tester sans live, ouvre `http://localhost:8080/?demo`. La touche **D** affiche ou cache le panneau de test.

## Dans TikTok LIVE Studio ou OBS

Ajoute une source **Navigateur** avec l'adresse `http://localhost:8080`, en taille **1080 × 1920**. Laisse le serveur ouvert pendant tout le live.

## À l'écran pour les spectateurs

- Un bandeau en haut explique les règles, une à une, en boucle.
- Un panneau « COMMENT JOUER ? » s'affiche au début, après chaque match, puis environ toutes les minutes.
- En bas, chaque équipe a sa liste de cadeaux avec la **vraie image TikTok** et le **vrai prix en pièces**. Le serveur les récupère auprès de TikTok dès qu'il se connecte au live, et le jeu les garde en mémoire. En mode test, sans live, des emojis les remplacent.

## Nouveaux abonnés

Quand quelqu'un s'abonne, un grand bandeau rose s'affiche avec sa photo et son pseudo, et un petit carillon retentit. Si la personne a déjà choisi une équipe, elle lui rapporte aussi 5 points. Le son, le volume et les points se règlent dans `abonnement` de `config.js`.

Dans **TikTok LIVE Studio** ou **OBS**, le son passe directement. Dans un navigateur normal, il faut d'abord cliquer une fois dans la page : c'est une règle des navigateurs.

## Mode penalty (en plus du jeu de base)

Une séance de tirs au but, vue de derrière le tireur. Elle est dans une page séparée, le jeu de base n'est pas modifié.

- Adresse pour LIVE Studio ou OBS : **http://localhost:8080/penalty.html** (test : `/penalty.html?demo`).
- Chaque fois qu'une équipe atteint **30 pièces**, elle obtient un tir au but. Le **pseudo du dernier supporter** qui a donné s'affiche dans le dos du tireur.
- Avant chaque tir, un **compte à rebours** laisse aux supporters de l'autre équipe le temps d'**aider leur gardien** : chaque pièce envoyée augmente ses chances d'arrêt (+1 % par pièce, jusqu'à +40 %).
- Les issues possibles : but (parfois une panenka), arrêt du gardien, poteau, à côté ou au-dessus. Des pastilles ✓ ou ✕ gardent l'historique des tirs.
- La première équipe à **5 penaltys réussis** gagne la séance. Le compteur « séances gagnées » est séparé de celui du jeu de base.
- Équipes, cadeaux, chat, likes et abonnés fonctionnent comme dans le jeu de base. Les réglages propres au penalty sont dans la page de gestion, rubrique « Mode penalty ».

## Page de gestion (changer les équipes)

Pendant que le serveur tourne, ouvre **http://localhost:8080/admin.html** dans ton navigateur. Tu peux y faire tout ceci :

- **Choisir les deux équipes** parmi plus de 60 : Ligue 1, grands clubs européens et sélections nationales. Clique sur la carte « Équipe A » ou « Équipe B », puis sur l'équipe voulue dans la liste. Il y a une recherche et des onglets.
- **Modifier une équipe ou créer la tienne** : nom, abréviation, couleurs du maillot, de la bande, du short et du numéro, mots à écrire dans le chat.
- **Échanger les deux équipes** de côté.
- **Régler le match** : pièces pour 1 but, buts pour gagner, points du chat, des likes et des abonnés, son des abonnés.
- **Choisir les cadeaux de chaque équipe** : ajouter, supprimer, changer d'équipe. Quand ton live est connecté, les vrais cadeaux TikTok sont proposés avec leur image et leur prix.
- **Remettre le compteur des matchs gagnés à zéro**.

Clique sur **« Enregistrer et appliquer au jeu »** : le jeu se met à jour tout seul, même déjà ouvert dans OBS ou LIVE Studio. Les réglages sont gardés dans `reglages.json`, et le compteur de matchs gagnés est séparé pour chaque affiche.

La page de gestion ne peut enregistrer que depuis ce PC. Le bouton « Revenir aux réglages d'origine » remet ceux de `config.js`.

## Graphismes et performances
Les deux modes sont en vraie 3D (WebGL2) : stade modélisé, joueurs 3D articulés et animés (course, frappe, plongeon, célébration), ombres calculées en temps réel sous les 4 projecteurs, foule de plusieurs milliers de supporters.
- Rendu façon caméra TV : flou d'arrière-plan sur les tribunes, halo autour des lumières, étalonnage des couleurs, et vrais brins d'herbe en 3D devant la caméra en mode penalty.
- Sans carte graphique (pilote « Microsoft Basic Render Driver », machine virtuelle…), le jeu passe tout seul en **3D légère** : image calculée en plus petit puis agrandie, une seule ombre, décor calculé une seule fois puis recopié, personnages simplifiés. Pour forcer un mode : `rendu: '3d'`, `'leger'` ou `'2d'` dans `public/config.js`, ou `?rendu=leger` / `?rendu=2d` dans l'adresse. En 3D légère, le décor (stade, foule, herbe 3D, flou d'arrière-plan, ombres douces des 4 projecteurs) est calculé en haute qualité une seule fois ; à chaque image, seuls les joueurs, le ballon et leurs ombres sont redessinés. Si ça saccade encore, `?rendu=2d` est le plus fluide.
- Il faut une carte graphique (même modeste). OBS et TikTok LIVE Studio affichent la 3D sans réglage.
- Au démarrage, la pelouse est calculée (quelques secondes), c'est normal.
- Si ça rame : mets `qualite: 'basse'` dans `public/config.js`, ou ajoute `?qualite=basse` à l'adresse (ombres plus légères).
- Si l'ordinateur ne gère pas la 3D, le jeu repasse automatiquement en version 2D.

## Réglages (`public/config.js`)

- **Noms, couleurs et mots-clés** des deux équipes.
- **Pièces par but** (30) et **buts pour gagner** (3).
- **Liste des cadeaux** et l'équipe de chacun. La console du serveur affiche le nom exact de chaque cadeau reçu : recopie-le dans le fichier.

Les logos officiels des clubs ne sont pas utilisés : ce sont des marques déposées. Seuls les noms et les couleurs servent à reconnaître les équipes.
