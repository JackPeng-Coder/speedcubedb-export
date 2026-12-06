import fs from 'node:fs';
import path from 'node:path';
import { sortAlgorithms } from './site.mjs';
import { ROOT, readJson } from './util.mjs';

const imageCache = new Map();

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function loadPage(pageFile) {
  if (!pageFile) return null;
  return readJson(path.join(ROOT, pageFile));
}

export function pagesForCategory(category) {
  if (!category) return [];
  if (category.subsets?.length) {
    return category.subsets
      .filter((subset) => subset.pageFile)
      .map((subset) => loadPage(subset.pageFile))
      .filter(Boolean);
  }
  const page = loadPage(category.pageFile);
  return page ? [page] : [];
}

export function flattenCaseCount(category) {
  if (category.subsets?.length) return category.subsets.reduce((sum, subset) => sum + (subset.caseCount || 0), 0);
  return category.caseCount || 0;
}

export function statsForPages(pages) {
  let cases = 0;
  let formulas = 0;
  let standards = 0;
  let alternatives = 0;
  for (const page of pages) {
    for (const group of page.subgroups) {
      for (const item of group.cases) {
        cases++;
        formulas += (item.standard ? 1 : 0) + item.algorithms.length;
        if (item.standard) standards++;
        alternatives += item.algorithms.length;
      }
    }
  }
  return { cases, formulas, standards, alternatives };
}

