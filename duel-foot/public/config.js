// ============================================================
//  DUEL DE FOOT — réglages
//  Modifie ce fichier puis recharge la page (F5 / « Actualiser » dans OBS).
// ============================================================
window.FOOT_CONFIG = {
  // Les deux équipes (A attaque vers le haut, B vers le bas)
  equipeA: { nom: "PSG",       court: "PSG", maillot: "#0b2a6b", bande: "#e30613", short: "#0b2a6b", texte: "#ffffff", gardien: "#1fae5b", motsCles: ["psg", "paris"] },
  equipeB: { nom: "MARSEILLE", court: "OM",  maillot: "#ffffff", bande: "#2fa8e0", short: "#ffffff", texte: "#2fa8e0", gardien: "#f2c200", motsCles: ["om", "marseille", "ohm"] },

  rendu: 'auto',        // 'auto' (3D complète avec carte graphique, 3D légère sans), '3d', 'leger' ou '2d'
  qualite: 'haute',      // 'haute' ou 'basse' (si le jeu rame sur un PC sans carte graphique)
  piecesParBut: 30,      // pièces à atteindre pour marquer un but
  butsPourGagner: 3,     // premier à X buts

  // Chat : écrire « psg » ou « om » donne des points (une fois toutes les X secondes par personne)
  chat: { points: 1, attente: 10 },

  // Likes : comptent pour l'équipe déjà choisie par la personne (via le chat ou un cadeau)
  likes: { tous_les: 100, points: 3 },

  // Nouvel abonné : bandeau + son. points = points donnés à son équipe (si elle est connue), 0 = aucun
  abonnement: { son: true, volume: 0.6, points: 5 },

  // Mode PENALTY (page penalty.html) : n'affecte pas le jeu de base
  penalty: {
    piecesParTir: 30,          // pièces pour avoir droit à un tir au but
    butsPourGagner: 5,         // premier à X penaltys réussis
    chanceBut: 0.72,           // chance de marquer sans bonus (0 à 1)
    bonusGardienParPiece: 0.01,// pendant le compte à rebours, chaque pièce de l'équipe adverse aide le gardien (+1 %)
    bonusGardienMax: 0.4,      // aide maximale du gardien (+40 %)
    compteARebours: 4          // secondes avant chaque tir (le temps pour l'équipe adverse d'aider son gardien)
  },

  // Cadeau qui n'est pas dans la liste : "camp" = compte pour l'équipe de la personne, "aucun" = ignoré
  cadeau_inconnu: "camp",

  // ----------------------------------------------------------
  //  CADEAUX
  //  nom    : nom EXACT du cadeau côté TikTok (le serveur l'affiche dans sa console)
  //  equipe : "A" ou "B"
  //  pieces : valeur en pièces (pour l'affichage ; les vraies pièces envoyées par TikTok sont utilisées)
  //  icone  : emoji affiché (ou image: "https://...png")
  //  points : optionnel, pour forcer un nombre de points différent des pièces
  // ----------------------------------------------------------
  cadeaux: [
    { nom: "Rose",          equipe: "A", pieces: 1,   icone: "🌹" },
    { nom: "Finger Heart",  equipe: "A", pieces: 5,   icone: "🫰" },
    { nom: "Perfume",       equipe: "A", pieces: 20,  icone: "🧴" },
    { nom: "Hand Hearts",   equipe: "A", pieces: 100, icone: "🫶" },
    { nom: "Corgi",         equipe: "A", pieces: 299, icone: "🐶" },

    { nom: "GG",            equipe: "B", pieces: 1,   icone: "🧽" },
    { nom: "Ice Cream Cone",equipe: "B", pieces: 1,   icone: "🍦" },
    { nom: "Doughnut",      equipe: "B", pieces: 30,  icone: "🍩" },
    { nom: "Confetti",      equipe: "B", pieces: 100, icone: "🎊" },
    { nom: "Money Gun",     equipe: "B", pieces: 500, icone: "💸" }
  ]
};
