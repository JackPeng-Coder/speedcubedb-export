import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { PDFDocument, PDFHexString, PDFName, rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launchBrowser } from './lib/browser.mjs';
import {
  flattenCaseCount, pagesForCategory, pdfHeaderFooter, renderDocument, statsForPages,
} from './lib/render.mjs';
import {
  PDFS, ROOT, ensureDir, readJson, slugify, writeJson,
} from './lib/util.mjs';

const args = process.argv.slice(2);
const has = (name) => args.includes(`--${name}`);
const opt = (name, fallback = '') => {
  const hit = args.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const INDEX = path.join(ROOT, 'data', 'index.json');
const index = readJson(INDEX);
if (!index) {
  console.error('未找到 data/index.json，请先运行 npm run scrape');
  process.exit(1);
}

const allPuzzles = index.puzzles
  .map((puzzle) => ({
    ...puzzle,
    categories: puzzle.categories.filter((category) => flattenCaseCount(category) > 0),
  }))
  .filter((puzzle) => puzzle.categories.length);

function parseSelection(text, max) {
  const value = String(text || '').trim();
  if (!value || /^(all|全部|\*)$/i.test(value)) return Array.from({ length: max }, (_, i) => i + 1);
  const out = new Set();
  for (const part of value.split(/[,，\s]+/).filter(Boolean)) {
    const range = part.match(/^(\d+)\s*[-~]\s*(\d+)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      for (let i = Math.min(start, end); i <= Math.max(start, end); i++) out.add(i);
    } else if (/^\d+$/.test(part)) {
      out.add(Number(part));
    }
  }
  return [...out].filter((n) => n >= 1 && n <= max).sort((a, b) => a - b);
}

function printCatalog() {
  let n = 0;
  for (const puzzle of allPuzzles) {
    console.log(`\n${puzzle.slug} · ${puzzle.name} — ${puzzle.caseCount} cases`);
    for (const category of puzzle.categories) {
      n++;
      console.log(`  ${String(n).padStart(2, '0')}. ${category.name} (${category.id}) — ${flattenCaseCount(category)} cases${category.subsets.length ? ` · ${category.subsets.length} subsets` : ''}`);
    }
  }
}

function filterCategories(puzzles, categoryText) {
  const wanted = String(categoryText || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!wanted.length || wanted.some((s) => /^(all|全部|\*)$/i.test(s))) {
    return puzzles.flatMap((puzzle) => puzzle.categories.map((category) => ({ puzzle, category })));
  }
  const out = [];
  for (const item of puzzles) {
    for (const category of item.categories) {
      const full = `${item.slug}/${category.id}`;
      if (wanted.includes(full) || wanted.includes(category.id) || wanted.includes(category.name)) {
        out.push({ puzzle: item, category });
      }
    }
  }
  return out;
}

function filterSubsets(selection, subsetText) {
  const wanted = String(subsetText || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!wanted.length || wanted.some((s) => /^(all|全部|\*)$/i.test(s))) return selection;
  return selection.map(({ puzzle, category }) => {
    if (!category.subsets.length) return { puzzle, category };
    const subsets = category.subsets.filter((subset) => {
      const full = `${puzzle.slug}/${subset.id}`;
      return wanted.includes(full) || wanted.includes(subset.id) || wanted.includes(subset.name);
    });
    return { puzzle, category: { ...category, subsets } };
  }).filter(({ category }) => !category.subsets?.length || category.subsets.some((subset) => subset.pageFile));
}

async function interactiveSelection() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (question, fallback) => {
    const answer = (await rl.question(`${question}${fallback ? ` [${fallback}]` : ''}: `)).trim();
    return answer || fallback;
  };
  try {
    console.log('\nSpeedCubeDB PDF 生成器');
    console.log('======================\n');
    allPuzzles.forEach((puzzle, i) => {
      console.log(`${String(i + 1).padStart(2, '0')}. ${puzzle.name} — ${puzzle.caseCount} cases · ${puzzle.categories.length} 个套系`);
    });
    const puzzleText = await ask('\n选择魔方（逗号/范围，回车=全部）', '全部');
    const puzzlePicks = parseSelection(puzzleText, allPuzzles.length);
    const selectedPuzzles = allPuzzles.filter((_, i) => puzzlePicks.includes(i + 1));

    let categoryPicks = [];
    const categoryRows = [];
    for (const puzzle of selectedPuzzles) {
      for (const category of puzzle.categories) {
        categoryRows.push({ puzzle, category });
        categoryPicks.push(`${puzzle.slug}/${category.id}`);
      }
    }
    console.log('\n可选套系：');
    categoryRows.forEach(({ puzzle, category }, i) => {
      console.log(`${String(i + 1).padStart(3, '0')}. ${puzzle.name} / ${category.name} — ${flattenCaseCount(category)} cases`);
    });
    const categoryText = await ask('\n选择套系（逗号/范围，回车=全部）', '全部');
    const picked = parseSelection(categoryText, categoryRows.length);
    let selection = categoryRows.filter((_, i) => picked.includes(i + 1));

    const hasSubsets = selection.some(({ category }) => category.subsets.length);
    let subsetText = '';
    if (hasSubsets) {
      const wantSubsets = await ask('\n是否进一步筛选子集？(y/N)', 'N');
      if (/^y/i.test(wantSubsets)) {
        const rows = [];
        for (const { puzzle, category } of selection) {
          for (const subset of category.subsets) {
            rows.push({ puzzle, category, subset });
          }
        }
        console.log('\n可选子集：');
        rows.forEach(({ puzzle, category, subset }, i) => {
          console.log(`${String(i + 1).padStart(3, '0')}. ${puzzle.name} / ${category.name} / ${subset.name} — ${subset.caseCount} cases`);
        });
        const text = await ask('\n选择子集（逗号/范围，回车=全部）', '全部');
        const subsetPicks = parseSelection(text, rows.length);
        subsetText = rows.filter((_, i) => subsetPicks.includes(i + 1)).map(({ puzzle, category, subset }) => `${puzzle.slug}/${subset.id}`).join(',');
      }
    }

    const formulaText = await ask('\n每个 case（有方向时每个方向）显示几条公式？(1-8)', '4');
    const formulaCount = Math.max(1, Math.min(8, Number(formulaText) || 4));
    console.log('\n输出方式：1 = 分册  2 = 合并  3 = 两者');
    const modeText = await ask('选择', '3');
    const mode = modeText === '1' ? 'split' : modeText === '2' ? 'combined' : 'both';
    return { selection, formulaCount, mode, subsetText };
  } finally {
    rl.close();
  }
}

