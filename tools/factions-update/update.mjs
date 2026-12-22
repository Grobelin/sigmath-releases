#!/usr/bin/env node
// Vérifie les 26 factions du catalogue contre Wahapedia, aligne profils, Ward, variantes et
// nouvelles unités, signale ce qui ne se modélise pas, surveille les nouveautés AoS de Warhammer Community.
// Usage : node update.mjs [--factions a,b] [--report rapport.md] [--delay 800] [--no-gw]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { unitLinks, sidelinedLinks, parseUnit, compareUnit, newUnit, buildIndex, normName, linkKey, text } from './lib.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]); };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'factions');
const STATE = path.join(ROOT, 'tools', 'factions-update', 'state');
const DELAY = Number(arg('delay', 800));
const ONLY = arg('factions', '') ? String(arg('factions')).split(',').map((s) => s.trim()).filter(Boolean) : null;
const UA = 'Mozilla/5.0 (compatible; SigMathFactionWatch/1.0; +https://github.com/Grobelin/sigmath-releases)';
const SKIP = new Set(['index', 'manifestations-generiques']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' } });
      if (r.status === 404) return null;
      if (r.ok) { const h = await r.text(); await sleep(DELAY); return h; }
      if (r.status !== 429 && r.status < 500) throw new Error(`HTTP ${r.status}`);
    } catch (e) { if (t === 3) throw e; }
    await sleep(3000 * (t + 1));
  }
  throw new Error('trop d’échecs : ' + url);
}
const readJson = (p, d) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d);
fs.mkdirSync(STATE, { recursive: true });

const missing = {};
const unread = {}; // aptitude non comprise -> unités concernées
const out = { changed: [], review: [], newUnits: [], abilities: [], errors: [], gw: [] };
const hash = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 10);
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((f) => !SKIP.has(f) && (!ONLY || ONLY.includes(f))).sort();

for (const slug of files) {
  const jpath = path.join(DIR, slug + '.json');
  const data = readJson(jpath);
  const base = `https://wahapedia.ru/aos4/factions/${slug}/`;
  try {
    const page = await get(base);
    if (!page) { out.errors.push(`${slug} : page de faction introuvable (slug changé ?)`); continue; }
    const links = unitLinks(page, slug);
    const sidelined = sidelinedLinks(page);
    const pages = new Map(); // nom normalisé -> fiche
    for (const l of links) {
      const h = await get('https://wahapedia.ru' + l);
      const u = h && parseUnit(h);
      if (u && !pages.has(linkKey(l))) pages.set(linkKey(l), { ...u, link: l });
    }
    const st = readJson(path.join(STATE, slug + '.json'), null);
    const known = new Set(data.units.map((u) => normName(u.name)));
    const fname = data.factions[0].name;
    const lines = [];
    const next = { units: [], abilities: {}, auto: {}, unknown: {} };
    const note = (key, label, p, unknown) => {
      // Aptitudes non comprises : signalées une seule fois.
      const seen = st?.unknown?.[key] ?? [];
      const fresh = unknown.filter((n) => !seen.includes(hash(p.abilities.filter((a) => a.name === n))));
      if (unknown.length) next.unknown[key] = unknown.map((n) => hash(p.abilities.filter((a) => a.name === n)));
      for (const n of fresh) (unread[`**${fname}** : ${n}`] ??= []).push(`[${label}](https://wahapedia.ru${p.link.replace(/ /g, '%20')})`);
      next.abilities[key] = hash(p.abilities);
      if (st?.abilities?.[key] && st.abilities[key] !== next.abilities[key]) out.review.push(`**${fname} / ${label}** : le texte des aptitudes a changé ([fiche](https://wahapedia.ru${p.link}))`);
    };
    for (const unit of data.units) {
      const key = normName(unit.name);
      const p = pages.get(key);
      if (!p) { (missing[fname] ??= []).push(unit.name); if (st?.auto?.[unit.name]) next.auto[unit.name] = st.auto[unit.name]; continue; }
      const { applied, review, unknown, auto } = compareUnit(unit, p, st?.auto?.[unit.name]);
      if (applied.length) lines.push(`- **${unit.name}** : ${applied.join(' ; ')}`);
      for (const r of review) out.review.push(`**${fname} / ${unit.name}** : ${r}`);
      if (Object.keys(auto).length) next.auto[unit.name] = auto;
      note(key, unit.name, p, unknown);
    }
    for (const [k, p] of pages) {
      if (known.has(k) || sidelined.has(p.link) || /Scourge of Ghyran|Pyrofane|White Dwarf/i.test(p.title)) continue;
      if (!st || st.units.includes(k)) { console.log(`hors catalogue : ${slug} / ${p.title || p.name}`); continue; }
      if (!p.weapons.length) { out.review.push(`**${fname} / ${p.title || p.name}** : nouvelle fiche sans arme, non ajoutée`); continue; }
      const name = p.title || p.name;
      const made = newUnit(`${data.factions[0].id}-n${hash(k).slice(0, 6)}`, data.factions[0].id, name, p);
      data.units.push(made.unit);
      next.auto[name] = made.auto;
      lines.push(`- **${name}** : unité ajoutée (${made.unit.modelCount} fig., santé ${p.health}, sauvegarde ${p.save}+, ${made.unit.weapons.length} arme(s))`);
      out.newUnits.push(`**${fname}** : ${name} (https://wahapedia.ru${p.link}) — vérifier les armes réservées à certaines figurines`);
      note(k, name, p, made.unknown);
    }
    if (lines.length) {
      fs.writeFileSync(jpath, JSON.stringify(data) + '\n');
      out.changed.push(`### ${data.factions[0].name}\n${lines.join('\n')}`);
    }
    fs.writeFileSync(path.join(STATE, slug + '.json'), JSON.stringify({ ...next, units: [...pages.keys()].sort() }, null, 1) + '\n');
    console.log(`${slug} : ${pages.size} fiches lues, ${lines.length} unités modifiées`);
  } catch (e) { out.errors.push(`${slug} : ${e.message}`); console.error(slug, e.message); }
}

