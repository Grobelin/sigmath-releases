// Fonctions pures : lecture d'une page d'unité Wahapedia, comparaison avec le JSON du catalogue, index.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FIELDS, addValue, expectedProfiles, same, simple, toNum } from './abilities.mjs';

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&rsquo;': '’' };
export const text = (h) => h.replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/gi, (e) => ENT[e] ?? e).replace(/\s+/g, ' ').trim();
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
  const start = html.search(/class="AoS_profile\w*"/);
  if (start < 0) return null;
  const head = html.slice(start, start + 600);
  const wounds = /class="wsWounds">([^<]*)</.exec(head)?.[1];
  const save = /class="wsSave">([^<]*)</.exec(head)?.[1];
  const ward = /class="wsWard">([^<]*)</.exec(head)?.[1];
  const name = /wsHeaderIn">([^<]+)</.exec(html.slice(start))?.[1];
  if (!wounds || !name) return null;
  const tStart = html.indexOf('<table class="wTable"', start);
  // Certaines cellules contiennent un tableau imbriqué : on va jusqu'aux aptitudes, pas au premier </table>.
  const after = html.slice(Math.max(tStart, 0)).search(/class="abHeader|class="wsKeyword|KEYWORDS|class="datasheet/);
  const tEnd = after < 0 ? html.length : Math.max(tStart, 0) + after;
  const weapons = [];
  let kind = 'M';
  // Les tableaux imbriqués dans les cellules sont retirés avant de découper les lignes.
  let tbl = tStart < 0 ? '' : html.slice(tStart + 1, tEnd);
  for (let prev; prev !== tbl;) { prev = tbl; tbl = tbl.replace(/<table(?:(?!<table)[\s\S])*?<\/table>/g, ''); }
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
  const title = text(/<title>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? '').split(' — ')[0];
  const size = parseInt(/Unit Size:\s*(\d+)/.exec(text(html.slice(start)))?.[1] ?? '1', 10);
  return { name: text(name), title, size, health: parseInt(wounds, 10), save: toNum(save), ward: ward ? toNum(ward) : 0, weapons, abilities: parseAbilities(html.slice(start)) };
}

const figsOf = (name) => parseInt(/(\d+) fig/.exec(name)?.[1] ?? '1', 10);
const show = (v) => `${v.attacks}/${v.hit}+/${v.wound}+/${v.rend}/${v.dmg}${v.critType === 'Aucun' ? '' : ' ' + v.critType}${v.critRoll !== 6 ? ` sur ${v.critRoll}+` : ''}`;
const FR = { attacks: 'Atk', hit: 'Touche', wound: 'Blessure', rend: 'Rend', dmg: 'Dégâts', critType: 'Critique', critRoll: 'Crit sur' };
const TARGETS = { INFANTRY: 'INFANTERIE', MONSTER: 'MONSTRE', HERO: 'HÉROS', CAVALRY: 'CAVALERIE', WIZARD: 'SORCIER', PRIEST: 'PRÊTRE' };

/** Nom d'arme dans le catalogue pour une ligne de la page. */
const catalogName = (w) => w.name + (w.kind === 'R' ? ' (tir)' : '') + (/Companion/.test(w.tags) ? ' (Companion)' : '');
const pageKey = (w) => w.kind + wName(w.name);

/** Reporte sur une variante le changement du profil standard (l'écart de la variante est conservé). */
function rebase(v, old, now) {
  for (const k of FIELDS) {
    if (String(old[k]) === String(now[k])) continue;
    if (String(v[k]) === String(old[k])) v[k] = now[k];
    else if (['hit', 'wound', 'rend'].includes(k)) v[k] = v[k] - old[k] + now[k];
    else if ((k === 'attacks' || k === 'dmg') && /^\d+$/.test(v[k]) && /^\d+$/.test(old[k])) v[k] = addValue(now[k], v[k] - old[k]);
    else if (k === 'dmg' && v[k] === addValue(old[k], 1)) v[k] = addValue(now[k], 1);
  }
}

function newWeapon(id, exp) {
  return { name: catalogName(exp.page), perModel: true, variants: [{ label: 'Standard', ...exp.standard }, ...exp.variants.map((v) => ({ label: v.label, ...v.stats }))], id };
}

/**
 * Aligne une unité du catalogue (modifiée sur place) sur la page Wahapedia.
 * auto : { nomArme: [libellés créés par l'outil] } mémorisé d'un run à l'autre.
 * Renvoie { applied, review, unknown, auto }.
 */
