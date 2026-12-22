// Tests hors ligne (phrases abrégées, sans page réelle).
import assert from 'node:assert';
import { expectedProfiles } from './abilities.mjs';
import { parseUnit, compareUnit, parseAbilities, sidelinedLinks } from './lib.mjs';
const w = (name, tags = '', atk = '5', kind = 'M') => ({ kind, name, tags, atk, hit: '3+', wnd: '4+', rnd: '1', dmg: '2' });
const labels = (abilities, weapons) => expectedProfiles({ weapons, abilities: abilities.map((effect, i) => ({ name: 'TEST ' + i, effect })) })
  .weapons.map((x) => x.variants.map((v) => `${v.label}|${v.stats.attacks}/${v.stats.hit}/${v.stats.wound}/${v.stats.rend}/${v.stats.dmg}/${v.stats.critRoll}`));

assert.deepStrictEqual(labels(['While this unit is damaged, add 3 to the Attacks characteristic of its Warpforged Blade.'], [w('Warpforged Blade')]), [['Endommagé (Test 0)|8/3/4/1/2/6']]);
assert.deepStrictEqual(labels(['While this unit has 10 or more damage points, the Attacks characteristic of its Apex Maw is 2.'], [w('Apex Maw')]), [['Endommagé (10+ dégâts)|2/3/4/1/2/6']]);
// Les armes Companion ne profitent pas d'un bonus générique.
assert.deepStrictEqual(labels(['If this unit charged this turn, for the rest of the turn, add 1 to the Attacks characteristic of its melee weapons.'],
  [w('Lance', 'Charge (+1 Damage)'), w('Claws', 'Companion')]), [['A chargé|6/3/4/1/3/6'], []]);
assert.deepStrictEqual(labels(['Add 1 to hit rolls for this unit’s combat attacks that target that MONSTER. This ability also affects Companion weapons.'],
  [w('Claws', 'Companion')]), [['Test 0|5/2/4/1/2/6']]);
assert.deepStrictEqual(labels(['This unit’s combat attacks score critical hits on unmodified hit rolls of 5+.'], [w('Blade'), w('Bow', '', '2', 'R')]), [['Test 0|5/3/4/1/2/5'], []]);
assert.deepStrictEqual(labels(['Add 1 to the Attacks characteristic of the target’s melee weapons.', 'Friendly units have WARD (6+).'], [w('Blade')]), [[]]);
assert.deepStrictEqual(labels([], [w('Spear', 'Anti-INFANTRY (+1 Rend), Charge (+1 Damage)')]),
  [['A chargé|5/3/4/1/3/6', 'Contre INFANTRY|5/3/4/2/2/6', 'A chargé contre INFANTRY|5/3/4/2/3/6']]);

// Profil standard modifié : l'écart des variantes est conservé ; le Ward suit la page.
const unit = { id: 'u', health: 5, defense: { save: 4, ward: 0 }, weapons: [{ id: 'u-w0', name: 'Blade', variants: [
  { label: 'Standard', attacks: '4', hit: 3, wound: 4, rend: 1, dmg: '2', critType: 'Aucun', critRoll: 6 },
  { label: 'Endommagé (10+ dégâts)', attacks: '2', hit: 3, wound: 4, rend: 1, dmg: '2', critType: 'Aucun', critRoll: 6 }] }] };
const page = { health: 6, save: 4, ward: 5, weapons: [w('Blade', 'Crit (Mortal)')], abilities: [] };
compareUnit(unit, page);
assert.strictEqual(unit.defense.ward, 5);
assert.deepStrictEqual(unit.weapons[0].variants.map((v) => [v.attacks, v.critType]), [['5', 'Crit (Mortelle)'], ['3', 'Crit (Mortelle)']]);
assert.strictEqual(compareUnit(unit, page).applied.length, 0, 'un second passage ne change rien');

assert.deepStrictEqual(parseAbilities('<div  style="a" class="abBody x"><b>RAT<span>:</span></b> <span>texte</span><div><br></div><b>Effect:</b> While damaged, add 3.</div><div class="abHeader">'),
  [{ name: 'RAT', effect: 'While damaged, add 3.' }]);
assert.deepStrictEqual([...sidelinedLinks('<img src="/img/Legends_logo2.png"><a href="/aos4/factions/x/Old">Old</a> <img src="/img/BoK_logo2.png"><a href="/aos4/factions/x/New">New</a>')], ['/aos4/factions/x/Old']);
// Classe de profil suffixée et tableau imbriqué dans une arme.
const row = (n) => `<tr class="wsDataRow dsColorFrX"><td class="wsDataCell_long">${n}</td><td class="wsCell">4</td><td class="wsCell">3+</td><td class="wsCell">3+</td><td class="wsCell">1</td><td class="wsCell">2</td></tr>`;
const pu = parseUnit(`<div class="AoS_profile_Ward_RDP"><div class="wsWounds">20</div><div class="wsSave">3+</div><div class="wsWard">6+</div></div><div class="wsHeaderIn">Boss</div><table class="wTable">${row('Beam<table><tr><td></td></tr></table>')}${row('Hooves')}</table><div class="abHeader">`);
assert.deepStrictEqual([pu.health, pu.ward, pu.weapons.map((x) => x.name)], [20, 6, ['Beam', 'Hooves']]);
console.log('OK');
