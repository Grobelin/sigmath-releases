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
2. **Applique dans la PR** : santé, sauvegarde, Ward, profils d'armes (l'écart de chaque variante avec
   le profil standard est conservé), critiques, variantes « A chargé » et « Contre X », variantes issues
   des aptitudes que l'unité s'applique à elle-même (« Endommagé », bonus conditionnel au nom de
   l'aptitude), armes renommées ou ajoutées, unités apparues depuis le run précédent (hors Legends).
   Régénère `factions/index.json` (seules les factions modifiées changent de version).
3. **Signale sans appliquer** : aptitudes offensives non comprises (une seule fois), textes d'aptitudes
   modifiés, arme ou unité introuvable. Les auras, règles d'armée et Ward conditionnels ne sont pas modélisés.
4. Surveille la page Téléchargements AoS de Warhammer Community : nouveaux articles évoquant
   Battle Profiles, errata, FAQ, points, mises à jour de règles, battletomes.
5. S'il y a quelque chose à dire, ouvre la PR avec ce rapport ; sinon ne fait rien.

## Réglage à faire une fois
Dépôt → **Settings → Actions → General → Workflow permissions** : cocher
**Allow GitHub Actions to create and approve pull requests**. Sans cela, le run pousse la branche
et affiche un avertissement avec la marche à suivre.

## Fichiers
- `abilities.mjs` : lecture des tags et des aptitudes, variantes attendues (`node tools/factions-update/test.mjs`).
- `update.mjs` : le programme ; `lib.mjs` : lecture des pages, comparaison, index (testé hors ligne).
- `state/` : mémoire entre deux runs (unités vues, articles GW vus). Le premier run ne signale rien de « nouveau » : il dresse l'état de départ.
- Une variante saisie à la main n'est jamais supprimée, sauf « A chargé » / « Contre X » quand le tag correspondant a disparu.
