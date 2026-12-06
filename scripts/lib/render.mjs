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

function imageHtml(image) {
  if (!image?.path) {
    return '<div class="diagram placeholder"><span>无官方示意图</span></div>';
  }
  if (!imageCache.has(image.path)) {
    const file = path.join(ROOT, image.path);
    if (!fs.existsSync(file)) return '<div class="diagram placeholder"><span>图片缺失</span></div>';
    if (image.type === 'svg') {
      imageCache.set(image.path, { kind: 'svg', data: fs.readFileSync(file, 'utf8') });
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
  const out = [];
  out.push(`<div class="section${orientationMode ? ' orientation-section' : ''}" id="${esc(id)}">`);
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
    out.push('<div class="cases">');
    for (const item of group.cases) out.push(renderCase(item, formulaCount));
    out.push('</div>');
  });
  out.push('</div>');
  return out.join('\n');
}

function statBox(label, value) {
  return `<div class="stat"><div class="stat-value">${esc(value)}</div><div class="stat-label">${esc(label)}</div></div>`;
}

function renderCover({ title, subtitle, stats, generatedAt, note }) {
  const date = generatedAt ? new Date(generatedAt).toISOString().slice(0, 10) : '';
  return `
<section class="cover">
  <div class="cover-band">
    <div class="cover-kicker">SPEEDCUBEDB · OFFLINE ARCHIVE</div>
    <div class="cover-title">${esc(title)}</div>
    <div class="cover-subtitle">${esc(subtitle)}</div>
  </div>
  <div class="cover-body">
    <div class="stats">
      ${statBox('Case 总数', stats.cases.toLocaleString('en-US'))}
      ${statBox('公式总数', stats.formulas.toLocaleString('en-US'))}
      ${statBox('章节数', String(stats.sections))}
      ${statBox('生成日期', date)}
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
      out.push(`<li class="toc-group">${esc(entry.name)}<span>${entry.count} case${entry.count === 1 ? '' : 's'}</span></li>`);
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
        entries.push({ kind: 'group', name: volume.puzzle.name, count: puzzleStats.get(volume.puzzle.slug).caseCount });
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
        body.push(`<div class="puzzle-divider" id="puzzle-${esc(puzzle.slug)}"><h1>${esc(puzzle.name)}</h1><div>${esc(statsForPuzzle.categories.size)} 个套系 · ${statsForPuzzle.caseCount.toLocaleString('en-US')} 个 case</div></div>`);
        pageOpen = false;
      }
      if (pageOpen) body.push(pageBreak());
      body.push(`<div class="volume-head" id="vol-${esc(volume.key)}"><h2>${esc(volume.title)}</h2><div>${volume.caseCount.toLocaleString('en-US')} case · ${volume.pages.length} 个章节</div></div>`);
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

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<style>${PDF_CSS}</style>
</head>
<body>
${body.join('\n')}
</body>
</html>`;
}

