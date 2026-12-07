# Mise à jour automatique des factions

Outil qui compare le catalogue (`factions/*.json`) avec les fiches d'unités de Wahapedia
(`wahapedia.ru/aos4/factions/<faction>/<unité>`), puis ouvre une **pull request** à relire.
Rien n'est publié sans fusion de ta part.

## Lancer à la main (téléphone)
App GitHub → dépôt `sigmath-releases` → onglet **Actions** → **Mise à jour des factions** →
**Run workflow**. (Champ facultatif : limiter à quelques factions, ex. `skaven,seraphon`.)
Le lancement automatique a lieu chaque lundi matin.

## Ce que fait le run (environ 30 à 40 min)
1. Lit la page de chaque faction, puis chaque fiche d'unité (≈ 1 requête par seconde).
2. **Applique seul** les changements sûrs : santé, sauvegarde, et Atk/Touche/Blessure/Rend/Dégâts
   des armes qui n'ont qu'une variante. Régénère `factions/index.json` (la version d'une faction est
   l'empreinte de son contenu : seules les factions modifiées changent).
3. **Signale sans appliquer** : armes avec variantes, critiques / Charge / Anti changés, arme ajoutée
   ou retirée, unité introuvable, unité nouvelle sur Wahapedia (à ajouter à la main, avec ses variantes).
4. Surveille la page Téléchargements AoS de Warhammer Community : nouveaux articles évoquant
   Battle Profiles, errata, FAQ, points, mises à jour de règles, battletomes.
5. S'il y a quelque chose à dire, ouvre la PR avec ce rapport ; sinon ne fait rien.

## Réglage à faire une fois
Dépôt → **Settings → Actions → General → Workflow permissions** : cocher
**Allow GitHub Actions to create and approve pull requests**. Sans cela, le run pousse la branche
et affiche un avertissement avec la marche à suivre.

## Fichiers
- `update.mjs` : le programme ; `lib.mjs` : lecture des pages, comparaison, index (testé hors ligne).
- `state/` : mémoire entre deux runs (unités vues, articles GW vus). Le premier run ne signale rien de « nouveau » : il dresse l'état de départ.
- Non modélisé volontairement : buffs conditionnels, capacités de règle. Les variantes manuelles (« Endommagé », etc.) ne sont jamais réécrites.
