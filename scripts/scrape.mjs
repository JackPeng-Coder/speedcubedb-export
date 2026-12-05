import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser } from './lib/browser.mjs';
import { createRenderer } from './lib/renderer.mjs';
import {
  discover, flattenPages, scrapePage, updateIndexStats,
} from './lib/site.mjs';
import {
  DATA, ensureDir, exists, mapLimit, readJson, writeJson,
} from './lib/util.mjs';

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(`--${name}`);
const getArg = (name, fallback = '') => {
  const hit = args.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const refresh = hasFlag('refresh');
const limit = Number(getArg('limit', '0')) || 0;
const puzzleFilter = getArg('puzzle', '').split(',').filter(Boolean);
const categoryFilter = getArg('category', '').split(',').filter(Boolean);
const pageFilter = getArg('page', '').split(',').filter(Boolean);
const indexFile = path.join(DATA, 'index.json');

function pageFile(puzzle, pageId) {
  return path.join(DATA, 'pages', puzzle.slug, `${pageId}.json`);
}

function pickPages(index) {
  let pages = flattenPages(index);
  if (puzzleFilter.length) pages = pages.filter((page) => puzzleFilter.includes(page.puzzle.slug));
  if (categoryFilter.length) pages = pages.filter((page) => categoryFilter.includes(page.category.id));
  if (pageFilter.length) pages = pages.filter((page) => pageFilter.includes(`${page.puzzle.slug}/${page.subset?.id || page.category.id}`));
  if (limit) pages = pages.slice(0, limit);
  return pages;
}

function fmtDuration(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

ensureDir(DATA);

console.log('Discovering SpeedCubeDB hierarchy...');
const existingIndex = readJson(indexFile);
const index = await discover({
  refresh,
  onProgress: ({ puzzle, category, cases }) => {
    process.stdout.write(`  ${puzzle}/${category} (${cases} cases)\n`);
  },
});
writeJson(indexFile, index);

const pages = pickPages(index);
console.log(`\n${pages.length} pages to scrape${limit ? ` (limited to ${limit})` : ''}.`);
const started = Date.now();
let done = 0;
let skipped = 0;
let failed = 0;

const browser = await launchBrowser();
const renderer = await createRenderer(browser);
try {
  await mapLimit(pages, 1, async (pageInfo) => {
    const id = pageInfo.subset?.id || pageInfo.category.id;
    const file = pageFile(pageInfo.puzzle, id);
    const label = `${pageInfo.puzzle.slug}/${pageInfo.category.id}${pageInfo.subset ? `/${pageInfo.subset.id}` : ''}`;
    if (!refresh && exists(file)) {
      const cached = readJson(file);
      if (cached?.schemaVersion === 1 && cached?.statistics?.cases === (pageInfo.subset || pageInfo.category).caseCount) {
        const target = pageInfo.subset || pageInfo.category;
        target.pageFile = `data/pages/${pageInfo.puzzle.slug}/${id}.json`;
        target.caseCount = cached.statistics.cases;
        target.algorithmCount = cached.statistics.algorithms;
        skipped++;
        return;
      }
    }
    const t0 = Date.now();
    try {
      if ((done + skipped + failed) > 0 && (done + skipped + failed) % 60 === 0) await renderer.recycle();
      const page = await scrapePage(renderer, pageInfo, { refresh });
      writeJson(file, page);
      const target = pageInfo.subset || pageInfo.category;
      target.pageFile = `data/pages/${pageInfo.puzzle.slug}/${id}.json`;
      target.algorithmCount = page.statistics.algorithms;
      target.caseCount = page.statistics.cases;
      done++;
      console.log(`[${done + skipped + failed}/${pages.length}] ${label} · ${page.statistics.cases} cases · ${page.statistics.algorithms} algs · ${Math.round((Date.now() - t0) / 1000)}s`);
    } catch (error) {
      failed++;
      console.error(`[FAIL] ${label}: ${error.stack || error.message}`);
    }
    if ((done + skipped + failed) % 10 === 0) {
      updateIndexStats(index);
      writeJson(indexFile, index);
    }
  });
} finally {
  await renderer.close().catch(() => {});
  await browser.close();
}

updateIndexStats(index);
writeJson(indexFile, index);

console.log(`\nDone in ${fmtDuration(Date.now() - started)}: ${done} scraped, ${skipped} cached, ${failed} failed, ${index.caseCount} cases, ${index.algorithmCount} algorithms.`);
if (failed) process.exitCode = 1;
