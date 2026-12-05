import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { normalizeAlg } from './lib/site.mjs';
import { ROOT, readJson } from './lib/util.mjs';

const errors = [];
const warnings = [];
const index = readJson(path.join(ROOT, 'data', 'index.json'));
if (!index) {
  console.error('data/index.json missing');
  process.exit(1);
}

let pageCount = 0;
let caseCount = 0;
let algorithmCount = 0;
let imageCount = 0;
let missingImages = 0;

function pageFileFor(target) {
  return target.pageFile ? path.join(ROOT, target.pageFile) : null;
}

for (const puzzle of index.puzzles) {
  let puzzleCases = 0;
  for (const category of puzzle.categories) {
    const targets = category.subsets?.length ? category.subsets : [category];
    for (const target of targets) {
      const file = pageFileFor(target);
      if (!file) continue;
      if (!fs.existsSync(file)) {
        errors.push(`missing page file: ${target.pageFile}`);
        continue;
      }
      pageCount++;
      const page = JSON.parse(fs.readFileSync(file, 'utf8'));
      const cases = (page.subgroups || []).flatMap((group) => group.cases);
      if (cases.length !== target.caseCount) {
        errors.push(`${target.pageFile}: index says ${target.caseCount} cases, file has ${cases.length}`);
      }
      for (const item of cases) {
        caseCount++;
        puzzleCases++;
        if (!item.standard && !(item.algorithms || []).length) {
          warnings.push(`${target.pageFile} / ${item.name}: site provides no formula`);
        }
        if (item.image) {
          imageCount++;
          if (!fs.existsSync(path.join(ROOT, item.image.path))) {
            missingImages++;
            errors.push(`${target.pageFile} / ${item.name}: missing image ${item.image.path}`);
          }
        } else if (puzzle.slug !== 'Skewb') {
          warnings.push(`${target.pageFile} / ${item.name}: no diagram`);
        }
        const keys = new Set();
        const standardKey = normalizeAlg(item.standard || '');
        if (standardKey) {
          keys.add(standardKey);
          algorithmCount++;
        }
        for (const alg of item.algorithms || []) {
          algorithmCount++;
          const key = normalizeAlg(alg.alg);
          if (keys.has(key)) errors.push(`${target.pageFile} / ${item.name}: duplicate alg ${alg.alg}`);
          keys.add(key);
        }
      }
    }
  }
  console.log(`${puzzle.name.padEnd(10)} ${String(puzzleCases).padStart(5)} cases`);
}

for (const [label, value, expected] of [
  ['cases', caseCount, index.caseCount],
  ['algorithms', algorithmCount, index.algorithmCount],
]) {
  if (expected && value !== expected) errors.push(`total ${label}: index=${expected}, files=${value}`);
}

const manifestFile = path.join(ROOT, 'pdf', 'manifest.json');
if (fs.existsSync(manifestFile)) {
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  for (const volume of [...(manifest.volumes || []), ...(manifest.combined ? [manifest.combined] : [])]) {
    const file = path.join(ROOT, volume.file);
    if (!fs.existsSync(file)) {
      errors.push(`missing PDF ${volume.file}`);
      continue;
    }
    const bytes = fs.statSync(file).size;
    if (bytes !== volume.bytes) warnings.push(`${volume.file}: size changed`);
    const doc = await PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: true });
    if (doc.getPageCount() !== volume.pages) {
      errors.push(`${volume.file}: manifest ${volume.pages} pages, PDF ${doc.getPageCount()}`);
    }
  }
}

console.log(`\nPages: ${pageCount}`);
console.log(`Cases: ${caseCount}`);
console.log(`Algorithms: ${algorithmCount}`);
console.log(`Images: ${imageCount} (${missingImages} missing)`);
console.log(`Warnings: ${warnings.length}`);
for (const warning of warnings.slice(0, 10)) console.log(`  ! ${warning}`);
if (warnings.length > 10) console.log(`  ... ${warnings.length - 10} more`);

if (errors.length) {
  console.error(`\nErrors: ${errors.length}`);
  for (const error of errors.slice(0, 30)) console.error(`  ✗ ${error}`);
  process.exit(1);
}
console.log('\nVerification passed.');