let selection;
let formulaCount = Number(opt('formulas', opt('alts', '4')));
let mode = opt('mode', 'both');
const outDir = path.resolve(ROOT, opt('out', 'pdf'));
const preview = has('preview');
const dryRun = has('dry-run');
const mergeManifest = has('merge');
const previousManifest = mergeManifest ? readJson(path.join(outDir, 'manifest.json')) : null;

if (has('list')) {
  printCatalog();
  process.exit(0);
}

const puzzleFlag = opt('puzzles', '');
const categoryFlag = opt('categories', '');
const subsetFlag = opt('subsets', '');
const useInteractive = !has('yes') && process.stdin.isTTY && !categoryFlag && !puzzleFlag;

if (useInteractive) {
  const result = await interactiveSelection();
  selection = result.selection;
  formulaCount = result.formulaCount;
  mode = result.mode;
  if (result.subsetText) selection = filterSubsets(selection, result.subsetText);
} else {
  let puzzles = allPuzzles;
  if (puzzleFlag && !/^(all|全部|\*)$/i.test(puzzleFlag.trim())) {
    const wanted = puzzleFlag.split(',').map((s) => s.trim()).filter(Boolean);
    puzzles = allPuzzles.filter((puzzle) => wanted.includes(puzzle.slug) || wanted.includes(puzzle.name));
  }
  selection = filterCategories(puzzles, categoryFlag);
  if (subsetFlag) selection = filterSubsets(selection, subsetFlag);
}

if (!['split', 'combined', 'both'].includes(mode)) mode = 'both';
formulaCount = Math.max(1, Math.min(8, Number.isFinite(formulaCount) ? formulaCount : 4));

