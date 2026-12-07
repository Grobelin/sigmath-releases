#!/usr/bin/env node
// Vérifie les 26 factions du catalogue contre Wahapedia, applique les changements sûrs,
// signale le reste, surveille les nouveautés AoS de Warhammer Community.
// Usage : node update.mjs [--factions a,b] [--report rapport.md] [--delay 800] [--no-gw]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unitLinks, parseUnit, compareUnit, buildIndex, normName, linkKey, text } from './lib.mjs';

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
const out = { changed: [], review: [], newUnits: [], errors: [], gw: [] };
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((f) => !SKIP.has(f) && (!ONLY || ONLY.includes(f))).sort();

for (const slug of files) {
  const jpath = path.join(DIR, slug + '.json');
  const data = readJson(jpath);
  const base = `https://wahapedia.ru/aos4/factions/${slug}/`;
  try {
    const page = await get(base);
    if (!page) { out.errors.push(`${slug} : page de faction introuvable (slug changé ?)`); continue; }
    const links = unitLinks(page, slug);
    const pages = new Map(); // nom normalisé -> fiche
    for (const l of links) {
      const h = await get('https://wahapedia.ru' + l);
      const u = h && parseUnit(h);
      if (u && !pages.has(linkKey(l))) pages.set(linkKey(l), { ...u, link: l });
    }
    const st = readJson(path.join(STATE, slug + '.json'), null);
    const known = new Set(data.units.map((u) => normName(u.name)));
    const lines = [];
    for (const unit of data.units) {
      const p = pages.get(normName(unit.name));
      if (!p) { (missing[data.factions[0].name] ??= []).push(unit.name); continue; }
      const { applied, review } = compareUnit(unit, p);
      if (applied.length) lines.push(`- **${unit.name}** : ${applied.join(' ; ')}`);
      for (const r of review) out.review.push(`**${data.factions[0].name} / ${unit.name}** : ${r}`);
    }
    if (st) for (const [k, p] of pages) if (!known.has(k) && !st.units.includes(k)) out.newUnits.push(`**${data.factions[0].name}** : ${p.name} (https://wahapedia.ru${p.link})`);
    if (lines.length) {
      fs.writeFileSync(jpath, JSON.stringify(data) + '\n');
      out.changed.push(`### ${data.factions[0].name}\n${lines.join('\n')}`);
    }
    fs.writeFileSync(path.join(STATE, slug + '.json'), JSON.stringify({ units: [...pages.keys()].sort() }, null, 1) + '\n');
    console.log(`${slug} : ${pages.size} fiches lues, ${lines.length} unités modifiées`);
  } catch (e) { out.errors.push(`${slug} : ${e.message}`); console.error(slug, e.message); }
}

for (const [f, a] of Object.entries(missing)) out.review.push(`**${f}** : fiche introuvable sur le site pour ${a.length} unité(s) (retirée, renommée, Legends ?) : ${a.join(', ')}`);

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
  sec('Unités apparues sur Wahapedia', out.newUnits.map((x) => '- ' + x)) +
  sec('Nouveautés Games Workshop à lire', out.gw.map((x) => '- ' + x)) +
  sec('Erreurs de lecture', out.errors.map((x) => '- ' + x));
const nothing = !(out.changed.length || out.review.length || out.newUnits.length || out.gw.length);
fs.writeFileSync(String(arg('report', 'rapport.md')), nothing && !out.errors.length ? `Aucun changement (${today}).\n` : report);
// Sortie pour le workflow
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `findings=${nothing ? 'false' : 'true'}\nchanged=${out.changed.length ? 'true' : 'false'}\n`);
console.log(report);
