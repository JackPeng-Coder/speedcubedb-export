import { openPage } from './browser.mjs';

const SCRIPTS = `
<script src="https://cdnjs.cloudflare.com/ajax/libs/jquery/3.6.1/jquery.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/svg.js/3.1.2/svg.min.js"></script>
<script src="https://www.speedcubedb.com/includes/ijsm.js?d=2"></script>
<script src="https://www.speedcubedb.com/index.js?d=10"></script>
<script src="https://www.speedcubedb.com/includes/puzzleGen.min.js?d=12"></script>`;

function buildHtml(figures) {
  const parts = figures.map((figure, index) => {
    if (!figure || figure.kind !== 'render') return `<div data-render-index="${index}"></div>`;
    return `<div data-render-index="${index}">${figure.html}</div>`;
  });
  return `<!doctype html><html><head><meta charset="utf-8">${SCRIPTS}</head><body>${parts.join('\n')}</body></html>`;
}

export async function createRenderer(browser) {
  let context = (await openPage(browser)).context;
  let chain = Promise.resolve();

  async function renderOnce(figures) {
    const expected = figures.filter((figure) => figure?.kind === 'render').length;
    if (!expected) return figures.map(() => null);
    const html = buildHtml(figures);
    let lastError;
    for (let attempt = 1; attempt <= 4; attempt++) {
      const page = await context.newPage();
      try {
        await page.setContent(html, { waitUntil: 'load', timeout: 90000 });
        await page.waitForFunction((need) => {
          const nodes = [...document.querySelectorAll('[data-render-index]')];
          const ready = nodes.filter((node) => node.querySelector('svg') || node.querySelector('img[src^="data:image/"]')).length;
          return ready >= need;
        }, expected, { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(250);
        const images = await page.evaluate(() => [...document.querySelectorAll('[data-render-index]')].map((node) => {
          const svg = node.querySelector('svg');
          if (svg) return { kind: 'svg', data: svg.outerHTML };
          const img = node.querySelector('img');
          if (img && img.src && img.src.startsWith('data:image/')) return { kind: 'png', data: img.src };
          if (img && img.getAttribute('src')) return { kind: 'url', data: img.getAttribute('src') };
          return null;
        }));
        const ready = images.filter(Boolean).length;
        if (ready === 0 && expected > 0) throw new Error(`renderer produced 0/${expected} images`);
        return images;
      } catch (error) {
        lastError = error;
        if (attempt < 4) await new Promise((resolve) => setTimeout(resolve, 700 * attempt * attempt));
      } finally {
        await page.close().catch(() => {});
      }
    }
    throw lastError;
  }

  return {
    render(figures) {
      const task = chain.then(() => renderOnce(figures));
      chain = task.catch(() => {});
      return task;
    },
    async recycle() {
      await context.close().catch(() => {});
      context = (await openPage(browser)).context;
    },
    async close() {
      await context.close().catch(() => {});
    },
  };
}