const volumes = [];
for (const { puzzle, category } of selection) {
  const pages = pagesForCategory(category);
  if (!pages.length) continue;
  const stats = statsForPages(pages);
  volumes.push({
    key: `${puzzle.slug}-${category.id}`,
    puzzle,
    category,
    pages,
    title: category.name,
    caseCount: stats.cases,
    formulaCount: stats.formulas,
    sections: pages.length,
  });
}

if (!volumes.length) {
  console.error('没有可导出的套系（请检查选择或先运行 npm run scrape）。');
  process.exit(1);
}

const totalCases = volumes.reduce((sum, volume) => sum + volume.caseCount, 0);
const combinedVolumes = volumes.filter((volume) => !(volume.puzzle.slug === '3x3' && volume.category.id === '1LLL'));
const combinedCases = combinedVolumes.reduce((sum, volume) => sum + volume.caseCount, 0);
console.log(`\n已选择 ${volumes.length} 个套系，${totalCases.toLocaleString('en-US')} 个 case，每例公式数 ${formulaCount}，输出方式 ${mode}。`);
if (combinedVolumes.length !== volumes.length) {
  console.log(`合并版将排除 1LLL（${(totalCases - combinedCases).toLocaleString('en-US')} 个 case），合并版共 ${combinedCases.toLocaleString('en-US')} 个 case。`);
}
if (dryRun) {
  for (const volume of volumes) console.log(`  ${volume.puzzle.slug}/${volume.category.id} — ${volume.caseCount} cases · ${volume.sections} sections`);
  process.exit(0);
}

ensureDir(outDir);

async function outlinePageMap(file) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), disableWorker: true }).promise;
  const refToPage = new Map();
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    const page = await doc.getPage(pageNumber);
    if (page.ref?.num) refToPage.set(page.ref.num, pageNumber);
  }
  const outline = await doc.getOutline();
  const map = new Map();
  async function walk(items) {
    for (const item of items || []) {
      let page = null;
      try {
        let destination = item.dest;
        if (typeof destination === 'string') destination = await doc.getDestination(destination);
        const ref = Array.isArray(destination) ? destination[0] : null;
        if (ref?.num) page = refToPage.get(ref.num) ?? null;
      } catch {
        page = null;
      }
      if (item.title && page && !map.has(item.title)) map.set(item.title, page);
      if (item.items?.length) await walk(item.items);
    }
  }
  await walk(outline);
  return map;
}

async function generate(html, file, title) {
  const browser = await launchBrowser();
  let page;
  try {
    const context = await browser.newContext();
    page = await context.newPage();
    page.setDefaultTimeout(900000);
    await page.setContent(html, { waitUntil: 'load', timeout: 900000 });
    await page.waitForTimeout(300);
    const { headerTemplate, footerTemplate } = pdfHeaderFooter();
    await page.pdf({
      path: file,
      format: 'A4',
      printBackground: true,
      tagged: true,
      outline: true,
      displayHeaderFooter: true,
      headerTemplate,
      footerTemplate,
      margin: { top: '17mm', right: '13mm', bottom: '15mm', left: '13mm' },
      timeout: 900000,
    });
  } finally {
    await page?.close().catch(() => {});
    await browser.close().catch(() => {});
  }
  let bytes = fs.statSync(file).size;
  const doc = await PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: true });
  const outlineChanged = fixOutlineTitles(doc);
  const coverChanged = whiteoutCoverMargins(doc);
  if (outlineChanged || coverChanged) {
    fs.writeFileSync(file, await doc.save());
    bytes = fs.statSync(file).size;
  }
  return { bytes, pages: doc.getPageCount() };
}

function whiteoutCoverMargins(doc) {
  const page = doc.getPage(0);
  if (!page) return false;
  const { width, height } = page.getSize();
  page.drawRectangle({ x: 0, y: height - 44, width, height: 44, color: rgb(1, 1, 1) });
  page.drawRectangle({ x: 0, y: 0, width, height: 38, color: rgb(1, 1, 1) });
  return true;
}

