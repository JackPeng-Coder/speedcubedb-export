import * as cheerio from 'cheerio';
import fs from 'node:fs';
import path from 'node:path';
import {
  cleanText, download, fetchText, mapLimit, num, sha1, slugify, CACHE, DATA, IMAGES, ensureDir,
} from './util.mjs';

export const SITE = 'https://www.speedcubedb.com';

export const PUZZLES = [
  { slug: '3x3', name: '3x3', hiddenTop: [] },
  { slug: '2x2', name: '2x2', hiddenTop: [] },
  { slug: '4x4', name: '4x4', hiddenTop: [] },
  { slug: '5x5', name: '5x5', hiddenTop: [] },
  { slug: '6x6', name: '6x6', hiddenTop: [] },
  { slug: 'SQ1', name: 'Square-1', hiddenTop: ['Lin'] },
  { slug: 'Megaminx', name: 'Megaminx', hiddenTop: ['MegaminxOLL', 'MegaminxPLL'] },
  { slug: 'Pyraminx', name: 'Pyraminx', hiddenTop: [] },
  { slug: 'Skewb', name: 'Skewb', hiddenTop: [] },
];

const NO_EXTRA_RE = /^(1LLL|Megaminx|SQ1|L3E|L4E)/;

export function categoryIdFromHref(href, puzzle) {
  if (!href) return null;
  const clean = href.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '');
  const match = clean.match(new RegExp(`^a/${puzzle}/([^/?#]+)$`, 'i'));
  if (!match) return null;
  const id = decodeURIComponent(match[1]);
  if (!id || id === puzzle) return null;
  return id;
}

export function pageUrl(puzzle, id) {
  return `${SITE}/a/${puzzle}/${encodeURIComponent(id).replace(/%2F/g, '/')}`;
}

export function parseSearchData(html) {
  const match = html.match(/let searchdata\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/);
  if (!match) return [];
  let raw = match[1].replace(/,\s*\]/g, ']');
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  return data.map(([id, keywords, puzzle, label]) => ({
    id,
    puzzle,
    label: cleanText(cheerio.load(`<span>${label}</span>`)('span').text()),
  }));
}

export function describePage(html) {
  const $ = cheerio.load(html);
  const h1 = cleanText($('h1').first().text());
  const panel = $('.scdb-panel').filter((_, el) => $(el).find('h1').length).first();
  let description = '';
  if (panel.length) {
    const clone = panel.clone();
    clone.find('h1').remove();
    clone.find('a').remove();
    description = cleanText(clone.text()).slice(0, 2000);
  }
  const rows = $('.singlealgorithm');
  const subgroups = [];
  rows.each((_, el) => {
    const sg = cleanText($(el).attr('data-subgroup'));
    if (sg && !subgroups.includes(sg)) subgroups.push(sg);
  });
  return {
    name: h1,
    description,
    caseCount: rows.length,
    subgroupCount: subgroups.length,
    subgroups,
  };
}

export function parseStats(text) {
  const t = cleanText(text);
  const votes = num((t.match(/Community Votes:\s*(\d+)/i) || [])[1]);
  const etm = num((t.match(/(\d+)\s*ETM/i) || [])[1]);
  const stm = num((t.match(/(\d+)\s*STM/i) || [])[1]);
  const gen = (t.match(/Face Moves:\s*([A-Z0-9]+GEN)/i) || [])[1] || '';
  const faces = (t.match(/Face Moves:[^(]*\(([^)]*)\)/i) || [])[1] || '';
  return {
    votes: votes ?? 0,
    etm: etm ?? null,
    stm: stm ?? null,
    faceMoves: gen ? cleanText(`${gen.toUpperCase()} (${faces})`) : '',
  };
}

function parseStandard(row) {
  let panel = null;
  row.find('.scdb-panel').each((_, el) => {
    if (!panel && /Standard Alg/i.test(row.find(el).text())) panel = row.find(el);
  });
  if (!panel?.length) return '';
  const clone = panel.clone();
  const firstDiv = clone.find('div').first();
  if (firstDiv.length && /Standard Alg/i.test(firstDiv.text())) firstDiv.remove();
  return cleanText(clone.text()).replace(/^Standard Alg:?\s*/i, '').replace(/\s*Standard Alg:?\s*$/i, '');
}

