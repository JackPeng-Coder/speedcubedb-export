import fs from 'node:fs';
import path from 'node:path';
import { normalizeAlg, updateIndexStats } from './lib/site.mjs';
import { DATA, ROOT, readJson, writeJson } from './lib/util.mjs';

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name.endsWith('.json')) out.push(full);
  }
  return out;
}

const files = walk(path.join(DATA, 'pages'));
let removed = 0;
let cases = 0;
let algorithms = 0;
const pageStats = new Map();

for (const file of files) {
  const page = JSON.parse(fs.readFileSync(file, 'utf8'));
  let pageAlgs = 0;
  for (const group of page.subgroups || []) {
    for (const item of group.cases || []) {
      cases++;
      const standardKey = normalizeAlg(item.standard || '');
      const byKey = new Map();
      for (const alg of item.algorithms || []) {
        const key = normalizeAlg(alg.alg);
        if (!key || key === standardKey) {
          removed++;
          continue;
        }
        const existing = byKey.get(key);
        if (existing) {
          removed++;
          if ((alg.votes || 0) > (existing.votes || 0)) {
            existing.votes = alg.votes || 0;
            existing.etm = alg.etm ?? existing.etm;
            existing.stm = alg.stm ?? existing.stm;
            existing.faceMoves = alg.faceMoves || existing.faceMoves;
          }
          continue;
        }
        byKey.set(key, { ...alg, alg: String(alg.alg).replace(/\s+/g, ' ').trim(), order: byKey.size });
      }
      item.algorithms = [...byKey.values()].map((alg, order) => ({ ...alg, order }));

      for (const orientation of item.orientations || []) {
        const seen = new Set(standardKey ? [standardKey] : []);
        const next = [];
        for (const alg of orientation.algorithms || []) {
          const key = normalizeAlg(alg.alg);
          if (!key || seen.has(key)) {
            removed++;
            continue;
          }
          seen.add(key);
          next.push({ ...alg, order: next.length });
        }
        orientation.algorithms = next;
      }

      pageAlgs += (item.standard ? 1 : 0) + item.algorithms.length;
    }
  }
  page.statistics = {
    ...(page.statistics || {}),
    cases: (page.subgroups || []).reduce((sum, group) => sum + group.cases.length, 0),
    subgroups: (page.subgroups || []).filter((group) => group.cases.length).length,
    algorithms: pageAlgs,
  };
  algorithms += pageAlgs;
  fs.writeFileSync(file, JSON.stringify(page, null, 1));
  pageStats.set(path.relative(ROOT, file).split(path.sep).join('/'), page.statistics);
}

const indexFile = path.join(DATA, 'index.json');
const index = readJson(indexFile);
if (index) {
  for (const puzzle of index.puzzles) {
    for (const category of puzzle.categories) {
      const targets = category.subsets?.length ? category.subsets : [category];
      for (const target of targets) {
        if (!target.pageFile) continue;
        const stats = pageStats.get(target.pageFile);
        if (!stats) continue;
        target.caseCount = stats.cases;
        target.algorithmCount = stats.algorithms;
      }
    }
  }
  updateIndexStats(index);
  index.normalizedAt = new Date().toISOString();
  writeJson(indexFile, index);
}

console.log(`Normalized ${files.length} pages, ${cases} cases, ${algorithms} algorithms; removed ${removed} duplicate/standard entries.`);