function withViewBox(svg) {
  const root = svg.match(/<svg\b[^>]*>/i);
  if (!root || /\bviewBox\s*=/i.test(root[0])) return svg;
  const width = root[0].match(/\bwidth\s*=\s*["']([\d.]+)/i)?.[1] || '75';
  const height = root[0].match(/\bheight\s*=\s*["']([\d.]+)/i)?.[1] || width;
  const tag = root[0].replace(/>$/, ` viewBox="0 0 ${width} ${height}">`);
  return svg.replace(root[0], tag);
}

function imageHtml(image) {
  if (!image?.path) {
    return '<div class="diagram placeholder"><span>无官方示意图</span></div>';
  }
  if (!imageCache.has(image.path)) {
    const file = path.join(ROOT, image.path);
    if (!fs.existsSync(file)) return '<div class="diagram placeholder"><span>图片缺失</span></div>';
    if (image.type === 'svg') {
      imageCache.set(image.path, { kind: 'svg', data: withViewBox(fs.readFileSync(file, 'utf8')) });
    } else {
      const ext = path.extname(file).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
      imageCache.set(image.path, { kind: 'png', data: `data:${mime};base64,${fs.readFileSync(file).toString('base64')}` });
    }
  }
  const cached = imageCache.get(image.path);
  if (cached.kind === 'svg') return `<div class="diagram">${cached.data}</div>`;
  return `<div class="diagram"><img src="${cached.data}" alt=""></div>`;
}

function metaText(alg) {
  const parts = [];
  if (alg.votes) parts.push(`${alg.votes} 票`);
  if (alg.etm) parts.push(`${alg.etm} 步`);
  else if (alg.stm) parts.push(`${alg.stm} 步`);
  return parts.join(' · ');
}

function formulaRow(alg) {
  const meta = alg?.empty ? '' : metaText(alg || {});
  return `<div class="formula-row"><code>${esc(alg?.alg || '—')}</code>${meta ? `<span class="meta">${esc(meta)}</span>` : ''}</div>`;
}

function setupHtml(item) {
  if (!item.setup) return '';
  return `<div class="setup"><span class="setup-label">Setup</span><code>${esc(item.setup)}</code></div>`;
}

function renderCase(item, formulaCount = 4) {
  const orientationGroups = (item.orientations || [])
    .map((orientation) => ({
      name: orientation.name || '',
      algorithms: sortAlgorithms(orientation.algorithms || []),
    }))
    .filter((orientation) => orientation.name || orientation.algorithms.length);

  const title = `<div class="case-title"><span class="case-name">${esc(item.name)}</span></div>`;
  const setup = setupHtml(item);

  if (orientationGroups.length > 1) {
    const lines = [];
    lines.push('<article class="case orientation-case">');
    lines.push('<div class="case-header">');
    lines.push(imageHtml(item.image));
    lines.push('<div class="case-body">');
    lines.push(title, setup);
    lines.push('</div></div>');
    lines.push('<div class="orientation-grid">');
    for (const orientation of orientationGroups.slice(0, 4)) {
      const algorithms = orientation.algorithms.slice(0, formulaCount);
      lines.push('<div class="orientation-block">');
      lines.push(`<div class="ori-title">${esc(orientation.name || '方向')}</div>`);
      lines.push('<div class="formulas">');
      if (algorithms.length) {
        for (const alg of algorithms) lines.push(formulaRow(alg));
      } else {
        lines.push(formulaRow({ alg: '—', empty: true }));
      }
      lines.push('</div></div>');
    }
    lines.push('</div></article>');
    return lines.join('');
  }

  const rows = [];
  if (item.standard) rows.push({ alg: item.standard });
  for (const alg of sortAlgorithms(item.algorithms)) {
    if (rows.length >= formulaCount) break;
    rows.push(alg);
  }

  const lines = [];
  lines.push('<article class="case">');
  lines.push(imageHtml(item.image));
  lines.push('<div class="case-body">');
  lines.push(title, setup);
  if (!rows.length) {
    lines.push('<div class="empty">站点未提供公式</div>');
  } else {
    lines.push('<div class="formulas">');
    for (const row of rows) lines.push(formulaRow(row));
    lines.push('</div>');
  }
  lines.push('</div></article>');
  return lines.join('');
}

function headingTag(level) {
  return `h${Math.min(6, Math.max(1, level))}`;
}

export function pageTitle(page) {
  let name = page.name || '';
  const id = page.subset?.id || '';
  let match = id.match(/^MegaminxOLL(\d+)$/);
  if (match && !name.includes(match[1])) name += ` · OLL ${match[1]}`;
  match = id.match(/^MegaminxPLL([A-Z])$/);
  if (match && !new RegExp(`(^|\\W)${match[1]}(\\W|$)`).test(name)) name += ` · PLL ${match[1]}`;
  return name;
}

export function renderSection(page, { level = 2, formulaCount = 4, index = 1, id = '', hideTitle = false } = {}) {
  const groups = page.subgroups || [];
  const caseCount = groups.reduce((sum, group) => sum + group.cases.length, 0);
  const shownGroups = groups
    .map((group, groupIndex) => ({ group, groupIndex }))
    .filter(({ group }) => group.cases.length);
  const orientationMode = shownGroups.some(({ group }) =>
    group.cases.some((item) => (item.orientations?.length || 0) > 1));
  const puzzleClass = page.puzzle?.slug ? ` puzzle-${page.puzzle.slug}` : '';
  const out = [];
  out.push(`<div class="section${orientationMode ? ' orientation-section' : ''}${puzzleClass}" id="${esc(id)}">`);
  if (!hideTitle) {
    out.push(`<${headingTag(level)} class="section-title"><span class="section-no" data-no="${String(index).padStart(2, '0')}"></span>${esc(pageTitle(page))}<span class="section-count" data-count="${caseCount}"></span></${headingTag(level)}>`);
  }
  if (page.description && !/^Huge thanks/i.test(page.description)) {
    out.push(`<p class="section-desc">${esc(page.description.slice(0, 420))}</p>`);
  }
  out.push(`<div class="section-meta">来源：<a href="${esc(page.url)}">${esc(page.url.replace(/^https?:\/\//, ''))}</a></div>`);

  const showGroupHeadings = shownGroups.length > 1 || Boolean(shownGroups[0]?.group.name);
  shownGroups.forEach(({ group, groupIndex }) => {
    if (showGroupHeadings) {
      out.push(`<${headingTag(level + 1)} class="group-title" id="${esc(id)}-g${groupIndex + 1}">${esc(group.name || '其他')}<span data-count="${group.cases.length}"></span></${headingTag(level + 1)}>`);
    }
    if (orientationMode) {
      out.push('<div class="cases">');
      for (const item of group.cases) out.push(renderCase(item, formulaCount));
      out.push('</div>');
    } else {
      out.push('<div class="case-rows">');
      for (let index = 0; index < group.cases.length; index += 2) {
        const pair = group.cases.slice(index, index + 2);
        out.push('<div class="case-row">');
        for (const item of pair) out.push(renderCase(item, formulaCount));
        if (pair.length === 1) out.push('<div class="case-placeholder"></div>');
        out.push('</div>');
      }
      out.push('</div>');
    }
  });
  out.push('</div>');
  return out.join('\n');
}

function coverCubeSvg() {
  const colors = {
    U: '#F4F7FA',
    D: '#FFD400',
    F: '#22C55E',
    B: '#2563EB',
    R: '#EF4444',
    L: '#F97316',
  };
  const faces = {
    U: [27, 0],
    L: [0, 27],
    F: [27, 27],
    R: [54, 27],
    B: [81, 27],
    D: [27, 54],
  };
  let stickers = '';
  for (const [face, [x, y]] of Object.entries(faces)) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        stickers += `<rect x="${x + col * 9 + 0.55}" y="${y + row * 9 + 0.55}" width="7.9" height="7.9" rx="0.8" fill="${colors[face]}"/>`;
      }
    }
  }
  return `<svg class="cube-net" viewBox="-4 -4 116 89" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${stickers}</svg>`;
}

function coverTitleClass(value) {
  if (value.length > 18) return 'cover-title xs';
  if (value.length > 12) return 'cover-title sm';
  return 'cover-title';
}

function coverStat(value, label) {
  return `<div class="cover-stat"><div class="cs-value">${esc(value)}</div><div class="cs-label">${esc(label)}</div></div>`;
}

function renderCover({ title, subtitle, stats, generatedAt, note }) {
  const date = generatedAt ? new Date(generatedAt).toISOString().slice(0, 10) : '';
  const isCombined = title.includes('SpeedCubeDB');
  const mainTitle = isCombined ? 'SpeedCubeDB' : title;
  return `
<section class="cover">
  <div class="cover-band">
    <div class="cover-grid">
      <div class="cover-copy">
        <div class="cover-kicker">SPEEDCUBEDB · OFFLINE ARCHIVE</div>
        <div class="${coverTitleClass(mainTitle)}">${esc(mainTitle)}</div>
        ${isCombined ? '<div class="cover-title-cn">公式全集</div>' : ''}
        <div class="cover-subtitle">${esc(subtitle)}</div>
        <div class="cover-tags">
          <span class="cover-tag">STANDARD + ALTERNATIVES</span>
          <span class="cover-tag">SETUP</span>
          <span class="cover-tag">DIAGRAMS</span>
        </div>
      </div>
      <div class="cover-art">${coverCubeSvg()}</div>
    </div>
    <div class="cover-algo">R U R' U' · R U2 R' U' R U' R' · F R U R' U' F' · y R U R' U' R' F R F'</div>
  </div>
  <div class="cover-body">
    <div class="cover-stats">
      ${coverStat(stats.cases.toLocaleString('en-US'), 'CASES')}
      ${coverStat(stats.formulas.toLocaleString('en-US'), 'FORMULAS')}
      ${coverStat(String(stats.sections), 'SECTIONS')}
      ${coverStat(date, 'DATE')}
    </div>
    <div class="cover-note">${note}</div>
  </div>
  <div class="cover-foot">
    <div>数据来源：<strong>speedcubedb.com</strong>（作者 Gil Zussman）</div>
    <div>本文件为非官方离线备份，仅供学习与个人查阅。原站内容版权归原作者所有。</div>
  </div>
</section>`;
}

function renderToc({ entries, title = '目录' }) {
  const out = ['<section class="toc">', `<div class="toc-title">${esc(title)}</div>`, '<div class="toc-note">点击条目可跳转；PDF 阅读器的书签栏按层级展开。</div>', '<ol class="toc-list">'];
  for (const entry of entries) {
    if (entry.kind === 'group') {
      out.push(`<li class="toc-group${entry.slug ? ` puzzle-${entry.slug}` : ''}">${esc(entry.name)}<span>${entry.count} case${entry.count === 1 ? '' : 's'}</span></li>`);
    } else {
      out.push(`<li class="toc-item toc-level-${entry.level || 1}"><a href="#${esc(entry.id)}">${esc(entry.name)}</a><span>${entry.count} case${entry.count === 1 ? '' : 's'}</span></li>`);
    }
  }
  out.push('</ol>', '</section>');
  return out.join('\n');
}

function sectionEntriesForVolume(volume, level = 2) {
  return volume.pages.map((page, index) => ({
    id: `sec-${volume.key}-${index + 1}`,
    name: pageTitle(page),
    count: page.subgroups.reduce((sum, group) => sum + group.cases.length, 0),
    level,
  }));
}

export function renderDocument({ volumes, title, subtitle, mode = 'split', formulaCount = 4, generatedAt, note }) {
  const allStats = statsForPages(volumes.flatMap((volume) => volume.pages));
  const sections = volumes.reduce((sum, volume) => sum + volume.pages.length, 0);
  const stats = { ...allStats, sections };

  const body = [];
  const pageBreak = () => '<div class="section-break"></div>';
  if (mode === 'combined') {
    body.push(renderCover({ title, subtitle, stats, generatedAt, note }));
    const puzzleStats = new Map();
    for (const volume of volumes) {
      const current = puzzleStats.get(volume.puzzle.slug) || { caseCount: 0, categories: new Set() };
      current.caseCount += volume.caseCount;
      current.categories.add(volume.category.id);
      puzzleStats.set(volume.puzzle.slug, current);
    }
    const entries = [];
    let lastPuzzle = null;
    for (const volume of volumes) {
      if (volume.puzzle.slug !== lastPuzzle) {
        lastPuzzle = volume.puzzle.slug;
        entries.push({ kind: 'group', name: volume.puzzle.name, count: puzzleStats.get(volume.puzzle.slug).caseCount, slug: volume.puzzle.slug });
      }
      entries.push({
        id: `vol-${volume.key}`,
        name: volume.title,
        count: volume.caseCount,
        level: 1,
      });
    }
    body.push(renderToc({ entries, title: '总目录' }));

    let puzzle = null;
    let pageOpen = false;
    for (const volume of volumes) {
      if (volume.puzzle.slug !== puzzle?.slug) {
        if (pageOpen) body.push(pageBreak());
        puzzle = volume.puzzle;
        const statsForPuzzle = puzzleStats.get(puzzle.slug);
        body.push(`<div class="puzzle-divider puzzle-${esc(puzzle.slug)}" id="puzzle-${esc(puzzle.slug)}"><h1>${esc(puzzle.name)}</h1><div>${esc(statsForPuzzle.categories.size)} 个套系 · ${statsForPuzzle.caseCount.toLocaleString('en-US')} 个 case</div></div>`);
        pageOpen = false;
      }
      if (pageOpen) body.push(pageBreak());
      body.push(`<div class="volume-head puzzle-${esc(volume.puzzle.slug)}" id="vol-${esc(volume.key)}"><h2>${esc(volume.title)}</h2><div>${volume.caseCount.toLocaleString('en-US')} case · ${volume.pages.length} 个章节</div></div>`);
      pageOpen = true;
      const hasSubsets = Boolean(volume.category.subsets?.length);
      let index = 0;
      for (const page of volume.pages) {
        index++;
        const pageCases = (page.subgroups || []).reduce((sum, group) => sum + group.cases.length, 0);
        if (index > 1 && pageCases >= 20 && pageOpen) {
          body.push(pageBreak());
          pageOpen = false;
        }
        body.push(renderSection(page, {
          level: hasSubsets ? 3 : 2,
          formulaCount,
          index,
          id: `sec-${volume.key}-${index}`,
          hideTitle: !hasSubsets && index === 1,
        }));
        pageOpen = true;
      }
    }
  } else {
    const volume = volumes[0];
    body.push(renderCover({ title, subtitle, stats, generatedAt, note }));
    let entries = sectionEntriesForVolume(volume, 1);
    if (volume.pages.length === 1) {
      const page = volume.pages[0];
      const groups = page.subgroups
        .map((group, groupIndex) => ({ group, groupIndex }))
        .filter(({ group }) => group.cases.length);
      entries = groups
        .filter(() => groups.length > 1 || groups[0]?.group.name)
        .map(({ group, groupIndex }) => ({
          id: `sec-${volume.key}-1-g${groupIndex + 1}`,
          name: group.name || '其他',
          count: group.cases.length,
          level: 1,
        }));
    }
    if (entries.length > 1) body.push(renderToc({ entries }));
    let index = 0;
    let pageOpen = false;
    for (const page of volume.pages) {
      index++;
      const pageCases = (page.subgroups || []).reduce((sum, group) => sum + group.cases.length, 0);
      if (index > 1 && pageCases >= 20 && pageOpen) {
        body.push(pageBreak());
        pageOpen = false;
      }
      body.push(renderSection(page, { level: 1, formulaCount, index, id: `sec-${volume.key}-${index}` }));
      pageOpen = true;
    }
  }

  const themeClass = mode === 'combined' ? 'combined' : `puzzle-${volumes[0].puzzle.slug}`;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<style>${PDF_CSS}</style>
</head>
<body class="${esc(themeClass)}">
${body.join('\n')}
</body>
</html>`;
}

const PDF_CSS = `
@page { size: A4; margin: 15mm 12mm 13mm 12mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  --accent: #0e6e64;
  --accent-2: #14b8a6;
  --accent-soft: #e9f7f4;
  --accent-ink: #0b4f4a;
  --secondary: #2447a8;
  --secondary-soft: #eef2ff;
  --warm: #b45309;
  --ink: #111827;
  --body-ink: #334155;
  --muted: #667085;
  --row: #f7faf9;
  background: #fcfdfc;
  font-family: "Segoe UI", "Microsoft YaHei", "Noto Sans SC", "PingFang SC", sans-serif;
  color: var(--ink);
  font-size: 9.4pt;
  line-height: 1.38;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
a { color: var(--accent, #0e6e64); text-decoration: none; }
.cover {
  height: 258mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  break-after: page;
  background: #fcfdfc;
}
.cover-band {
  margin: -15mm -12mm 0;
  padding: 18mm 16mm 10mm;
  min-height: 152mm;
  background: radial-gradient(120% 130% at 84% 30%, #123c3a 0%, #0b1d2a 46%, #08111f 100%);
  color: #fff;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.cover-grid { flex: 1; display: grid; grid-template-columns: 1fr 76mm; gap: 6mm; align-items: center; align-content: center; }
.cover-kicker { font-family: "Cascadia Mono", "Consolas", monospace; font-size: 7pt; letter-spacing: 0.18em; color: #ffd400; margin-bottom: 7mm; }
.cover-title { font-family: Bahnschrift, "Arial Black", "Segoe UI", sans-serif; font-size: 46pt; line-height: 0.92; margin: 0; font-weight: 700; letter-spacing: -0.025em; color: #fff; }
.cover-title.sm { font-size: 27pt; letter-spacing: -0.02em; }
.cover-title.xs { font-size: 21pt; letter-spacing: -0.015em; }
.cover-title-cn { font-family: "Microsoft YaHei", "Noto Sans SC", sans-serif; font-size: 27pt; font-weight: 800; color: #e8f2ef; margin-top: 2mm; letter-spacing: 0.02em; }
.cover-subtitle { font-size: 9.5pt; color: #a8c0bb; margin-top: 4mm; max-width: 104mm; line-height: 1.55; }
.cover-tags { display: flex; flex-wrap: wrap; gap: 2mm 4mm; margin-top: 6mm; }
.cover-tag { display: flex; align-items: center; gap: 1.5mm; font-family: "Cascadia Mono", "Consolas", monospace; font-size: 6.2pt; letter-spacing: 0.1em; color: #9fb8b3; }
.cover-tag::before { content: ""; width: 1.3mm; height: 1.3mm; border-radius: 0.2mm; background: #ffd400; flex: 0 0 1.3mm; }
.cover-art { display: flex; justify-content: flex-end; align-items: center; }
.cube-net { width: 76mm; height: auto; filter: drop-shadow(0 7mm 10mm rgba(0, 0, 0, 0.38)); }
.cover-algo { margin-top: 8mm; font-family: "Cascadia Mono", "Consolas", monospace; font-size: 6.5pt; letter-spacing: 0.05em; color: rgba(255, 212, 0, 0.48); white-space: nowrap; overflow: hidden; }
.cover-body { padding: 11mm 1mm 0; }
.cover-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8mm; }
.cover-stat { padding: 0; }
.cs-value { font-family: Bahnschrift, "Segoe UI", sans-serif; font-size: 25pt; font-weight: 700; line-height: 1; color: #111827; letter-spacing: -0.02em; }
.cs-label { display: flex; align-items: center; gap: 1.5mm; margin-top: 2mm; font-family: "Cascadia Mono", "Consolas", monospace; font-size: 6.8pt; letter-spacing: 0.13em; color: #667085; }
.cs-label::before { content: ""; width: 1.5mm; height: 1.5mm; border-radius: 50%; background: var(--accent, #0e6e64); flex: 0 0 1.5mm; }
.cover-note { margin-top: 10mm; padding: 4mm 5mm; background: var(--accent-soft, #e9f7f4); border: 0; border-radius: 2.5mm; font-size: 9pt; color: #33514a; }
.cover-foot { border: 0; padding-top: 3mm; font-size: 7.5pt; color: #667085; display: flex; flex-direction: column; gap: 1mm; }
.toc { break-after: page; }
.toc-title { font-size: 24pt; margin: 0 0 2mm; padding-bottom: 2mm; color: #17201e; }
.toc-note { font-size: 8.5pt; color: #6a7c77; margin-bottom: 5mm; }
.toc-list { list-style: none; padding: 0; margin: 0; }
.toc-list li { padding: 1.8mm 0; }
.toc-group { font-weight: 800; color: var(--accent, #0d9488); font-size: 10.5pt; margin-top: 3mm; display: flex; align-items: center; gap: 2mm; }
.toc-group::before { content: ""; width: 2mm; height: 2mm; border-radius: 50%; background: var(--accent, #0d9488); flex: 0 0 2mm; }
.toc-group span { margin-left: auto; color: #6a7c77; font-weight: 400; font-size: 8pt; }
.toc-item { display: flex; align-items: center; gap: 2mm; }
.toc-item::before { content: ""; width: 1.5mm; height: 1.5mm; border-radius: 50%; background: var(--secondary, #1d4ed8); flex: 0 0 1.5mm; }
.toc-item a { color: #17201e; flex: 1; }
.toc-item span { color: #6a7c77; font-size: 8pt; white-space: nowrap; margin-left: auto; }
.toc-level-1 { padding-left: 0; }
.toc-level-2 { padding-left: 4mm; }
.toc-level-3 { padding-left: 8mm; }
.puzzle-divider { break-after: page; padding-top: 40mm; }
.puzzle-divider h1 { font-size: 30pt; margin: 0 0 2mm; color: var(--accent, #0d9488); }
.puzzle-divider div { color: #6a7c77; font-size: 11pt; }
.volume-head { margin-bottom: 4mm; padding-bottom: 2mm; }
.volume-head h2 { font-size: 21pt; margin: 0; color: var(--accent, #0d9488); }
.volume-head div { color: #6a7c77; font-size: 8.5pt; margin-top: 1mm; }
.section { margin-bottom: 7mm; }
.section-break { break-after: page; height: 0; margin: 0; }
.section-title { font-size: 15pt; margin: 0 0 2mm; padding: 2mm 3mm; border-radius: 2.5mm; background: var(--accent-soft, #e6fffb); line-height: 1.2; break-after: avoid; display: flex; align-items: center; gap: 2mm; color: #17201e; }
.section-no { display: inline-flex; align-items: center; justify-content: center; min-width: 7mm; height: 5mm; padding: 0 1.6mm; border-radius: 2mm; background: #fff; color: var(--accent, #0d9488); font-size: 8pt; font-weight: 800; }
.section-no::after { content: attr(data-no); }
.section-count { margin-left: auto; padding: 0.5mm 1.8mm; border-radius: 2mm; background: rgba(255,255,255,0.8); font-size: 7.5pt; color: #6a7c77; font-weight: 400; white-space: nowrap; }
.section-count::after { content: attr(data-count) " cases"; }
.section-desc { margin: 0 0 1.5mm; color: #445a54; font-size: 8.8pt; }
.section-meta { font-size: 7.2pt; color: #80938e; margin-bottom: 2.5mm; }
.group-title { font-size: 10.5pt; margin: 5mm 0 1.5mm; color: var(--secondary, #1d4ed8); padding-bottom: 1mm; break-after: avoid; display: flex; align-items: center; gap: 2mm; }
.group-title::before { content: ""; width: 2mm; height: 2mm; border-radius: 50%; background: var(--secondary, #1d4ed8); flex: 0 0 2mm; }
.group-title span { margin-left: auto; font-size: 7.5pt; font-weight: 400; color: #80938e; }
.group-title span::after { content: attr(data-count); }
.cases { display: flex; flex-direction: column; }
.case-rows { display: flex; flex-direction: column; }
.case-row { display: flex; gap: 5mm; align-items: stretch; break-inside: avoid; padding: 1mm 2mm; border-radius: 2mm; }
.case-row:nth-child(even) { background: var(--row, #f7fbfa); }
.case-row > .case { flex: 1 1 0; width: auto; min-width: 0; }
.case-row > .case-placeholder { flex: 1 1 0; }
.case { display: grid; grid-template-columns: 18mm 1fr; gap: 2.5mm; padding: 2mm 0; break-inside: avoid; width: 100%; }
.orientation-case { display: block; padding: 2.4mm 0; }
.case-header { display: grid; grid-template-columns: 18mm 1fr; gap: 2.5mm; }
.orientation-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1.2mm 5mm; margin-top: 1mm; }
.orientation-block { break-inside: avoid; padding-top: 0.8mm; }
.ori-title { font-size: 6.9pt; color: var(--secondary, #1d4ed8); font-weight: 700; letter-spacing: 0.01em; margin-bottom: 0.2mm; }
.orientation-block .formula-row { border-bottom: 0; padding: 0.28mm 0; }
.orientation-block .formula-row code { font-size: 7.9pt; }
.orientation-block .meta { font-size: 6.1pt; }
.diagram { width: 18mm; height: 18mm; display: flex; align-items: center; justify-content: center; background: transparent; border: 0; border-radius: 0; overflow: hidden; }
.diagram svg, .diagram img { width: 16.5mm; height: 16.5mm; display: block; }
.diagram.placeholder span { font-size: 6pt; color: #9aaba6; text-align: center; padding: 1mm; }
.case-body { min-width: 0; }
.case-title { display: flex; align-items: baseline; gap: 2mm; margin-bottom: 0.3mm; }
.case-name { font-weight: 700; font-size: 9.2pt; color: var(--ink, #17201e); }
.setup { display: flex; align-items: baseline; gap: 1.5mm; margin: 0.2mm 0 0.9mm; color: #5f746e; }
.setup-label { flex: 0 0 auto; font-size: 6.1pt; color: var(--warm, #b45309); font-weight: 700; letter-spacing: 0.03em; }
.setup code { font-size: 7.2pt; color: #6b5a45; overflow-wrap: anywhere; }
.formulas { display: flex; flex-direction: column; margin-top: 0.4mm; }
.formula-row { display: flex; align-items: baseline; gap: 2mm; padding: 0.4mm 0; break-inside: avoid; }
.formula-row code { flex: 1; min-width: 0; font-size: 8.1pt; color: var(--body-ink, #334155); }
code { font-family: "Cascadia Mono", "Consolas", "DejaVu Sans Mono", monospace; font-size: 8.4pt; overflow-wrap: anywhere; }
.meta { color: var(--muted, #6b7280); font-size: 6.2pt; white-space: nowrap; }
.empty { color: #80938e; font-size: 8pt; }
.source { font-size: 7pt; color: #80938e; }
`;

export function pdfHeaderFooter(title) {
  const safe = esc(title).replace(/[<>]/g, '');
  return {
    headerTemplate: `<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:7px;color:#8a9a95;padding:0 12mm;display:flex;justify-content:space-between;"><span>${safe}</span><span>SpeedCubeDB · Offline Export</span></div>`,
    footerTemplate: `<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:7px;color:#8a9a95;padding:0 12mm;display:flex;justify-content:space-between;"><span>speedcubedb.com</span><span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
  };
}