function normalizeTitle(title) {
  const text = String(title || '').trim();
  for (let size = 1; size <= Math.floor(text.length / 2); size++) {
    if (text.length % size === 0 && text === text.slice(0, size).repeat(text.length / size)) {
      return text.slice(0, size);
    }
  }
  return text;
}

function fixOutlineTitles(doc) {
  const outlinesRef = doc.catalog.get(PDFName.of('Outlines'));
  if (!outlinesRef) return false;
  const outlines = doc.context.lookup(outlinesRef);
  const first = outlines?.get(PDFName.of('First'));
  if (!first) return false;
  const seen = new Set();
  let changed = false;
  const walk = (start) => {
    let current = start;
    while (current) {
      const key = String(current);
      if (seen.has(key)) break;
      seen.add(key);
      const dict = doc.context.lookup(current);
      if (!dict) break;
      const title = dict.get(PDFName.of('Title'));
      if (title) {
        let text = '';
        try {
          text = title.decodeText();
        } catch {
          text = String(title);
        }
        const fixed = normalizeTitle(text);
        if (fixed !== text) {
          dict.set(PDFName.of('Title'), PDFHexString.fromText(fixed));
          changed = true;
        }
      }
      const child = dict.get(PDFName.of('First'));
      if (child) walk(child);
      current = dict.get(PDFName.of('Next'));
    }
  };
  walk(first);
  return changed;
}

async function previewHtml(html, file) {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1240, height: 1754 }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load', timeout: 900000 });
    await page.screenshot({ path: file, fullPage: false });
  } finally {
    await browser.close().catch(() => {});
  }
}

const manifest = {
  generatedAt: new Date().toISOString(),
  source: index.source,
  formulasPerCase: formulaCount,
  mode,
  volumes: [],
  combined: null,
};

try {
  if (mode === 'split' || mode === 'both') {
    let n = 0;
    for (const volume of volumes) {
      n++;
      const file = path.join(outDir, volume.puzzle.slug, `${volume.category.id}.pdf`);
      ensureDir(path.dirname(file));
      const base = {
        volumes: [volume],
        title: volume.title,
        subtitle: `${volume.puzzle.name} · ${volume.pages.length} 个章节 · ${volume.caseCount} 个 case`,
        mode: 'split',
        formulaCount,
        generatedAt: index.generatedAt,
        note: `本册收录 ${volume.caseCount} 个 case。每个 case 按社区票数从高到低列出 ${formulaCount} 条备选公式，不显示标准公式（F2L / Advanced F2L 每个方向各列最多 ${formulaCount} 条）；完整备选公式保存在 data/ JSON 中。`,
      };
      let html = renderDocument(base);
      if (volume.pages.length > 1) {
        const measure = path.join(outDir, '.toc-measure.pdf');
        await generate(html, measure, `${volume.puzzle.name} · ${volume.title}`);
        const pageMap = await outlinePageMap(measure);
        fs.unlinkSync(measure);
        html = renderDocument({ ...base, pageMap });
      }
      if (preview && n === 1) await previewHtml(html, path.join(ROOT, 'tmp', 'preview.png'));
      console.log(`[${n}/${volumes.length}] ${volume.puzzle.name} / ${volume.category.name} ...`);
      const result = await generate(html, file, `${volume.puzzle.name} · ${volume.title}`);
      manifest.volumes.push({
        puzzle: volume.puzzle.slug,
        puzzleName: volume.puzzle.name,
        category: volume.category.id,
        categoryName: volume.category.name,
        title: volume.title,
        file: path.relative(ROOT, file).split(path.sep).join('/'),
        cases: volume.caseCount,
        formulas: volume.formulaCount,
        sections: volume.sections,
        pages: result.pages,
        bytes: result.bytes,
      });
      console.log(`      ${result.pages} pages · ${(result.bytes / 1024 / 1024).toFixed(1)} MB`);
    }
  }

  if ((mode === 'combined' || mode === 'both') && combinedVolumes.length) {
    const file = path.join(outDir, 'SpeedCubeDB-Complete.pdf');
    const base = {
      volumes: combinedVolumes,
      title: 'SpeedCubeDB 公式全集',
      subtitle: `${new Set(combinedVolumes.map((volume) => volume.puzzle.slug)).size} 个魔方项目 · ${combinedCases.toLocaleString('en-US')} 个 case · 不含 1LLL`,
      mode: 'combined',
      formulaCount,
      generatedAt: index.generatedAt,
      note: `合并版收录 ${combinedCases.toLocaleString('en-US')} 个 case，按要求排除 1LLL（1LLL 单独成册）。每个 case 按社区票数从高到低列出备选公式，不显示标准公式（F2L / Advanced F2L 每个方向各列最多 ${formulaCount} 条）；完整备选公式保存在 data/ JSON 中。`,
    };
    let html = renderDocument(base);
    const measure = path.join(outDir, '.toc-measure.pdf');
    await generate(html, measure, 'SpeedCubeDB · Complete');
    const pageMap = await outlinePageMap(measure);
    fs.unlinkSync(measure);
    html = renderDocument({ ...base, pageMap });
    console.log(`\n生成合并版 SpeedCubeDB-Complete.pdf（不含 1LLL）...`);
    const result = await generate(html, file, 'SpeedCubeDB · Complete');
    manifest.combined = {
      file: path.relative(ROOT, file).split(path.sep).join('/'),
      cases: combinedCases,
      pages: result.pages,
      bytes: result.bytes,
      excludes: ['1LLL'],
    };
    console.log(`      ${result.pages} pages · ${(result.bytes / 1024 / 1024).toFixed(1)} MB`);
  } else if (mode === 'combined' || mode === 'both') {
    console.log('\n合并版已排除 1LLL，当前没有可合并的套系。');
  }
} finally {
  if (mergeManifest && previousManifest) {
    const byFile = new Map((previousManifest.volumes || []).map((volume) => [volume.file, volume]));
    for (const volume of manifest.volumes) byFile.set(volume.file, volume);
    manifest.volumes = [...byFile.values()];
    if (!manifest.combined && previousManifest.combined) manifest.combined = previousManifest.combined;
  }
  writeJson(path.join(outDir, 'manifest.json'), manifest);
  writePdfReadme(outDir, manifest);
}

