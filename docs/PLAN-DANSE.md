# Plan de code : section « Danse »

2026-12-23. Complète `docs/PLAN.md`, qui reste valable pour le reste de l'app. Pour la section Danse et la synchronisation, c'est ce fichier qui fait foi.

**Statut : accepté le 2026-12-23, stockage Cloudflare R2.** Toutes les phases (D1 à D5) sont construites, D3, D4, D5 et D2 d'affilée à la demande de l'utilisatrice le 2026-12-23. À vérifier sur iPad. La synchronisation attend que l'utilisatrice crée l'espace Cloudflare et remplisse les variables Vercel. Écarts avec ce plan : `docs/decisions.md`.

## 1. Objectif

Apprendre une chorégraphie à partir de la vidéo du professeur : la ralentir, la découper, la retourner en miroir, la répéter en boucle avec sa propre musique, se filmer, repérer ses erreurs et les retravailler. Vidéos et découpages suivent l'utilisatrice d'un appareil à l'autre.

### Ce que ce plan change dans `docs/PLAN.md`

| Point du plan d'origine | Changement |
|---|---|
| « Synchronisation entre appareils » hors périmètre | Demandée par l'utilisatrice, phase D2 |
| « Pas de service tiers non prévu » | Un stockage compatible S3 devient prévu (Cloudflare R2 recommandé) |
| « Pas de compte » | Toujours vrai : un code secret unique, saisi une fois par appareil |
| iPad en paysage d'abord | Les écrans Danse et Réglages > Synchronisation doivent aussi marcher à 375 px de large et sur ordinateur |

Restent interdits : télécharger depuis YouTube ou TikTok, masquer ou transformer le lecteur YouTube, clé dans le client ou le dépôt (**le dépôt est public**), fichier vidéo entier en mémoire.

## 2. Décisions