function parseAlgItem($, li) {
  const item = $(li);
  const alg = cleanText(item.find('.formatted-alg').first().text());
  if (!alg) return null;
  return { alg, ...parseStats(item.text()) };
}

export function parseCases(html) {
  const $ = cheerio.load(html);
  const cases = [];
  $('.singlealgorithm').each((index, element) => {
    const row = $(element);
    const name = cleanText(row.attr('data-alg'));
    const subgroup = cleanText(row.attr('data-subgroup'));
    const href = row.find('a[data-alg-filter]').first().attr('href') || '';
    const setupElement = row.find('.setup-case').first();
    let setup = '';
    if (setupElement.length) {
      const clone = setupElement.clone();
      clone.find('div').first().remove();
      setup = cleanText(clone.text()).replace(/^setup:\s*/i, '');
    }

    const standard = parseStandard(row);
    const algorithms = [];
    row.find('li.list-group-item').each((_, li) => {
      const item = parseAlgItem($, li);
      if (item) algorithms.push({ ...item, order: algorithms.length });
    });

    const tabs = [];
    row.find('.tabs-orientation a[data-ori]').each((_, a) => {
      const raw = $(a).attr('data-ori');
      tabs.push({
        index: /^\d+$/.test(raw) ? Number(raw) : raw,
        name: cleanText($(a).find('.subcatname').text()),
      });
    });
    const orientations = [];
    for (const tab of tabs) {
      const container = row.find(`div[data-ori="${tab.index}"]`).first();
      const orientationAlgs = [];
      container.find('li.list-group-item').each((_, li) => {
        const item = parseAlgItem($, li);
        if (item) orientationAlgs.push({ ...item, order: orientationAlgs.length });
      });
      orientations.push({ index: tab.index, name: tab.name, algorithms: orientationAlgs });
    }

    const moreButton = row.find('button.more-algs').first();
    const more = moreButton.length
      ? {
        algname: moreButton.attr('data-algname') || name,
        category: moreButton.attr('data-category') || '',
        d: moreButton.attr('data-d') || '0',
      }
      : null;
    cases.push({
      index,
      name,
      subgroup,
      href,
      setup,
      standard,
      algorithms,
      ...(orientations.length ? { orientations } : {}),
      more,
    });
  });
  return cases;
}

export function parseAlgorithmList(html) {
  const $ = cheerio.load(`<div id="__root__">${html}</div>`);
  const out = [];
  $('#__root__ li.list-group-item').each((_, li) => {
    const item = parseAlgItem($, li);
    if (item) out.push({ ...item, order: out.length });
  });
  return out;
}

export function normalizeAlg(alg) {
  return cleanText(alg).replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
}

export function mergeAlgorithms(initial, extra, standard) {
  const standardKey = normalizeAlg(standard || '');
  const byKey = new Map();
  for (const alg of [...initial, ...extra]) {
    const key = normalizeAlg(alg.alg);
    if (!key || key === standardKey) continue;
    const existing = byKey.get(key);
    if (existing) {
      if ((alg.votes || 0) > (existing.votes || 0)) {
        existing.votes = alg.votes || 0;
        existing.etm = alg.etm ?? existing.etm;
        existing.stm = alg.stm ?? existing.stm;
        existing.faceMoves = alg.faceMoves || existing.faceMoves;
      }
      continue;
    }
    byKey.set(key, { ...alg, alg: cleanText(alg.alg), order: byKey.size });
  }
  return [...byKey.values()];
}

export function sortAlgorithms(algorithms) {
  return [...algorithms].sort((a, b) => {
    if ((b.votes || 0) !== (a.votes || 0)) return (b.votes || 0) - (a.votes || 0);
    if ((a.etm ?? 999) !== (b.etm ?? 999)) return (a.etm ?? 999) - (b.etm ?? 999);
    return (a.order || 0) - (b.order || 0);
  });
}

