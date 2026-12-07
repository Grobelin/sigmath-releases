import fs from 'node:fs';
import { parseUnit, compareUnit, unitLinks, buildIndex } from './lib.mjs';
const probe = process.argv[2], cat = process.argv[3];
for (const n of ['Hell-Pit-Abomination', 'Stormfiends', 'Warp-Grinder']) {
  const p = parseUnit(fs.readFileSync(`${probe}/u-${n}.html`, 'utf8'));
  console.log(n, JSON.stringify(p));
  const skv = JSON.parse(fs.readFileSync(`${cat}/skaven.json`, 'utf8'));
  const u = skv.units.find((x) => x.name.replace(/ /g, '-') === n);
  console.log(' ->', JSON.stringify(compareUnit(u, p)));
}
console.log(unitLinks(fs.readFileSync(`${probe}/skaven.html`, 'utf8'), 'skaven').length, 'liens');
