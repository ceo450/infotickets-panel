// Dibuja las tarjetas con Chrome (el de los ejecutores de GitHub, /usr/bin/google-chrome) y la fuente Inter de @fontsource.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { htmlTarjeta, FORMATOS } from './tarjetas.mjs';

const require = createRequire(import.meta.url);
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';

function fuentes() {
  const dir = path.dirname(require.resolve('@fontsource/inter/package.json')) + '/files';
  const out = [];
  for (const peso of [500, 600, 700, 800]) {
    out.push({ peso, url: 'file://' + path.join(dir, `inter-latin-ext-${peso}-normal.woff2`) }); // ã, ç, ğ, ı, ł…
    out.push({ peso, url: 'file://' + path.join(dir, `inter-latin-${peso}-normal.woff2`), rango: LATIN });
  }
  return out;
}

export async function abrirDibujo() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tarjeta-'));
  const F = fuentes();
  let n = 0;
  return {
    async dibujar(d, formato) {
      const { w, h } = FORMATOS[formato];
      await page.setViewportSize({ width: w, height: h });
      const f = path.join(tmp, `t${n++ % 4}.html`);
      fs.writeFileSync(f, htmlTarjeta(d, formato, F));
      await page.goto('file://' + f);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForSelector('body[data-listo="1"]');
      return page.screenshot({ type: 'jpeg', quality: 88, clip: { x: 0, y: 0, width: w, height: h } });
    },
    cerrar: () => browser.close(),
  };
}