function formatBytes(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function writePdfReadme(dir, data) {
  const lines = [];
  lines.push('# PDF 导出');
  lines.push('');
  lines.push(`生成日期：${data.generatedAt.slice(0, 10)}`);
  lines.push('');
  lines.push(`每个 case 按社区票数从高到低列出 ${data.formulasPerCase} 条备选公式（不显示标准公式）；F2L / Advanced F2L 按四个方向（Front Right / Front Left / Back Left / Back Right）各列最多 ${data.formulasPerCase} 条。完整备选公式见 [data/](../data/) 目录。`);
  lines.push('');
  lines.push('Skewb 的 Sarah’s Advanced 配图为实验性生成（从原站 3D 查看器的 case 起始状态渲染），其余示意图为原站图片。');
  lines.push('');
  if (data.volumes.length) {
    lines.push('## 分册');
    lines.push('');
    lines.push('| 魔方 | 套系 | Case | 页数 | 大小 | 文件 |');
    lines.push('| --- | --- | ---: | ---: | ---: | --- |');
    for (const volume of data.volumes) {
      lines.push(`| ${volume.puzzleName} | ${volume.categoryName} | ${volume.cases} | ${volume.pages} | ${formatBytes(volume.bytes)} | [PDF](${encodeURI(volume.file.replace(/^pdf\//, ''))}) |`);
    }
  }
  if (data.combined) {
    lines.push('');
    lines.push('## 合并版');
    lines.push('');
    lines.push(`- [SpeedCubeDB 公式全集](${encodeURI(data.combined.file.replace(/^pdf\//, ''))}) — ${data.combined.cases} 个 case，${data.combined.pages} 页，${formatBytes(data.combined.bytes)}（不含 1LLL；1LLL 见上方 3x3 分册）`);
  }
  lines.push('');
  lines.push('> 数据来源：speedcubedb.com（作者 Gil Zussman）。本项目为非官方离线备份，仅供学习与个人查阅；原站内容版权归原作者所有。');
  lines.push('');
  fs.writeFileSync(path.join(dir, 'README.md'), lines.join('\n'));
}
