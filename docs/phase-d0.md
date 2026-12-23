# Phase D0 : résultats des tests Danse

Page : `/lab/danse`.

## Premier passage, 23/12/2026, Safari 26.4, dans l'onglet (app non installée)

| # | Test | Verdict | Mesures et remarques |
|---|---|---|---|
| 1 | Vidéo au ralenti avec le son | Mitigé | 0,5x et 0,75x acceptés, hauteur du son conservée. Demande : miroir et vitesse en même temps, miroir sur l'image seulement. MP3 impossible à choisir. |
| 2 | Musique en boucle | Non testé | Remarque : une pause à la reprise. |
| 3 | Musique et vidéo ensemble | Échec | Écart moyen 163 ms puis 94 ms, maximum 541 ms (limite : 80 ms). |
| 4 | Me filmer | Mitigé | 1280 x 720, 30 images/s, MP4, musique non coupée. « Pas très fluide ». Volume : pas de remarque. |
| 5 | Comparer deux vidéos | Réussi | Écart 2 à 7 ms. |
| 6 | Stockage | Non testé | |

Limite de ce passage : la page laissait plusieurs tests tourner en même temps. Les tests 4 et 5 ont été faits pendant que le test 3 jouait encore, ce qui peut expliquer une partie du manque de fluidité.

## Adaptation

- Musique : l'extrait est préparé à la bonne vitesse, puis bouclé par le moteur audio (`src/dance/stretch.ts`, `loopPlayer.ts`). Plus de trou à la reprise.
- Vidéo : elle suit l'horloge de la musique par de légers changements de vitesse, et ne saute qu'au-delà de 250 ms (`src/dance/follow.ts`).
- Choix de la chanson sans filtre de type de fichier.
- Un seul test à la fois.

Vérifié dans Chromium seulement : écart moyen 20 ms, 96 % des mesures sous 80 ms. **Tests 2, 3, 4 et 6 à refaire sur l'iPad.** Aucun ne bloque la phase D1, qui utilise le son de la vidéo. 2 et 3 sont nécessaires avant D3, 4 avant D4, 6 avant D2.
