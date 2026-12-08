// Fonctions pures : lecture d'une page d'unité Wahapedia, comparaison avec le JSON du catalogue, index.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&rsquo;': '’' };
export const text = (h) => h.replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/gi, (e) => ENT[e] ?? e).replace(/\s+/g, ' ').trim();
const num = (s) => { s = String(s).trim().replace(/\+$/, ''); return s === '-' || s === '' ? 0 : parseInt(s, 10); };
export const normName = (s) => s.toLowerCase().replace(/[’`]/g, "'")
  .replace(/\s*\((tir|companion|manifestation|\d+ fig[^)]*)\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const wName = (s) => normName(s.replace(/\([^)]*\)/g, ' '));
const kindOf = (n) => (/\(tir/.test(n) ? 'R' : 'M');
/** Liens d'unités d'une page de faction. */
export function unitLinks(html, slug) {
  const re = new RegExp(`href="(/aos4/factions/${slug}/[A-Z][^"#?]*)"`, 'g');
  return [...new Set([...html.matchAll(re)].map((m) => m[1]))];
}

/** Extrait la fiche de bataille (hors Spearhead) d'une page d'unité. Renvoie null si ce n'est pas une unité. */
export function parseUnit(html) {
  const start = html.search(/class="AoS_profile(?:_Ward)?"/);
  if (start < 0) return null;
  const head = html.slice(start, start + 600);
  const wounds = /class="wsWounds">([^<]*)</.exec(head)?.[1];
  const save = /class="wsSave">([^<]*)</.exec(head)?.[1];
  const ward = /class="wsWard">([^<]*)</.exec(head)?.[1];
  const name = /wsHeaderIn">([^<]+)</.exec(html.slice(start))?.[1];
  if (!wounds || !name) return null;
  const tStart = html.indexOf('<table class="wTable"', start);
  const tEnd = html.indexOf('</table>', tStart);
  const weapons = [];
  let kind = 'M';
  const tbl = tStart < 0 ? '' : html.slice(tStart, tEnd);
  const re = /<tr class="dsColorBg\w* wsHeaderRow">([\s\S]*?)<\/tr>|<tr class="wsDataRow dsColorFr\w*">([\s\S]*?)<\/tr>/g;
  for (const m of tbl.matchAll(re)) {
    if (m[1] !== undefined) { kind = /RANGED/.test(m[1]) ? 'R' : 'M'; continue; }
    const cells = [...m[2].matchAll(/<td class="([^"]*)"[^>]*>([\s\S]*?)<\/td>/g)];
    const nameCell = cells.find((c) => /wsDataCell_long/.test(c[1]) && text(c[2]));
    const stats = cells.filter((c) => /wsCell/.test(c[1])).map((c) => text(c[2])).slice(-5);
    if (!nameCell || stats.length < 5) continue;
    const [first, ...rest] = nameCell[2].split(/<br\s*\/?>/);
    const [atk, hit, wnd, rnd, dmg] = stats;
    weapons.push({ kind, name: text(first), tags: text(rest.join(' ')), atk, hit, wnd, rnd, dmg });
  }
  return { name: text(name), health: parseInt(wounds, 10), save: num(save), ward: ward ? num(ward) : 0, weapons };
}

const CRIT = { auto: 'Crit (Auto-Blessure)', mortal: 'Crit (Mortelle)', '2hits': 'Crit (2 Touches)' };
const critOf = (tags) => (/Crit \(Auto/.test(tags) ? CRIT.auto : /Crit \(Mortal/.test(tags) ? CRIT.mortal : /Crit \(2 Hit/.test(tags) ? CRIT['2hits'] : 'Aucun');

/**
 * Compare une unité du catalogue (modifiée sur place si possible) avec la page.
 * Renvoie { applied: [...], review: [...] } (listes de phrases).
 */
export function compareUnit(unit, page) {
  const applied = [], review = [];
  const set = (obj, key, val, label) => {
    if (obj[key] !== val) { applied.push(`${label} : ${obj[key]} → ${val}`); obj[key] = val; }
  };
  set(unit, 'health', page.health, 'Santé');
  set(unit.defense, 'save', page.save, 'Sauvegarde');
  if ((unit.defense.ward || 0) !== page.ward) review.push(`Ward : ${unit.defense.ward || 'aucun'} → ${page.ward || 'aucun'} sur le profil de la page (Ward conditionnel possible, non appliqué)`);
  const byName = new Map(page.weapons.map((w) => [w.kind + wName(w.name), w]));
  const seen = new Set();
  for (const w of unit.weapons) {
    const key = kindOf(w.name) + wName(w.name);
    const p = byName.get(key);
    if (!p) { review.push(`Arme « ${w.name} » introuvable sur la page (retirée ou renommée ?)`); continue; }
    seen.add(key);
    const base = w.variants[0];
    const want = { attacks: p.atk, hit: num(p.hit), wound: num(p.wnd), rend: num(p.rnd), dmg: p.dmg };
    // « (2 fig.) » : le catalogue cumule les attaques des figurines concernées.
    const n = parseInt(/(\d+) fig/.exec(w.name)?.[1] ?? '1', 10);
    if (n > 1) want.attacks = /^\d+$/.test(p.atk) ? String(parseInt(p.atk, 10) * n) : base.attacks;
    if (Object.values(want).some((v) => v === '' || Number.isNaN(v))) { review.push(`« ${w.name} » : ligne illisible sur la page (valeur vide), non comparée`); seen.add(key); continue; }
    const diffs = Object.keys(want).filter((k) => String(base[k]) !== String(want[k]));
    const crit = critOf(p.tags);
    if (crit !== base.critType) review.push(`« ${w.name} » : critique ${base.critType} → ${crit} (à vérifier à la main)`);
    const hasCharge = w.variants.some((v) => v.label === 'A chargé');
    if (/Charge \(\+1 Damage\)/.test(p.tags) !== hasCharge) review.push(`« ${w.name} » : bonus de charge changé (à vérifier à la main)`);
    const anti = /Anti-/.test(p.tags);
    if (anti !== w.variants.some((v) => /^Contre /.test(v.label))) review.push(`« ${w.name} » : bonus Anti changé (à vérifier à la main)`);
    if (!diffs.length) continue;
    const desc = diffs.map((k) => `${k} ${base[k]} → ${want[k]}`).join(', ');
    if (w.variants.length === 1) {
      for (const k of diffs) base[k] = want[k];
      applied.push(`« ${w.name} » : ${desc}`);
    } else {
      review.push(`« ${w.name} » : ${desc} — l'arme a des variantes, à corriger à la main`);
    }
  }
  for (const [k, p] of byName) if (!seen.has(k)) review.push(`Nouvelle arme sur la page : « ${p.name} » (${p.kind === 'R' ? 'tir' : 'mêlée'} ${p.atk}/${p.hit}/${p.wnd}/${p.rnd}/${p.dmg})`);
  return { applied, review };
}

/** Reconstruit index.json comme build_index.py (version = empreinte du contenu). */
export function buildIndex(dir, today) {
  const idxPath = path.join(dir, 'index.json');
  const prev = fs.existsSync(idxPath) ? Object.fromEntries(JSON.parse(fs.readFileSync(idxPath, 'utf8')).factions.map((f) => [f.id, f])) : {};
  const entries = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'index.json').sort()) {
    const id = f.replace(/\.json$/, '');
    const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const body = JSON.stringify(data);
    const version = crypto.createHash('sha256').update(body, 'utf8').digest('hex').slice(0, 12);
    fs.writeFileSync(path.join(dir, f), body + '\n');
    const supplement = data.factions.some((x) => x.supplement || x.generic || x.name.toLowerCase().includes('manifestation'));
    const old = prev[id];
    const e = { id, name: data.factions[0].name, file: f, version, date: old && old.version === version ? old.date : today, units: data.units.length };
    if (supplement) e.supplement = true;
    entries.push(e);
  }
  const index = { format: 1, updated: entries.map((e) => e.date).sort().pop(), factions: entries };
  fs.writeFileSync(idxPath, JSON.stringify(index, null, 1) + '\n');
  return index;
}

/** Nom d'unité déduit de la fin du lien (le titre des pages de variantes montées est parfois celui de l'unité de base). */
export const linkKey = (link) => normName(decodeURIComponent(link.split('/').pop()).replace(/-\d+$/, '').replace(/-/g, ' '));
