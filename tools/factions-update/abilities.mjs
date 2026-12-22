// Armes : profils attendus d'après les tags Wahapedia et les aptitudes de la fiche elle-même.
// Seuls les bonus qu'une unité s'applique à elle-même sont modélisés (pas les auras ni les règles d'armée).
export const FIELDS = ['attacks', 'hit', 'wound', 'rend', 'dmg', 'critType', 'critRoll'];
export const CRITS = { auto: 'Crit (Auto-Blessure)', mortal: 'Crit (Mortelle)', '2hits': 'Crit (2 Touches)' };
export const critOf = (t) => (/Crit \(Auto/i.test(t) ? CRITS.auto : /Crit \(Mortal/i.test(t) ? CRITS.mortal : /Crit \(2 Hit/i.test(t) ? CRITS['2hits'] : 'Aucun');

const DICE = /^(\d*D\d+)(?:\+(\d+))?$/;
export function addValue(s, n) {
  s = String(s);
  if (/^\d+$/.test(s)) return String(+s + n);
  const m = DICE.exec(s);
  if (!m) return s;
  const k = +(m[2] ?? 0) + n;
  return k > 0 ? `${m[1]}+${k}` : m[1];
}
function double(s) {
  s = String(s);
  if (/^\d+$/.test(s)) return String(+s * 2);
  const m = /^(\d*)D(\d+)(?:\+(\d+))?$/.exec(s);
  return m ? `${2 * +(m[1] || 1)}D${m[2]}${m[3] ? '+' + 2 * +m[3] : ''}` : s;
}

export const same = (a, b) => FIELDS.every((k) => String(a[k]) === String(b[k]));
export const simple = (s) => s.toLowerCase().replace(/[’']/g, '').replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s\-("‘“]|\s[’'])([a-zà-ÿ])/g, (_, a, b) => a + b.toUpperCase());

/** Armes visées par « melee weapons », « Companion weapons », « Warpforged Blade »… (indices). */
function select(weapons, spec, alsoCompanion) {
  const all = weapons.map((w, i) => ({ w, i }));
  const s = simple(spec);
  const generic = /^(companion )?(melee |shooting |ranged |combat )?weapons?$/.exec(s);
  if (generic) {
    const onlyComp = !!generic[1], kind = generic[2]?.trim();
    return all.filter(({ w }) => (onlyComp ? w.companion : !w.companion || alsoCompanion)
      && (!kind || (kind === 'shooting' || kind === 'ranged' ? w.kind === 'R' : w.kind === 'M'))).map((x) => x.i);
  }
  return all.filter(({ w }) => { const n = simple(w.name); return n === s || n + 's' === s || n === s + 's'; }).map((x) => x.i);
}

const STAT = { attacks: 'attacks', damage: 'dmg', rend: 'rend' };
const SPEC = '(.+?)(?= for | while | if | until | that | when |,|\\.|:|$)';
const OWN = '(?:both )?(?:this unit[’\']s|its) ';

/** Une phrase -> liste de { spec, fields, apply(stats, n) } ; [] si non reconnue. */
function effects(s) {
  const out = [];
  const push = (spec, fields, apply) => out.push({ spec, fields, apply });
  let m;
  if ((m = /(?:the )?(Attacks|Damage) characteristic of (?:its |this unit[’']s )?(.+?) is (\d*D?\d+(?:\+\d+)?)(?=[ .,]|$)/i.exec(s)) && !/target|friendly|enemy/i.test(m[2])) {
    const k = STAT[m[1].toLowerCase()], val = m[3];
    push(m[2], [k], (v, n) => { v[k] = k === 'attacks' && n > 1 && /^\d+$/.test(val) ? String(+val * n) : val; });
  }
  if ((m = new RegExp(`set the (Attacks|Damage) characteristic of ${OWN}${SPEC.replace('| for ', '| to | for ')} to (\\d*D?\\d+(?:\\+\\d+)?)`, 'i').exec(s))) {
    const k = STAT[m[1].toLowerCase()], val = m[3];
    push(m[2], [k], (v) => { v[k] = val; });
  }
  if ((m = /this unit[’']s (.+?) (?:has|have) an? (Attacks|Damage) characteristic of (\d*D?\d+(?:\+\d+)?)/i.exec(s))) {
    const k = STAT[m[2].toLowerCase()], val = m[3];
    push(m[1], [k], (v) => { v[k] = val; });
  }
  for (const x of s.matchAll(new RegExp(`add (\\d+) to the (Attacks|Damage|Rend)(?: and (Attacks|Damage|Rend))? characteristics? of ${OWN}${SPEC}`, 'gi'))) {
    const n = +x[1];
    for (const stat of [x[2], x[3]].filter(Boolean)) {
      const k = STAT[stat.toLowerCase()];
      push(x[4], [k], (v, figs) => { v[k] = k === 'rend' ? v.rend + n : addValue(v[k], k === 'attacks' ? n * figs : n); });
    }
  }
  if ((m = new RegExp(`double the Damage characteristic of ${OWN}${SPEC}`, 'i').exec(s))) push(m[1], ['dmg'], (v) => { v.dmg = double(v.dmg); });
  if ((m = /add (\d+) to (hit|wound) rolls(?: and (hit|wound) rolls)? for (?:(?:attacks made (?:with|by) )?this unit[’']s (.+?)(?= that | for | while | if | until |,|\.|:|$)|(?:combat |shooting )?attacks made by this unit)/i.exec(s))) {
    let spec = m[4] ?? (/shooting attacks/i.test(m[0]) ? 'shooting weapons' : /combat attacks/i.test(m[0]) ? 'melee weapons' : 'weapons');
    spec = spec.replace(/^attacks$/i, 'weapons').replace(/^(shooting|combat) attacks$/i, (_, k) => (k.toLowerCase() === 'shooting' ? 'shooting weapons' : 'melee weapons'));
    for (const stat of [m[2], m[3]].filter(Boolean)) {
      const k = stat.toLowerCase(), n = +m[1];
      push(spec, [k], (v) => { if (v[k] > 2) v[k] = Math.max(2, v[k] - n); });
    }
  }
  if ((m = /this unit[’']s (?:(combat|shooting) )?attacks score critical hits on unmodified hit rolls of (\d)\+/i.exec(s))) {
    const n = +m[2];
    push(m[1] ? (m[1].toLowerCase() === 'shooting' ? 'shooting weapons' : 'melee weapons') : 'weapons', ['critRoll'], (v) => { v.critRoll = n; });
  }
  if ((m = /this unit[’']s (.+?) (?:has|have) (Crit \([^)]+\))/i.exec(s))) {
    const c = critOf(m[2]);
    push(m[1], ['critType'], (v) => { v.critType = c; });
  }
  if ((m = /this unit[’']s (.+?) (?:has|have) Anti-charge \(\+(\d) Rend\)/i.exec(s))) {
    const n = +m[2];
    push(m[1], ['rend'], (v) => { v.rend += n; });
  }
  return out;
}

/** La phrase semble donner un bonus offensif à l'unité (utile pour signaler ce qui n'est pas compris). */
const looksOffensive = (s) => /(this unit[’']s|\bits\b)[^.]*(Crit \(|critical hits|Anti-)|(Attacks|Damage|Rend) characteristics? of (this unit|its)|add \d+ to (hit|wound) rolls for (attacks made (with|by) )?this unit/i.test(s);

export const sentences = (t) => t.split(/(?<=\.)\s*(?=[A-Z])|(?<=:)(?=[A-Z])/).map((x) => x.trim()).filter(Boolean);

/**
 * page.weapons + page.abilities -> pour chaque arme : { standard, variants: [{label, stats, fields, kind}] }
 * et la liste des aptitudes offensives non reconnues.
 */
export function expectedProfiles(page, figs = () => 1) {
  const weapons = page.weapons.map((w) => ({ ...w, companion: /Companion/.test(w.tags) }));
  const mods = [], unknown = [];
  for (const ab of page.abilities ?? []) {
    const also = /also affects Companion/i.test(ab.effect);
    for (const s of sentences(ab.effect)) {
      const found = effects(s);
      let used = false;
      for (const e of found) {
        const idx = select(weapons, e.spec, also);
        if (!idx.length) continue;
        used = true;
        const dmg = /this unit has (\d+) or more damage points/i.exec(s), range = /this unit has (\d+)-(\d+) damage points/i.exec(s);
        const charged = /^If this unit charged(?: in the same| this) (?:turn|phase)\s*,/i.test(s);
        const label = dmg ? `Endommagé (${dmg[1]}+ dégâts)` : range ? `${range[1]}-${range[2]} dégâts`
          : /while this unit is damaged/i.test(s) ? `Endommagé (${titleCase(ab.name)})` : titleCase(ab.name);
        mods.push({ ...e, idx, label, charged, damaged: !!dmg });
      }
      if (!used && looksOffensive(s)) unknown.push(ab.name);
    }
  }
  const list = weapons.map((w, i) => {
    const n = figs(w);
    const std = { attacks: n > 1 && /^\d+$/.test(w.atk) ? String(+w.atk * n) : w.atk, hit: toNum(w.hit), wound: toNum(w.wnd), rend: toNum(w.rnd), dmg: w.dmg, critType: critOf(w.tags), critRoll: 6 };
    const variants = [];
    const add = (label, stats, fields, kind, target) => {
      if (same(stats, std)) return;
      while (variants.some((v) => v.label === label && !same(v.stats, stats))) label += ' bis';
      if (!variants.some((v) => v.label === label)) variants.push({ label, stats, fields, kind, target });
    };
    const mine = mods.filter((m) => m.idx.includes(i));
    const chargeTag = /Charge \(\+1 Damage\)/i.test(w.tags), chargeMods = mine.filter((m) => m.charged);
    const charged = { ...std };
    if (chargeTag) charged.dmg = addValue(charged.dmg, 1);
    for (const m of chargeMods) m.apply(charged, n);
    const chargeFields = [...new Set([...(chargeTag ? ['dmg'] : []), ...chargeMods.flatMap((m) => m.fields)])];
    if (chargeFields.length) add('A chargé', charged, chargeFields, 'charge');
    for (const a of w.tags.matchAll(/Anti-([^(,]+?) \(\+(\d) (Rend|Damage)\)/gi)) {
      const target = a[1].trim(), k = a[3].toLowerCase() === 'rend' ? 'rend' : 'dmg';
      const anti = (base) => ({ ...base, [k]: k === 'rend' ? base.rend + +a[2] : addValue(base.dmg, +a[2]) });
      if (target.toLowerCase() === 'charge') { add('Contre charge (Anti-charge +1 Rend)', anti(std), [k], 'anti', target); continue; }
      add(`Contre ${target}`, anti(std), [k], 'anti', target);
      if (chargeFields.length) add(`A chargé contre ${target}`, anti(charged), [...chargeFields, k], 'antiCharge', target);
    }
    // Aptitudes conditionnelles : une variante par nom (les effets d'une même aptitude se cumulent).
    for (const label of [...new Set(mine.filter((m) => !m.charged).map((m) => m.label))]) {
      const group = mine.filter((m) => !m.charged && m.label === label), stats = { ...std };
      for (const m of group) m.apply(stats, n);
      add(label, stats, [...new Set(group.flatMap((m) => m.fields))], group.some((m) => m.damaged) ? 'damaged' : 'ability');
    }
    return { page: w, standard: std, variants };
  });
  return { weapons: list, unknown: [...new Set(unknown)] };
}
export const toNum = (s) => { s = String(s).trim().replace(/\+$/, ''); return s === '-' || s === '' ? 0 : parseInt(s, 10); };
