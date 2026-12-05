import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ROOT = process.cwd();
export const CACHE = path.join(ROOT, '.cache');
export const DATA = path.join(ROOT, 'data');
export const IMAGES = path.join(ROOT, 'images');
export const PDFS = path.join(ROOT, 'pdf');

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1));
  fs.renameSync(tmp, file);
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function exists(file) {
  return fs.existsSync(file);
}

export function slugify(value, max = 48) {
  const s = String(value)
    .normalize('NFKD')
    .replace(/[^\w\s.'-]/g, '')
    .replace(/['"]/g, '')
    .trim()
    .replace(/[\s.]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return (s || 'case').slice(0, max);
}

export function sha1(value) {
  return crypto.createHash('sha1').update(value).digest('hex');
}

export function cleanText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

export function num(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 speedcubedb-export/1.0';

export async function fetchText(url, { retries = 4, timeout = 60000, cacheFile = null, refresh = false } = {}) {
  if (cacheFile && !refresh && exists(cacheFile)) {
    return fs.readFileSync(cacheFile, 'utf8');
  }
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const text = await res.text();
      if (cacheFile) {
        ensureDir(path.dirname(cacheFile));
        fs.writeFileSync(cacheFile, text);
      }
      return text;
    } catch (error) {
      clearTimeout(timer);
      lastError = error;
      if (attempt < retries) await sleep(500 * attempt * attempt);
    }
  }
  throw lastError;
}

export async function download(url, file, { retries = 4 } = {}) {
  if (exists(file) && fs.statSync(file).size > 0) return file;
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buffer = Buffer.from(await res.arrayBuffer());
      ensureDir(path.dirname(file));
      fs.writeFileSync(file, buffer);
      return file;
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(500 * attempt * attempt);
    }
  }
  throw lastError;
}

export function relative(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}
