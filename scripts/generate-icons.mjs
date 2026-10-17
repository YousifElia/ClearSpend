// Renders the app icons from the ClearSpend mark (public/favicon.svg) in your installed Chrome.
// Run after changing the mark: node scripts/generate-icons.mjs
//
//   public/icons/icon-192.png, icon-512.png  rounded tile, transparent corners ("any" purpose)
//   public/icons/maskable-512.png            full-bleed, mark inside the safe zone (Android masks)
//   public/apple-touch-icon.png              180×180 full-bleed (iOS rounds the corners itself)
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const FOREST = '#13321F';
const LIME = '#D4EB65';
const mark = `<path d="M21.5 10.6A7.6 7.6 0 1 0 21.5 21.4" fill="none" stroke="${LIME}" stroke-width="2.8" stroke-linecap="round"/><path d="M14 16h10" fill="none" stroke="${LIME}" stroke-width="2.8" stroke-linecap="round"/>`;

const tile = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="${FOREST}"/>${mark}</svg>`;
const fullBleed = (scale) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${FOREST}"/><g transform="translate(16 16) scale(${scale}) translate(-16.3 -16)">${mark}</g></svg>`;

const icons = [
  { file: 'public/icons/icon-192.png', size: 192, svg: tile },
  { file: 'public/icons/icon-512.png', size: 512, svg: tile },
  { file: 'public/icons/maskable-512.png', size: 512, svg: fullBleed(0.8) },
  { file: 'public/apple-touch-icon.png', size: 180, svg: fullBleed(1) },
];

mkdirSync('public/icons', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const icon of icons) {
  await page.setViewportSize({ width: icon.size, height: icon.size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${icon.svg.replace('<svg ', `<svg width="${icon.size}" height="${icon.size}" `)}</body></html>`);
  await page.screenshot({ path: icon.file, omitBackground: true, clip: { x: 0, y: 0, width: icon.size, height: icon.size } });
  console.log(`wrote ${icon.file}`);
}
await browser.close();
