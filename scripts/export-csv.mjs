import fs from 'node:fs';
import path from 'node:path';
import { normalizeAlg, sortAlgorithms } from './lib/site.mjs';
import { DATA, ROOT, readJson } from './lib/util.mjs';

const index = readJson(path.join(DATA, 'index.json'));
if (!index) {
  console.error('data/index.json missing');
  process.exit(1);
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvLine(cells) {
  return cells.map(csvCell).join(',');
}

const caseRows = [[
  'puzzle', 'category', 'subset', 'subgroup', 'case', 'setup', 'orientations', 'orientation_count',
  'standard', 'alternative_count', 'top1_alg', 'top1_votes', 'top1_etm', 'image', 'source_url',
]];
const algRows = [[
  'puzzle', 'category', 'subset', 'subgroup', 'case', 'orientation', 'role', 'rank',
  'alg', 'votes', 'etm', 'stm', 'face_moves', 'source_url',
]];

let caseCount = 0;
let algCount = 0;

function consumePage(puzzle, category, subset, page) {
  for (const group of page.subgroups || []) {
    for (const item of group.cases || []) {
      const sorted = sortAlgorithms(item.algorithms || []);
      const orientationNames = (item.orientations || []).map((orientation) => orientation.name).filter(Boolean);
      const orientationMap = new Map();
      for (const orientation of item.orientations || []) {
        for (const alg of orientation.algorithms || []) {
          const key = normalizeAlg(alg.alg);
          if (!key) continue;
          const names = orientationMap.get(key) || [];
          if (orientation.name && !names.includes(orientation.name)) names.push(orientation.name);
          orientationMap.set(key, names);
        }
      }
      caseCount++;
      caseRows.push([
        puzzle.name,
        category.name,
        subset ? subset.name : '',
        group.name || '',
        item.name,
        item.setup || '',
        orientationNames.join('; '),
        orientationNames.length,
        item.standard || '',
        sorted.length,
        sorted[0]?.alg || item.standard || '',
        sorted[0]?.votes ?? '',
        sorted[0]?.etm ?? '',
        item.image?.path || '',
        page.url || '',
      ]);
      let rank = 0;
      if (item.standard) {
        algRows.push([
          puzzle.name, category.name, subset ? subset.name : '', group.name || '', item.name, '',
          'standard', 0, item.standard, '', '', '', '', page.url || '',
        ]);
        algCount++;
      }
      for (const alg of sorted) {
        rank++;
        algRows.push([
          puzzle.name, category.name, subset ? subset.name : '', group.name || '', item.name,
          (orientationMap.get(normalizeAlg(alg.alg)) || []).join('; '),
          'alternative', rank, alg.alg, alg.votes ?? '', alg.etm ?? '', alg.stm ?? '', alg.faceMoves || '', page.url || '',
        ]);
        algCount++;
      }
    }
  }
}

for (const puzzle of index.puzzles) {
  for (const category of puzzle.categories) {
    if (category.subsets?.length) {
      for (const subset of category.subsets) {
        if (!subset.pageFile) continue;
        const page = readJson(path.join(ROOT, subset.pageFile));
        if (page) consumePage(puzzle, category, subset, page);
      }
    } else if (category.pageFile) {
      const page = readJson(path.join(ROOT, category.pageFile));
      if (page) consumePage(puzzle, category, null, page);
    }
  }
}

fs.writeFileSync(path.join(DATA, 'cases.csv'), '\uFEFF' + caseRows.map(csvLine).join('\n'));
fs.writeFileSync(path.join(DATA, 'algorithms.csv'), '\uFEFF' + algRows.map(csvLine).join('\n'));
console.log(`Wrote data/cases.csv (${caseCount} rows) and data/algorithms.csv (${algCount} rows).`);