export function compareUnit(unit, page, auto = {}) {
  const applied = [], review = [], nextAuto = {};
  const set = (obj, key, val, label) => {
    if (obj[key] !== val) { applied.push(`${label} : ${obj[key]} → ${val}`); obj[key] = val; }
  };
  set(unit, 'health', page.health, 'Santé');
  set(unit.defense, 'save', page.save, 'Sauvegarde');
  const ward = unit.defense.ward || 0;
  if (ward !== page.ward) {
    // Un Ward absent du profil peut venir d'une aptitude : dans ce cas on ne le retire pas.
    if (!page.ward && page.abilities?.some((a) => /WARD \(\d\+\)/.test(a.effect))) review.push(`Ward ${ward} conservé : absent du profil, mais une aptitude parle de Ward`);
    else { applied.push(`Ward : ${ward || 'aucun'} → ${page.ward || 'aucun'}`); unit.defense.ward = page.ward; }
  }

  const byName = new Map(page.weapons.map((w, i) => [pageKey(w), i]));
  const keyOf = (w) => kindOf(w.name) + wName(w.name);
  const match = new Map();
  const renamed = new Set();
  for (const w of unit.weapons) if (byName.has(keyOf(w))) match.set(w, byName.get(keyOf(w)));
  const used = new Set(match.values());
  const lost = unit.weapons.filter((w) => !match.has(w));
  const fresh = page.weapons.map((_, i) => i).filter((i) => !used.has(i) && byName.get(pageKey(page.weapons[i])) === i);
  for (const [w, i] of renames(lost, fresh, page.weapons)) {
    const name = catalogName(page.weapons[i]) + (/ \(\d+ fig[^)]*\)/.exec(w.name)?.[0] ?? '');
    applied.push(`Arme renommée : « ${w.name} » → « ${name} »`);
    w.name = name; renamed.add(kindOf(name)); match.set(w, i); used.add(i);
    lost.splice(lost.indexOf(w), 1); fresh.splice(fresh.indexOf(i), 1);
  }
  // Disparue alors que la page propose d'autres armes du même type : remplacée. Sinon on garde et on signale.
  for (const w of lost) {
    if (renamed.has(kindOf(w.name)) && kindOf(w.name) === 'M' || fresh.some((i) => page.weapons[i].kind === kindOf(w.name))) {
      unit.weapons.splice(unit.weapons.indexOf(w), 1);
      applied.push(`Arme retirée (remplacée) : « ${w.name} »`);
    } else review.push(`Arme « ${w.name} » introuvable sur la page (retirée ou renommée ?)`);
  }

  // Plusieurs entrées du catalogue peuvent partager une ligne de la page (nombre de figurines différent).
  const counts = new Map();
  for (const [w, i] of match) counts.set(i, figsOf(w.name));
  const figs = (pw) => counts.get(page.weapons.findIndex((x) => x.name === pw.name && x.kind === pw.kind)) ?? 1;
  let unknown = [];
  for (const [w, i] of match) {
    const n = figsOf(w.name);
    const exp = expectedProfiles(page, (pw) => (pw.name === page.weapons[i].name ? n : figs(pw)));
    unknown = exp.unknown;
    const e = exp.weapons[i];
    const base = w.variants[0], old = { ...base };
    const want = { ...e.standard };
    if (n > 1 && !/^\d+$/.test(page.weapons[i].atk)) want.attacks = base.attacks;
    if (Object.values(want).some((v) => v === '' || Number.isNaN(v))) { review.push(`« ${w.name} » : ligne illisible sur la page (valeur vide), non comparée`); continue; }
    want.critRoll = base.critRoll; // un seuil de critique saisi à la main est conservé
    const diffs = FIELDS.filter((k) => String(base[k]) !== String(want[k]));
    if (diffs.length) {
      applied.push(`« ${w.name} » : ${diffs.map((k) => `${FR[k]} ${base[k]} → ${want[k]}`).join(', ')}`);
      for (const k of diffs) base[k] = want[k];
      for (const v of w.variants.slice(1)) rebase(v, old, base);
    }
    const mine = auto[w.name] ?? [];
    const kept = [];
    for (const x of e.variants) {
      const names = [x.target, TARGETS[x.target?.toUpperCase()]].filter(Boolean).map((s) => s.toLowerCase());
      const byLabel = w.variants.slice(1).find((v) => v.label === x.label)
        ?? (x.kind === 'damaged' && e.variants.filter((v) => v.kind === 'damaged').length === 1
          ? w.variants.slice(1).find((v) => /^(Endommagé|Battle Damaged)/.test(v.label)) : undefined);
      if (byLabel) {
        const d = x.fields.filter((k) => String(byLabel[k]) !== String(x.stats[k]));
        // Une variante qui cumule d'autres bonus (saisie à la main) n'est jamais diminuée.
        const stronger = d.some((k) => (['hit', 'wound', 'critRoll'].includes(k) ? byLabel[k] < x.stats[k] : k === 'rend' ? byLabel[k] > x.stats[k] : false));
        if (d.length && (!stronger || mine.includes(byLabel.label))) {
          applied.push(`« ${w.name} » [${byLabel.label}] : ${d.map((k) => `${FR[k]} ${byLabel[k]} → ${x.stats[k]}`).join(', ')}`);
          for (const k of d) byLabel[k] = x.stats[k];
        }
        if (mine.includes(byLabel.label)) kept.push(byLabel.label);
        continue;
      }
      if (w.variants.some((v) => same(v, x.stats))) continue;
      if (x.kind !== 'ability' && x.kind !== 'damaged' && names.some((s) => w.variants.some((v) => v.label.toLowerCase().includes(s) && (x.kind !== 'antiCharge' || /chargé/i.test(v.label))))) continue;
      w.variants.push({ label: x.label, ...x.stats });
      applied.push(`« ${w.name} » : variante ajoutée « ${x.label} » (${show(x.stats)})`);
      kept.push(x.label);
    }
    // Retrait : variantes créées par l'outil, ou purement issues d'un tag Charge / Anti disparu.
    const expected = new Set(e.variants.map((v) => v.label));
    w.variants = w.variants.filter((v, idx) => {
      if (!idx || expected.has(v.label)) return true;
      const pureCharge = v.label === 'A chargé' && same(v, { ...base, dmg: addValue(base.dmg, 1) });
      const pureAnti = /^Contre [A-Z][A-Z \-]+$/.test(v.label) && same(v, { ...base, rend: base.rend + 1 });
      if (!mine.includes(v.label) && !pureCharge && !pureAnti) return true;
      applied.push(`« ${w.name} » : variante retirée « ${v.label} »`);
      return false;
    });
    if (kept.length) nextAuto[w.name] = kept;
  }

  if (fresh.length) {
    const exp = expectedProfiles(page);
    unknown = exp.unknown;
    for (const i of fresh) {
      let j = unit.weapons.length;
      while (unit.weapons.some((w) => w.id === `${unit.id}-w${j}`)) j++;
      const w = newWeapon(`${unit.id}-w${j}`, exp.weapons[i]);
      unit.weapons.push(w);
      nextAuto[w.name] = w.variants.slice(1).map((v) => v.label);
      applied.push(`Arme ajoutée : « ${w.name} » (${show(exp.weapons[i].standard)}) — vérifier si elle est réservée à certaines figurines`);
    }
  }
  return { applied, review, unknown, auto: nextAuto };
}

