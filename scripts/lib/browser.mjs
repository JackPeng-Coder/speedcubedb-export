import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

function findExecutable() {
  if (process.env.SCDB_CHROMIUM) return process.env.SCDB_CHROMIUM;
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [];
  for (const base of [
    path.join(local, 'ms-playwright'),
    path.join(process.env.HOME || '', '.cache', 'ms-playwright'),
    path.join(process.env.USERPROFILE || '', 'AppData', 'Local', 'ms-playwright'),
  ]) {
    try {
      for (const entry of fs.readdirSync(base)) {
        if (!entry.startsWith('chromium-')) continue;
        for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
          const candidate = path.join(base, entry, rel);
          if (fs.existsSync(candidate)) candidates.push(candidate);
        }
      }
    } catch { /* ignore */ }
  }
  const stable = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const candidate of stable) if (fs.existsSync(candidate)) candidates.push(candidate);
  return candidates[0] || null;
}

export async function launchBrowser() {
  const executablePath = findExecutable();
  const options = { headless: true, args: ['--disable-dev-shm-usage', '--no-sandbox'] };
  if (executablePath) options.executablePath = executablePath;
  try {
    return await chromium.launch(options);
  } catch (error) {
    if (executablePath) throw error;
    throw new Error('No Chromium executable found. Run `npx playwright install chromium` first.');
  }
}

export async function openPage(browser, { width = 1500, height = 1200 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  return { context, page };
}
