import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { launchBrowser } from './lib/browser.mjs';
import { DATA, IMAGES, ROOT, readJson, slugify } from './lib/util.mjs';

const args = process.argv.slice(2);
const has = (name) => args.includes(`--${name}`);
const opt = (name, fallback = '') => {
  const hit = args.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const pageFile = path.join(DATA, 'pages', 'Skewb', 'SarahsAdvanced.json');
const page = readJson(pageFile);
if (!page) {
  console.error('Skewb data not found. Run npm run scrape first.');
  process.exit(1);
}

const force = has('force');
const processOnly = has('process-only');
const limit = Number(opt('limit', '0')) || 0;
const batchSize = Number(opt('batch', '8')) || 8;
const only = opt('case', '').split(',').map((s) => s.trim()).filter(Boolean);
const cases = page.subgroups.flatMap((group) => group.cases);
const selected = cases.filter((item) => {
  if (only.length && !only.includes(item.name)) return false;
  if (!force && item.image) return false;
  return true;
}).slice(0, limit || undefined);

if (!selected.length) {
  console.log('No missing Skewb images.');
  process.exit(0);
}

const rawDir = path.join(ROOT, '.cache', 'skewb-render');
const imageDir = path.join(IMAGES, 'Skewb', 'SarahsAdvanced');
fs.mkdirSync(rawDir, { recursive: true });
fs.mkdirSync(imageDir, { recursive: true });

function rawFileFor(item) {
  return path.join(rawDir, `${slugify(item.name)}.png`);
}

function outFileFor(item) {
  return path.join(imageDir, `${String(cases.indexOf(item) + 1).padStart(3, '0')}_${slugify(item.name)}.png`);
}

async function processImage(rawFile, outFile) {
  const img = await loadImage(rawFile);
  const src = createCanvas(img.width, img.height);
  const sx = src.getContext('2d');
  sx.drawImage(img, 0, 0);
  const data = sx.getImageData(0, 0, img.width, img.height).data;
  let minX = img.width;
  let minY = img.height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (data[(y * img.width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) throw new Error('empty render');
  const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.06);
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(img.width - 1, maxX + pad);
  maxY = Math.min(img.height - 1, maxY + pad);
  const size = Math.max(maxX - minX + 1, maxY - minY + 1);
  const out = createCanvas(400, 400);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const scale = 400 / size;
  const dw = (maxX - minX + 1) * scale;
  const dh = (maxY - minY + 1) * scale;
  ctx.drawImage(src, minX, minY, maxX - minX + 1, maxY - minY + 1, (400 - dw) / 2, (400 - dh) / 2, dw, dh);

  const base = createCanvas(400, 400);
  base.getContext('2d').drawImage(out, 0, 0);
  const mask = createCanvas(400, 400);
  const maskCtx = mask.getContext('2d');
  maskCtx.drawImage(base, 0, 0);
  maskCtx.globalCompositeOperation = 'source-in';
  maskCtx.fillStyle = '#111';
  maskCtx.fillRect(0, 0, 400, 400);

  const outlined = createCanvas(400, 400);
  const outlinedCtx = outlined.getContext('2d');
  for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-2, -2], [2, 2], [-2, 2], [2, -2]]) {
    outlinedCtx.drawImage(mask, dx, dy);
  }
  outlinedCtx.drawImage(base, 0, 0);
  fs.writeFileSync(outFile, outlined.toBuffer('image/png'));
}

const pending = processOnly ? [] : selected.filter((item) => force || !fs.existsSync(rawFileFor(item)));
const browser = await launchBrowser();
let rendered = 0;
let failed = 0;

for (let offset = 0; offset < pending.length; offset += batchSize) {
  const chunk = pending.slice(offset, offset + batchSize);
  const page = await browser.newPage({ viewport: { width: 1400, height: 1200 } });
  try {
    await page.goto('https://www.speedcubedb.com/a/Skewb/SarahsAdvanced', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForTimeout(2200);
    for (const item of chunk) {
      try {
        const dataUrl = await page.evaluate(async (caseName) => {
          const row = [...document.querySelectorAll('.singlealgorithm')].find((el) => el.getAttribute('data-alg') === caseName);
          if (!row) return null;
          row.style.display = 'block';
          const details = row.querySelector('.alg-details');
          if (details) details.style.display = 'flex';
          const button = row.querySelector('button[data-showhide]');
          if (button) button.click();
          await new Promise((resolve) => setTimeout(resolve, 700));
          const element = row.querySelector('.cubedb-ftw-');
          if (!element || !element.puzzleRenderer) return null;
          const THREE = await import('https://cdn.jsdelivr.net/npm/three@0.167.0/build/three.module.js');
          const { scene, renderer } = element;
          scene.traverse((object) => {
            if (object.isMesh && object.material) {
              const material = object.material;
              if (material.color) material.emissive = material.color.clone();
              material.emissiveIntensity = 1;
              material.shininess = 0;
              material.specular = new THREE.Color(0x000000);
              material.needsUpdate = true;
            }
          });
          renderer.setSize(800, 800, false);
          renderer.setClearColor(0xffffff, 0);
          scene.background = null;
          const camera = new THREE.OrthographicCamera(-260, 260, 260, -260, 1, 5000);
          camera.position.set(420, 420, 420);
          camera.up.set(0, 1, 0);
          camera.lookAt(0, 0, 0);
          renderer.render(scene, camera);
          return renderer.domElement.toDataURL('image/png');
        }, item.name);
        if (dataUrl) {
          fs.writeFileSync(rawFileFor(item), Buffer.from(dataUrl.split(',')[1], 'base64'));
          rendered++;
          console.log(`[${offset + chunk.indexOf(item) + 1}/${pending.length}] ${item.name}`);
        } else {
          failed++;
          console.error(`[FAIL] ${item.name}: no renderer`);
        }
      } catch (error) {
        failed++;
        console.error(`[FAIL] ${item.name}: ${error.message}`);
      }
    }
  } finally {
    await page.close().catch(() => {});
  }
}

let saved = 0;
for (const item of selected) {
  const rawFile = rawFileFor(item);
  if (!fs.existsSync(rawFile)) continue;
  try {
    await processImage(rawFile, outFileFor(item));
    item.image = { type: 'png', path: path.relative(ROOT, outFileFor(item)).split(path.sep).join('/') };
    saved++;
  } catch (error) {
    failed++;
    console.error(`[PROCESS FAIL] ${item.name}: ${error.message}`);
  }
}

page.statistics = {
  ...(page.statistics || {}),
  cases: cases.length,
  subgroups: page.subgroups.filter((group) => group.cases.length).length,
  algorithms: cases.reduce((sum, item) => sum + (item.standard ? 1 : 0) + item.algorithms.length, 0),
  images: cases.filter((item) => item.image).length,
};
fs.writeFileSync(pageFile, JSON.stringify(page, null, 1));
await browser.close();
console.log(`Rendered ${rendered} new images; saved ${saved}; ${failed} failed.`);
if (failed) process.exitCode = 1;