export function groupCases(cases) {
  const groups = [];
  const byName = new Map();
  for (const item of cases) {
    const key = item.subgroup || '';
    let group = byName.get(key);
    if (!group) {
      group = { name: key, cases: [] };
      byName.set(key, group);
      groups.push(group);
    }
    group.cases.push(item);
  }
  return groups;
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

const SUBSET_PATTERNS = {
  ZBLL: /^ZBLL(U|L|T|H|Pi|S|AS)$/,
  VLS: /^VLS(UB|UBUL|UF|UFUB|UFUL|UL|NE)$/,
  OLLCP: /^OLLCP\d+$/,
  '1LLL': /^1LLL\d+$/,
  MegaminxOLL: /^MegaminxOLL\d+$/,
  MegaminxPLL: /^MegaminxPLL[A-Z]$/,
  Lin: /^SQ1Lin/,
};

function isRelatedSubset(topId, subsetId) {
  if (!subsetId || subsetId === topId) return false;
  const pattern = SUBSET_PATTERNS[topId];
  if (pattern) return pattern.test(subsetId);
  return subsetId.startsWith(topId);
}

function subsetCandidates(topId, searchData) {
  const re = SUBSET_PATTERNS[topId];
  if (!re) return [];
  return searchData.filter((entry) => re.test(entry.id)).map((entry) => entry.id);
}

export async function discover({ refresh = false, onProgress = () => {} } = {}) {
  const homeCache = path.join(CACHE, 'searchdata.html');
  const homeHtml = await fetchText(SITE + '/', { cacheFile: homeCache, refresh });
  const searchData = parseSearchData(homeHtml);
  const searchById = new Map(searchData.map((entry) => [entry.id, entry]));

  const puzzles = [];
  for (const puzzle of PUZZLES) {
    const puzzleCache = path.join(CACHE, 'html', puzzle.slug, '__index.html');
    const puzzleHtml = await fetchText(`${SITE}/a/${puzzle.slug}`, { cacheFile: puzzleCache, refresh });
    const $ = cheerio.load(puzzleHtml);
    const topIds = unique($('a[href]').map((_, a) => categoryIdFromHref($(a).attr('href'), puzzle.slug)).get());
    for (const id of puzzle.hiddenTop) if (!topIds.includes(id)) topIds.push(id);

    const categories = [];
    for (const topId of topIds) {
      const cacheFile = path.join(CACHE, 'html', puzzle.slug, `${topId}.html`);
      const html = await fetchText(pageUrl(puzzle.slug, topId), { cacheFile, refresh });
      const meta = describePage(html);
      const label = searchById.get(topId)?.label || '';
      const displayName = meta.name && meta.name.replace(/\s+/g, '') !== topId.replace(/\s+/g, '')
        ? meta.name
        : (label || meta.name || topId);
      const category = {
        id: topId,
        name: displayName,
        description: meta.description,
        url: pageUrl(puzzle.slug, topId),
        caseCount: meta.caseCount,
        subgroupCount: meta.subgroupCount,
        pageFile: null,
        subsets: [],
      };

      if (meta.caseCount === 0) {
        const $page = cheerio.load(html);
        const anchors = unique($page('a[href]').map((_, a) => categoryIdFromHref($page(a).attr('href'), puzzle.slug)).get())
          .filter((id) => id !== topId);
        const candidates = unique([...anchors, ...subsetCandidates(topId, searchData)])
          .filter((subsetId) => isRelatedSubset(topId, subsetId));
        const subsetIds = [];
        for (const subsetId of candidates) {
          const subsetCache = path.join(CACHE, 'html', puzzle.slug, `${subsetId}.html`);
          let subsetHtml;
          try {
            subsetHtml = await fetchText(pageUrl(puzzle.slug, subsetId), { cacheFile: subsetCache, refresh });
          } catch {
            continue;
          }
          const subsetMeta = describePage(subsetHtml);
          subsetIds.push({
            id: subsetId,
            name: subsetMeta.name || searchById.get(subsetId)?.label || subsetId,
            description: subsetMeta.description,
            url: pageUrl(puzzle.slug, subsetId),
            caseCount: subsetMeta.caseCount,
            subgroupCount: subsetMeta.subgroupCount,
            pageFile: subsetMeta.caseCount > 0 ? `data/pages/${puzzle.slug}/${subsetId}.json` : null,
          });
        }
        category.subsets = subsetIds;
        category.caseCount = subsetIds.reduce((sum, subset) => sum + subset.caseCount, 0);
        if (meta.caseCount > 0) category.pageFile = `data/pages/${puzzle.slug}/${topId}.json`;
      } else {
        category.pageFile = `data/pages/${puzzle.slug}/${topId}.json`;
      }
      categories.push(category);
      onProgress({ puzzle: puzzle.slug, category: topId, cases: category.caseCount });
    }
    puzzles.push({ ...puzzle, categories });
  }

  const index = {
    schemaVersion: 1,
    source: SITE,
    generatedAt: new Date().toISOString(),
    puzzles,
  };
  updateIndexStats(index);
  return index;
}

export function updateIndexStats(index) {
  for (const puzzle of index.puzzles) {
    let puzzleCases = 0;
    let puzzleAlgs = 0;
    for (const category of puzzle.categories) {
      const pages = category.subsets.length ? category.subsets : [category];
      let cases = 0;
      let algs = 0;
      for (const page of pages) {
        cases += page.caseCount || 0;
        algs += page.algorithmCount || 0;
      }
      category.caseCount = cases;
      category.algorithmCount = algs;
      puzzleCases += cases;
      puzzleAlgs += algs;
    }
    puzzle.caseCount = puzzleCases;
    puzzle.algorithmCount = puzzleAlgs;
  }
  index.caseCount = index.puzzles.reduce((sum, p) => sum + p.caseCount, 0);
  index.algorithmCount = index.puzzles.reduce((sum, p) => sum + p.algorithmCount, 0);
  return index;
}

export function pageCacheFile(puzzle, pageId) {
  return path.join(CACHE, 'html', puzzle, `${pageId}.html`);
}

export function altCacheFile(puzzle, pageId, algname) {
  return path.join(CACHE, 'alts', puzzle, pageId, `${sha1(algname).slice(0, 16)}.html`);
}

export function shouldFetchExtra(categoryId) {
  return !NO_EXTRA_RE.test(categoryId);
}

export async function scrapePage(renderer, pageInfo, { refresh = false, onLog = () => {} } = {}) {
  const { puzzle, category, subset } = pageInfo;
  const pageId = subset?.id || category.id;
  const url = subset?.url || category.url;
  const rawFile = pageCacheFile(puzzle.slug, pageId);
  const raw = await fetchText(url, { cacheFile: rawFile, refresh });

  const cases = parseCases(raw);
  const meta = describePage(raw);
  const images = await renderCaseImages(renderer, raw, cases.length);

  const imageByName = new Map();
  images.forEach((image, index) => {
    const name = cases[index]?.name;
    if (name) imageByName.set(name, image?.image || null);
  });

  const imageDir = path.join(IMAGES, puzzle.slug, pageId);
  ensureDir(imageDir);

  const extras = await mapLimit(cases, 6, async (item) => {
    if (!item.more || !shouldFetchExtra(category.id)) return [];
    return await fetchMoreAlgorithms(puzzle.slug, pageId, item.more, refresh);
  });

  let algorithmCount = 0;
  for (let i = 0; i < cases.length; i++) {
    const item = cases[i];
    const image = images[i]?.image || imageByName.get(item.name) || null;
    item.image = image ? await saveImage(image, imageDir, i, item.name) : null;

    if (item.standard) algorithmCount++;
    item.algorithms = mergeAlgorithms(item.algorithms, extras[i], item.standard);
    item.algorithms = item.algorithms.map((alg, order) => ({ ...alg, order }));
    algorithmCount += item.algorithms.length;
    delete item.more;
  }

  const page = {
    schemaVersion: 1,
    source: SITE,
    puzzle: { slug: puzzle.slug, name: puzzle.name },
    category: { id: category.id, name: category.name },
    subset: subset ? { id: subset.id, name: subset.name } : null,
    pageId,
    url,
    name: subset?.name || category.name,
    description: subset?.description || category.description || meta.description || '',
    scrapedAt: new Date().toISOString(),
    statistics: {
      cases: cases.length,
      subgroups: new Set(cases.map((item) => item.subgroup)).size,
      algorithms: algorithmCount,
    },
    subgroups: groupCases(cases),
  };
  return page;
}

async function renderCaseImages(renderer, rawHtml, expectedCount) {
  if (!expectedCount) return [];
  const $ = cheerio.load(rawHtml);
  const figures = [];
  $('.singlealgorithm').each((_, element) => {
    const row = $(element);
    const megaminx = row.find('img[src*="/megacube/"], img[src*="/renderers/cache/"]').first();
    if (megaminx.length) {
      figures.push({ kind: 'url', data: megaminx.attr('src') });
      return;
    }
    const figure = row.find('.jcube, .icube, .sqcube, .pcube').first();
    if (!figure.length) {
      figures.push(null);
      return;
    }
    figures.push({ kind: 'render', html: $.html(figure) });
  });

  if (!figures.some((figure) => figure?.kind === 'render')) {
    return figures.map((figure) => (figure?.kind === 'url' ? { image: figure } : { image: null }));
  }

  const rendered = await renderer.render(figures);
  return figures.map((figure, index) => {
    if (figure?.kind === 'url') return { image: figure };
    return { image: rendered[index] || null };
  });
}

async function fetchMoreAlgorithms(puzzle, pageId, more, refresh) {
  if (!more?.algname) return [];
  const all = [];
  let d = more.d || '0';
  for (let round = 0; round < 6; round++) {
    const cache = altCacheFile(puzzle, pageId, `${more.algname}|${more.category}|${d}`);
    const url = `${SITE}/category.algs.php?algname=${encodeURIComponent(more.algname)}&d=${encodeURIComponent(d)}&cat=${encodeURIComponent(more.category)}`;
    let html;
    try {
      html = await fetchText(url, { cacheFile: cache, refresh, retries: 3 });
    } catch {
      break;
    }
    const list = parseAlgorithmList(html);
    if (!list.length) break;
    all.push(...list);
    const $ = cheerio.load(`<div id="__root__">${html}</div>`);
    const next = $('#__root__ button.more-algs').first();
    if (!next.length) break;
    const nextD = next.attr('data-d');
    if (!nextD || nextD === d) break;
    d = nextD;
  }
  return all;
}

async function saveImage(image, dir, index, name) {
  const stem = `${String(index + 1).padStart(3, '0')}_${slugify(name)}`;
  if (image.kind === 'svg') {
    const file = path.join(dir, `${stem}.svg`);
    ensureDir(path.dirname(file));
    await fs.promises.writeFile(file, image.data, 'utf8');
    return { type: 'svg', path: path.relative(process.cwd(), file).split(path.sep).join('/') };
  }
  if (image.kind === 'png') {
    const base64 = image.data.replace(/^data:image\/[a-z0-9+.-]+;base64,/i, '');
    const file = path.join(dir, `${stem}.png`);
    ensureDir(path.dirname(file));
    await fs.promises.writeFile(file, Buffer.from(base64, 'base64'));
    return { type: 'png', path: path.relative(process.cwd(), file).split(path.sep).join('/') };
  }
  if (image.kind === 'url') {
    const file = path.join(dir, `${stem}.png`);
    const absolute = image.data.startsWith('http') ? image.data : `${SITE}${image.data.startsWith('/') ? '' : '/'}${image.data}`;
    await download(absolute, file);
    return { type: 'png', path: path.relative(process.cwd(), file).split(path.sep).join('/') };
  }
  return null;
}

export function flattenPages(index) {
  const out = [];
  for (const puzzle of index.puzzles) {
    for (const category of puzzle.categories) {
      if (category.subsets.length) {
        for (const subset of category.subsets) {
          if (subset.caseCount > 0) out.push({ puzzle, category, subset });
        }
      } else if (category.caseCount > 0) {
        out.push({ puzzle, category, subset: null });
      }
    }
  }
  return out;
}