for (const [f, a] of Object.entries(missing)) out.review.push(`**${f}** : fiche introuvable sur le site pour ${a.length} unité(s) (retirée, renommée, Legends ?) : ${a.join(', ')}`);

for (const [a, u] of Object.entries(unread)) out.abilities.push(`${a} (${u.length} fiche${u.length > 1 ? 's' : ''}) : ${u.slice(0, 4).join(', ')}${u.length > 4 ? '…' : ''}`);

// Veille Warhammer Community (page Téléchargements AoS) : signale les nouveaux articles.
if (!arg('no-gw', false)) {
  try {
    const h = await get('https://www.warhammer-community.com/en-gb/downloads/warhammer-age-of-sigmar/');
    const arts = {};
    for (const m of (h ?? '').matchAll(/<a [^>]*href="((?:https:\/\/www\.warhammer-community\.com)?\/en-gb\/articles\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const t = text(m[2]); if (t) arts[m[1].replace(/^https:\/\/www\.warhammer-community\.com/, '')] = t;
    }
    const gp = path.join(STATE, 'gw.json');
    const old = readJson(gp, null);
    const KEY = /battle profiles?|faction pack|errata|faq|points|rules update|update|warscroll|battletome|armies of renown/i;
    if (old) for (const [u, t] of Object.entries(arts)) if (!old[u] && KEY.test(t + u)) out.gw.push(`[${t}](https://www.warhammer-community.com${u})`);
    if (Object.keys(arts).length) fs.writeFileSync(gp, JSON.stringify({ ...(old ?? {}), ...arts }, null, 1) + '\n');
  } catch (e) { out.errors.push('Warhammer Community : ' + e.message); }
}

const today = new Date().toISOString().slice(0, 10);
if (out.changed.length) buildIndex(DIR, today);

const sec = (t, a) => (a.length ? `## ${t}\n\n${a.join('\n')}\n\n` : '');
const report = `# Mise à jour des factions — ${today}\n\n` +
  sec('Profils modifiés (déjà appliqués dans cette PR)', out.changed) +
  sec('À vérifier à la main (non appliqué)', out.review.map((x) => '- ' + x)) +
  sec('Unités apparues sur Wahapedia (ajoutées)', out.newUnits.map((x) => '- ' + x)) +
  sec('Aptitudes non modélisées automatiquement', out.abilities.map((x) => '- ' + x)) +
  sec('Nouveautés Games Workshop à lire', out.gw.map((x) => '- ' + x)) +
  sec('Erreurs de lecture', out.errors.map((x) => '- ' + x));
const nothing = !(out.changed.length || out.review.length || out.newUnits.length || out.abilities.length || out.gw.length);
fs.writeFileSync(String(arg('report', 'rapport.md')), nothing && !out.errors.length ? `Aucun changement (${today}).\n` : report);
// Sortie pour le workflow
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `findings=${nothing ? 'false' : 'true'}\nchanged=${out.changed.length ? 'true' : 'false'}\n`);
console.log(report);