| Sujet | Décision | Raison |
|---|---|---|
| Musique | Fichiers importés (`audio/*`, ou le son d'une vidéo). Pas d'API Spotify. | Le SDK Spotify n'a pas de réglage de vitesse, et ses règles interdisent de synchroniser un titre avec une vidéo. |
| Vidéo | Fichiers seulement. Pas de lien YouTube pour la vidéo du prof. Une chanson peut venir d'un lien, jouée dans le lecteur YouTube (`src/dance/Tube.tsx`, 24/12/2026). | Pas de miroir possible sans transformer le lecteur. |
| Découpage | À la main, avec la `Timeline` existante. Pas d'IA. | Peu fiable sur un plan fixe (voir `decisions.md`, phase 12). |
| Vitesse | Vidéo et son de la vidéo : `playbackRate` avec `preservesPitch = true`. Musique importée : extrait étiré puis bouclé en Web Audio (`src/dance/stretch.ts`, `loopPlayer.ts`). | Les éléments média laissaient une pause à la reprise et un écart jusqu'à 541 ms (D0). |
| Enregistrement | Caméra **sans micro** (`audio: false`). | Sur iOS, capter le micro baisse le volume des autres sons (bug WebKit 236219, encore ouvert). La musique est rejouée en phase à la relecture. |
| Données Danse | Tables séparées, pas de nouveau champ dans `sources`. | Les vidéos de danse n'apparaissent pas dans l'accueil, la bibliothèque ou les séances d'étirements. |
| Temps de référence | Tout (parties, repères, prises) est exprimé en secondes de la **vidéo du professeur**. | Un seul repère de temps : on relie musique, prise et marque sans ambiguïté. |

## 3. Modèle de données

Dexie `version(3)`, tables ajoutées, aucune table existante modifiée. Types dans `src/dance/types.ts`.

```ts
interface Choreo {
  id: string; title: string; teacher?: string
  createdAt: string; lastPracticedAt?: string
}
interface DanceVideo {
  id: string; choreoId: string; title: string
  durationSec: number; width: number; height: number
  opfsPath: string; sizeBytes: number; mime: string; thumbId?: string
  mirrored: boolean             // affichage retourné, mémorisé par vidéo
  draftSegs?: Segment[]         // découpage en cours
  trackId?: string              // musique associée
  musicOffsetSec?: number       // instant musique = instant vidéo + décalage
  beat?: { bpm: number; firstOneSec: number } // premier « 1 », en temps vidéo
  createdAt: string
}
interface DancePart {
  id: string; choreoId: string; videoId: string
  name: string; order: number; startSec: number; endSec: number
  note?: string
  clipId?: string               // extrait de musique choisi à la main : remplace le calage de la vidéo
  level: 'new' | 'learning' | 'known'
  bestRate?: number             // vitesse la plus haute marquée « réussie »
}
interface Track {
  id: string; title: string; durationSec: number
  opfsPath: string; sizeBytes: number; mime: string; createdAt: string
}
interface MusicClip { id: string; choreoId: string; trackId: string; name: string; startSec: number; endSec: number }
interface Take {
  id: string; choreoId: string; videoId: string; partIds: string[]
  opfsPath: string; sizeBytes: number; mime: string; durationSec: number
  refStartSec: number; rate: number   // où en était la vidéo du professeur, et à quelle vitesse
  delaySec: number                    // recalage fin, réglable à la relecture
  favorite: boolean                   // seules les favorites sont synchronisées
  createdAt: string
}
interface Mark {
  id: string; choreoId: string; videoId: string; partId?: string; takeId?: string
  refSec: number                      // temps de la vidéo du professeur
  kind: 'arms' | 'legs' | 'timing' | 'direction' | 'memory' | 'energy' | 'other'
  note?: string; state: 'open' | 'fixed'; createdAt: string; fixedAt?: string
}
interface PracticeLog { id: string; choreoId: string; startedAt: string; activeSec: number; loops: number }
```

Correspondances, en fonctions pures testées (`src/dance/time.ts`) :

- `refSec = take.refStartSec + (takeSec - take.delaySec) * take.rate`, et l'inverse.
- `musicSec = refSec + video.musicOffsetSec`, sauf si la partie a un `clipId` : `musicSec = clip.startSec + (refSec - part.startSec)`.

Une marque survit à la suppression de sa prise. Supprimer une chorégraphie supprime ses vidéos, parties, extraits, prises et marques, après confirmation. Une musique utilisée par une autre chorégraphie est gardée.

La sauvegarde JSON (`src/data/backup.ts`) inclut ces tables, en listes facultatives : les anciennes sauvegardes se restaurent toujours.

## 4. Écrans et adresses

| Adresse | Écran | Contenu |
|---|---|---|
| `/` | Accueil | Un accès « Danse » dans l'en-tête, à côté de « Collection » |
| `/danse` | Mes chorés | Cartes (vignette, titre, parties connues sur total, à retravailler), « Nouvelle choré » |
| `/danse/:choreoId` | Une choré | Vidéos, parties avec leur niveau, musiques, prises, « À retravailler ». Bouton principal « Répéter ». |
| `/danse/decoupage/:videoId` | Découper | Frise existante, « Couper ici », nom de chaque partie |
| `/danse/repeter/:choreoId` | Répéter | Voir ci-dessous. Paramètres `?part=` et `?mark=` |
| `/danse/filmer/:choreoId` | Me filmer | Phase D4 |
| `/danse/prise/:takeId` | Comparer | Phase D4 |

### Répéter

- Vidéo aussi grande que possible, jamais rognée. En paysage, commandes à droite ; en portrait, dessous.
- Toujours visibles : Lecture ou Pause (76 px), recommencer, partie précédente et suivante, vitesse, « Miroir ».
- Vitesses : 0,25 / 0,5 / 0,6 / 0,75 / 0,9 / 1 / 1,25 / 1,5x.
- « Pause entre deux boucles » : 0, 3, 5 ou 10 s, avec décompte affiché et bips (`src/audio/beep.ts`).
- « Vitesse qui monte » : départ, arrivée, pas, nombre de boucles par palier (par défaut 50 %, 75 %, 100 %, 3 boucles chacun).
- « Enchaîner » : 1, puis 1 + 2, puis 1 + 2 + 3. Passage au palier suivant par un bouton « C'est bon ».
- Son : vidéo, ma musique, muet (Spotify en fond).
- Écran allumé : `useWakeLock`. Raccourcis clavier (ordinateur, télécommande Bluetooth) : espace, flèches, `m` pour le miroir.
- Miroir : `transform: scaleX(-1)` sur l'élément vidéo seulement, sans les commandes natives du lecteur, jamais sur les textes ni les commandes. Miroir et vitesse se règlent ensemble, pendant la lecture (demande de l'utilisatrice).

## 5. Code : quoi réutiliser, quoi extraire