/** Fiche de catalogue d'une unité apparue sur le site. */
export function newUnit(id, factionId, name, page) {
  const exp = expectedProfiles(page);
  const weapons = exp.weapons.map((e, i) => newWeapon(`${id}-w${i}`, e));
  const auto = Object.fromEntries(weapons.map((w) => [w.name, w.variants.slice(1).map((v) => v.label)]));
  return { unit: { id, factionId, name, modelCount: page.size || 1, health: page.health, defense: { save: page.save, modSave: 0, ward: page.ward }, weapons }, auto, unknown: exp.unknown };
}

/** Liens marqués Legends ou White Dwarf sur la page de faction (jamais ajoutés au catalogue). */
export function sidelinedLinks(html) {
  return new Set([...html.matchAll(/(?:Legends|WhiteDwarf)_logo2\.png"[^>]*>\s*<a href="([^"#?]+)/g)].map((m) => m[1]));
}

/** Associe les armes disparues aux nouvelles : d'abord par mots communs, puis par profil identique. */
function renames(lost, fresh, pageWeapons) {
  const words = (n) => new Set(simple(n).split(' ').map((x) => x.replace(/s$/, '')).filter((x) => x.length > 2 && !['and', 'companion', 'tir', 'the'].includes(x)));
  const pairs = [];
  for (const w of lost) for (const i of fresh) {
    const p = pageWeapons[i];
    if (kindOf(w.name) !== p.kind || /Companion/i.test(w.name) !== /Companion/.test(p.tags)) continue;
    const a = words(w.name), b = words(p.name), common = [...a].filter((x) => b.has(x)).length;
    const v = w.variants[0];
    const identical = v.attacks === p.atk && v.hit === toNum(p.hit) && v.wound === toNum(p.wnd) && v.rend === toNum(p.rnd) && v.dmg === p.dmg;
    const alone = lost.filter((x) => kindOf(x.name) === p.kind).length === 1 && fresh.filter((j) => pageWeapons[j].kind === p.kind).length === 1;
    const score = common / (a.size + b.size - common || 1) + (identical ? 0.5 : 0) + (alone ? 0.1 : 0);
    if (score >= 0.1) pairs.push({ w, i, score });
  }
  const done = new Map(), taken = new Set();
  for (const { w, i } of pairs.sort((x, y) => y.score - x.score)) if (!done.has(w) && !taken.has(i)) { done.set(w, i); taken.add(i); }
  return done;
}

/** Aptitudes de la fiche : { name, effect } (texte de ce qui suit « Effect: »). */
export function parseAbilities(html) {
  const out = [];
  for (const chunk of html.split(/<div\s[^>]*?class="abBody/).slice(1)) {
    const body = chunk.split(/class="abHeader|class="wsKeyword|KEYWORDS/)[0].slice(0, 4000);
    const t = text(body.slice(body.indexOf('>') + 1).replace(/<(br|\/div|\/li|li|\/p|\/td)\b[^>]*>/gi, ' $&'));
    const i = t.indexOf('Effect:');
    if (i < 0) continue;
    const name = text(/<b>([\s\S]*?)<\/b>/.exec(body)?.[1] ?? '').replace(/\s*:\s*$/, '');
    out.push({ name: name || 'Aptitude', effect: t.slice(i + 7).replace(/<[^<]*$/, '').trim() });
  }
  return out;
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
