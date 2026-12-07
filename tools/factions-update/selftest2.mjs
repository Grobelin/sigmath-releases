import fs from 'node:fs';
import { parseUnit, compareUnit, linkKey } from './lib.mjs';
const [probe, cat] = process.argv.slice(2);
const T = [['blades-of-khorne', 'mlk', 'Mighty Lord of Khorne'], ['blades-of-khorne', 'skarbrand', 'Skarbrand'], ['nighthaunt', 'nh-u', 'Spirit Torment'], ['cities-of-sigmar', 'battlemage', 'Battlemage'], ['cities-of-sigmar', 'sorc', 'Sorceress']];
for (const [f, file, name] of T) {
  const p = parseUnit(fs.readFileSync(`${probe}/${file}.html`, 'utf8'));
  const data = JSON.parse(fs.readFileSync(`${cat}/${f}.json`, 'utf8'));
  const u = data.units.find((x) => x.name === name);
  console.log(name, p && [p.health, p.save, p.ward, p.weapons.map((w) => w.name)], u && JSON.stringify(compareUnit(u, p)));
}
console.log(linkKey('/aos4/factions/skaven/Gutter-Runners-1'), '|', linkKey('/aos4/factions/skaven/Skabbik-s-Plaguepack'));