const PDF_CSS = `
@page { size: A4; margin: 15mm 12mm 13mm 12mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: "Segoe UI", "Microsoft YaHei", "Noto Sans SC", "PingFang SC", sans-serif;
  color: #17201e;
  font-size: 9.4pt;
  line-height: 1.38;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
a { color: #0b6b5a; text-decoration: none; }
.cover {
  height: 258mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  break-after: page;
}
.cover-band {
  margin: -15mm -12mm 0;
  padding: 24mm 16mm 18mm;
  background: linear-gradient(135deg, #0d2d28 0%, #12463c 62%, #1a6b58 100%);
  color: #fff;
}
.cover-kicker { font-size: 8pt; letter-spacing: 0.22em; color: #9fd8c8; margin-bottom: 8mm; }
.cover-title { font-size: 34pt; line-height: 1.06; margin: 0 0 5mm; font-weight: 800; letter-spacing: -0.01em; }
.cover-subtitle { font-size: 13pt; color: #d7f1e8; }
.cover-body { padding: 10mm 2mm 0; }
.stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
.stat { border-top: 2px solid #0b6b5a; padding-top: 2.5mm; }
.stat-value { font-size: 18pt; font-weight: 800; color: #0b4f43; }
.stat-label { font-size: 8pt; color: #5d6f6a; margin-top: 1mm; }
.cover-note { margin-top: 9mm; padding: 4mm 5mm; background: #f1f7f4; border-left: 3px solid #0b6b5a; font-size: 9.2pt; color: #33514a; }
.cover-foot { border-top: 1px solid #d7e3df; padding-top: 3mm; font-size: 8pt; color: #6a7c77; display: flex; flex-direction: column; gap: 1mm; }
.toc { break-after: page; }
.toc-title { font-size: 24pt; margin: 0 0 2mm; border-bottom: 3px solid #0b6b5a; padding-bottom: 2mm; }
.toc-note { font-size: 8.5pt; color: #6a7c77; margin-bottom: 5mm; }
.toc-list { list-style: none; padding: 0; margin: 0; }
.toc-list li { padding: 1.6mm 0; border-bottom: 1px dotted #c8d6d1; }
.toc-group { font-weight: 800; color: #0b4f43; font-size: 10.5pt; margin-top: 3mm; display: flex; justify-content: space-between; }
.toc-item { display: flex; justify-content: space-between; gap: 4mm; }
.toc-item span { color: #6a7c77; font-size: 8pt; white-space: nowrap; }
.toc-level-1 { padding-left: 0; }
.toc-level-2 { padding-left: 4mm; }
.toc-level-3 { padding-left: 8mm; }
.puzzle-divider { break-after: page; padding-top: 40mm; }
.puzzle-divider h1 { font-size: 30pt; margin: 0 0 2mm; color: #0b4f43; }
.puzzle-divider div { color: #6a7c77; font-size: 11pt; }
.volume-head { border-bottom: 2px solid #0b6b5a; margin-bottom: 4mm; padding-bottom: 2mm; }
.volume-head h2 { font-size: 21pt; margin: 0; }
.volume-head div { color: #6a7c77; font-size: 8.5pt; margin-top: 1mm; }
.section { margin-bottom: 7mm; }
.section-break { break-after: page; height: 0; margin: 0; }
.section-title { font-size: 15pt; margin: 0 0 2mm; padding-left: 3mm; border-left: 4px solid #0b6b5a; line-height: 1.2; break-after: avoid; }
.section-no { color: #9db5ae; font-size: 10pt; margin-right: 2mm; }
.section-no::after { content: attr(data-no); }
.section-count { font-size: 8pt; color: #6a7c77; font-weight: 400; margin-left: 3mm; white-space: nowrap; }
.section-count::after { content: attr(data-count) " cases"; }
.section-desc { margin: 0 0 1.5mm; color: #445a54; font-size: 8.8pt; }
.section-meta { font-size: 7.2pt; color: #80938e; margin-bottom: 2.5mm; }
.group-title { font-size: 10.5pt; margin: 5mm 0 1.5mm; color: #0b4f43; border-bottom: 1px solid #cfded9; padding-bottom: 1mm; break-after: avoid; }
.group-title span { float: right; font-size: 7.5pt; font-weight: 400; color: #80938e; }
.group-title span::after { content: attr(data-count); }
.cases { columns: 2; column-gap: 6mm; }
.orientation-section .cases { columns: 1; }
.case { display: grid; grid-template-columns: 16mm 1fr; gap: 2.5mm; padding: 2mm 0; border-bottom: 1px solid #dbe5e2; break-inside: avoid; width: 100%; }
.orientation-case { display: block; padding: 2.4mm 0; }
.case-header { display: grid; grid-template-columns: 16mm 1fr; gap: 2.5mm; }
.orientation-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1.2mm 5mm; margin-top: 1mm; }
.orientation-block { break-inside: avoid; border-top: 1px dotted #e4eeeb; padding-top: 0.8mm; }
.ori-title { font-size: 6.9pt; color: #0b4f43; font-weight: 700; letter-spacing: 0.01em; margin-bottom: 0.2mm; }
.orientation-block .formula-row { border-bottom: 0; padding: 0.28mm 0; }
.orientation-block .formula-row code { font-size: 7.9pt; }
.orientation-block .meta { font-size: 6.1pt; }
.diagram { width: 16mm; height: 16mm; display: flex; align-items: center; justify-content: center; background: #fbfcfc; border: 1px solid #e3ece9; border-radius: 1.2mm; overflow: hidden; }
.diagram svg, .diagram img { width: 14.5mm; height: 14.5mm; display: block; }
.diagram.placeholder span { font-size: 6pt; color: #9aaba6; text-align: center; padding: 1mm; }
.case-body { min-width: 0; }
.case-title { display: flex; align-items: baseline; gap: 2mm; margin-bottom: 0.3mm; }
.case-name { font-weight: 700; font-size: 9.2pt; }
.setup { display: flex; align-items: baseline; gap: 1.5mm; margin: 0.2mm 0 0.9mm; color: #5f746e; }
.setup-label { flex: 0 0 auto; font-size: 6.1pt; color: #0b4f43; font-weight: 700; letter-spacing: 0.03em; }
.setup code { font-size: 7.2pt; color: #4a5f59; overflow-wrap: anywhere; }
.formulas { display: flex; flex-direction: column; margin-top: 0.4mm; }
.formula-row { display: flex; align-items: baseline; gap: 2mm; padding: 0.4mm 0; border-bottom: 1px dotted #e4eeeb; break-inside: avoid; }
.formula-row:last-child { border-bottom: 0; }
.formula-row code { flex: 1; min-width: 0; font-size: 8.1pt; }
code { font-family: "Cascadia Mono", "Consolas", "DejaVu Sans Mono", monospace; font-size: 8.4pt; overflow-wrap: anywhere; }
.meta { color: #7f918c; font-size: 6.2pt; white-space: nowrap; }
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