| Existant | Action |
|---|---|
| `src/import/Timeline.tsx` | Réutiliser. Rendre configurable tout libellé qui parle d'« exercice ». |
| `src/import/segments.ts` | Réutiliser. Le préfixe « Exercice N » de `renumber`, `defaultName`, `isDefaultName` et `wholeVideo` devient un paramètre (défaut inchangé), pour « Partie N ». |
| `src/video/LoopVideo.tsx` | Ajouter `rate` et `mirrored`, facultatifs, comportement actuel par défaut. |
| `src/data/importFile.ts` | Extraire de `importVideoFile` la partie « vérifier l'espace, lire les métadonnées, copier, faire la vignette » dans `storeVideoFile`. `importVideoFile` l'appelle : aucun changement visible. |
| `src/data/opfs.ts` | `writeVideoFile` accepte aussi un flux avec sa taille (téléchargements de D2). Garder le repli par worker. |
| `src/screens/Split.tsx` | Ne pas le généraliser (597 lignes liées aux exercices). Écrire `DanceSplit.tsx`, plus petit, avec `Timeline` et `segments.ts`. |

Nouveaux dossiers : `src/dance/` (types, temps, moteur, écrans) et `src/sync/` (phase D2).

### Moteur de répétition

`src/dance/practice.ts` : réducteur pur sur le modèle de `src/engine/session.ts`, avec tests. États `ready`, `gap` (décompte), `playing`, `paused`. Événements `START`, `LOOP_END`, `GAP_DONE`, `PAUSE`, `RESUME`, `SET_RATE`, `NEXT_PART`, `PREV_PART`, `STEP_OK`. Il calcule l'intervalle à lire, la vitesse et le numéro de boucle. Il ne touche ni à la vidéo ni au son.

### Musique et vidéo ensemble

`src/dance/usePlaybackPair.ts` : la musique mène, la vidéo muette suit. Un saut dans la musique s'entend, une petite correction de l'image se voit à peine.

- La musique boucle seule dans le moteur audio. Son horloge donne la position de référence.
- Toutes les 100 ms, la vidéo corrige son écart par un léger changement de vitesse (15 % au plus). Au-delà de 250 ms, elle saute, en visant un peu plus loin selon le temps que prennent ses sauts (`src/dance/follow.ts`).
- L'audio est débloqué dans le geste de l'utilisatrice, sinon Safari le refuse.
- Un extrait de musique se décode d'un bloc : 60 Mo au plus par fichier.

## 6. Synchronisation

### Côté service

Cloudflare R2, compartiment privé, par son API compatible S3. Le code ne dépend que de l'API S3 : l'adresse est une variable, ce qui laisse la porte ouverte à un autre fournisseur. Tout nouveau fournisseur est à revérifier sur les écritures conditionnelles.

Fonction Vercel `api/sync.ts` (un seul fichier, sans import local, voir `decisions.md` phase 12), signature par le paquet `aws4fetch`.

| Demande | Effet |
|---|---|
| `GET ?action=status` | `{ enabled }`, sans code. L'app cache la synchronisation si elle n'est pas configurée. |
| `GET ?action=state` | Renvoie `state.json` et son ETag |
| `PUT ?action=state` | Écrit `state.json` avec `If-Match` (ou `If-None-Match: *` la première fois). Renvoie 412 si un autre appareil a écrit entre-temps. |
| `POST ?action=upload` | `{ fileId, sizeBytes, mime }` : adresse signée PUT, 1 h. Refuse au-delà de 9 Go au total. |
| `POST ?action=download` | Adresse signée GET, 1 h |
| `POST ?action=confirm` | Vérifie par HEAD que l'objet existe et a la bonne taille |
| `POST ?action=delete` | Supprime un fichier |

Variables Vercel : `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `SYNC_CODE`.

Sécurité :

- `SYNC_CODE` : au moins 20 caractères tirés au hasard, envoyé en en-tête, comparé à durée constante. Sans lui, 401 sur tout sauf `status`.
- `fileId` validé par une expression stricte (UUID). Aucun chemin libre.
- La clé d'accès est limitée à ce compartiment. CORS du compartiment limité aux adresses de l'app.
- Le code n'est écrit ni dans la sauvegarde JSON ni dans les journaux.

### Côté app

- `syncMeta` (Dexie) : une ligne par enregistrement, `{ key, updatedAt, deleted, dirty }`, tenue à jour par les hooks Dexie `creating`, `updating`, `deleting`. Aucun type existant à modifier. Prévoir un drapeau pour que les écritures venues de la synchronisation ne se marquent pas elles-mêmes, et vérifier par un test le comportement de `clear()` et `bulkPut`.
- Fusion (`src/sync/merge.ts`, pure, testée) : la modification la plus récente gagne, enregistrement par enregistrement. Une suppression est gardée 90 jours. Après un 412 : relire, fusionner, réécrire, 3 essais.
- Tables synchronisées : toutes les tables Danse, `sources`, `exercises`, `workouts`, `activities`, `sessionLogs`, `settings` et les vignettes de ces éléments. Pour `takes`, seulement les favorites.
- `stickerUnlocks` et `jokerUses` : lire l'état distant avant tout tirage. Une même semaine ou une même séance ne donne qu'une pochette ; en cas de doublon, garder la plus ancienne.
- Vignettes : un fichier par vignette, pas dans `state.json`, pour qu'il reste petit.
- Quand : à l'ouverture, au retour au premier plan, et 5 s après la dernière modification. Pas de tâche de fond sur iOS : prévenir que l'envoi d'une vidéo demande de garder l'app ouverte.
- Envoi par `XMLHttpRequest` (progression), avec le `File` lu depuis OPFS. Téléchargement par flux vers OPFS. Jamais de fichier entier en mémoire.
- États d'une vidéo, toujours écrits en toutes lettres : « Sur cet appareil », « En ligne », « Sur les deux ». « Libérer de la place » retire la copie locale, seulement après un `confirm` réussi.
- Supprimer une vidéo prévient : « Elle sera supprimée sur tous tes appareils. »

### Alerte de place (demande de l'utilisatrice, 2026-12-23)

- La fonction renvoie la place réellement occupée : somme des tailles de tous les objets du compartiment, recalculée à chaque demande d'envoi et à l'ouverture de Réglages.
- Réglages > Synchronisation : jauge toujours visible, « 3,2 Go sur 10 Go gratuits ».
- À 7 Go : message sur l'accueil et avant chaque envoi, « Il reste 3 Go gratuits en ligne », avec un lien vers la liste des vidéos en ligne, de la plus lourde à la plus légère.
- À 8,5 Go : même message, en couleur d'alerte, à chaque ouverture.
- À 9 Go : plus aucun envoi de fichier. Le message explique pourquoi et quoi supprimer. Les découpages et les marques continuent de se synchroniser.
- Un envoi qui ferait dépasser 9 Go est refusé avant de commencer.
- Tests automatiques sur chaque seuil. Seuils dans `src/sync/limits.ts`.
- Pendant la phase D2, la guider pas à pas pour créer l'espace Cloudflare, et vérifier dans la documentation si Cloudflare propose aussi une alerte par e-mail.

### Première activation

Si l'appareil et l'espace en ligne ont tous deux des données, on fusionne, on n'écrase jamais. Une sauvegarde JSON automatique est proposée juste avant. Les réglages en ligne l'emportent sur ceux d'un appareil neuf.

## 7. Filmer et comparer

- `getUserMedia({ video: { facingMode: 'user', width: 1280, height: 720 }, audio: false })`, puis `MediaRecorder` (MP4 si accepté, sinon WebM), environ 2,5 Mbit/s, soit 19 Mo par minute.
- Écrire les morceaux au fur et à mesure dans OPFS. Prise limitée à 5 minutes.
- Décompte de 5 ou 10 s, le temps de se placer. Noter `refStartSec` et `rate` au premier `onstart`.
- Aperçu en miroir. Le fichier n'est pas retourné : le miroir reste un choix d'affichage.
- Arrêter la caméra en quittant l'écran ou quand l'app passe en arrière-plan.
- Comparer : deux vidéos côte à côte (l'une sur l'autre en portrait) ou superposées avec transparence. Mêmes commandes, même vitesse. Le professeur mène, la prise est recalée. Réglage fin du décalage, ± 0,05 s et ± 0,2 s.
- « Marquer une erreur » met en pause, propose les six étiquettes et une note facultative. Les marques apparaissent sur la frise.
- « À retravailler » : toucher une marque ouvre « Répéter » en boucle de 3 s avant à 3 s après, à 0,5x. « C'est réussi » la ferme, on peut la rouvrir.
- Plus de 5 prises non favorites pour une partie : proposer d'effacer les plus anciennes. Ne jamais effacer sans accord.
- Accès refusé : expliquer où le rétablir dans les réglages de l'iPad.

## 8. Phases

### D0. Tests sur iPad (page `/lab/danse`)

| # | Test | Réussi si | Sinon |
|---|---|---|---|
| 1 | Vidéo avec son à 0,5x et 0,75x | Hauteur du son normale, qualité acceptable | Couper le son sous 0,75x, ou étirement en Web Audio |
| 2 | Extrait de musique en boucle à 0,5x, 0,75x et 1x | Reprise sans trou gênant | Pause courte par défaut entre les boucles |
| 3 | Musique et vidéo muette ensemble, 2 minutes, 10 boucles | Écart affiché sous 80 ms | Revoir le seuil, ou recaler à chaque boucle seulement |
| 4 | Caméra avant sans micro pendant que la musique joue, 30 s | Volume inchangé, fichier relisible | Filmer sans musique, avec un décompte |
| 5 | Avancer et reculer dans la prise, puis deux vidéos côte à côte | Déplacement précis, lecture fluide | Une vidéo à la fois, avec bascule |

Le test 6 reprend le test 5 de la phase 0 (stockage), noté « Non passé » dans `docs/phase0.md`. Résultats dans `docs/phase-d0.md`. Terminée quand les six verdicts sont notés.

### D1. Répéter avec une vidéo

Tables Dexie v3 et sauvegarde, accès « Danse », mes chorés, import, `DanceSplit`, écran « Répéter » complet avec le son de la vidéo.
Terminée quand : elle importe une vidéo de son professeur, la coupe en 4 parties, en répète une à 0,5x en miroir, puis enchaîne 1 + 2. Les écrans d'étirements n'ont pas changé.

### D2. Synchronisation

`api/sync.ts`, `src/sync/`, carte « Synchronisation » dans Réglages, états des vidéos, vidéos d'étirements comprises. Fournir un pas à pas sans jargon pour créer l'espace R2 et remplir les variables Vercel ; elle saisit elle-même les clés dans Vercel, jamais dans une conversation.
Terminée quand : une vidéo découpée sur un appareil s'ouvre déjà découpée sur un autre ; modifier deux parties différentes hors ligne sur deux appareils ne perd rien.

### D3. Musique

Import, extraits sur une frise avec forme d'onde (décodage unique, seuls les pics sont gardés), calage par « Le 1 est ici » sur la vidéo puis sur la musique, choix d'un extrait par partie, lecture couplée.
Terminée quand : elle répète une partie sur sa musique à 0,75x, et la musique tombe juste à l'oreille pendant 10 boucles.

### D4. Me filmer

Section 7 en entier.
Terminée quand : elle se filme, compare, pose 3 marques, en retravaille une et la ferme.

### D5. Comptes et progression

« Taper le tempo » (8 touches au moins, médiane des écarts), affichage et clic de 1 à 8 qui suivent la vitesse, coupes aimantées au « 1 », niveaux et meilleure vitesse, « Mélanger », conseil « filmer de dos » à l'import, « Noter dans ma semaine » (crée une `Activity` « Danse », les règles de série ne changent pas).
Terminée quand : les comptes restent justes à 0,5x et 1x sur une partie de 30 s.

## 9. Tests automatiques

- Vitest : `time.ts` (aller-retour prise et référence, vitesses différentes), `practice.ts` (boucles, paliers, enchaînement, dernière partie), `merge.ts` (conflits, suppressions, 412, ordre des appareils indifférent), tempo, sauvegarde ancienne et nouvelle, migration Dexie de v2 à v3 avec des données existantes.
- `api/sync.ts` avec un faux S3 : code absent ou faux, `fileId` invalide, plafond de 9 Go, 412. Ces tests vont dans `tests/`.
- Navigateur (Chromium) : parcours D1 de bout en bout. Pour D4, `--use-fake-device-for-media-stream`.
- Rien de tout cela ne remplace l'iPad : lister ce qui reste à vérifier à la fin de chaque phase.

## 10. Hors périmètre

Comparaison automatique des postures, liens YouTube, partage de chorés, séparation de la voix et de la musique, montage ou export vidéo.
Les postures pourront venir plus tard : les prises et les temps de référence contiennent déjà ce qu'il faudrait.

## 11. Sources

- [Lecteur web de Spotify](https://developer.spotify.com/documentation/web-playback-sdk/reference), [règles de Spotify](https://developer.spotify.com/policy/)
- [Tarifs R2](https://developers.cloudflare.com/r2/pricing), [adresses signées R2](https://developers.cloudflare.com/r2/api/s3/presigned-urls/), [compatibilité S3 de R2](https://developers.cloudflare.com/r2/api/s3/api/)
- [Bug WebKit 236219](https://bugs.webkit.org/show_bug.cgi?id=236219) (volume pendant la capture du micro)
- [Règles de stockage de WebKit](https://webkit.org/?p=14403)

## Première relecture (23/12/2026)
Construit : vidéo sans à-coups avec la musique, lecteur de musique, prise et comparaison à la verticale côte à côte sur tout l'écran, plein écran avec ralenti, séance de danse de 10 minutes qui compte et donne sa pochette. Détails dans `decisions.md`, lignes « Relecture 1 ». À vérifier sur l'iPad.
