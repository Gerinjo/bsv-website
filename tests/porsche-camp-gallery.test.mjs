import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import sharp from 'sharp';

const pageSource = readFileSync(new URL('../src/pages/erlebnis/porsche-maedchenfussballcamp.astro', import.meta.url), 'utf8');
const imageDirectory = new URL('../public/images/events/porsche-maedchenfussballcamp/2024/', import.meta.url);
const images = readdirSync(imageDirectory).filter((name) => name.endsWith('.webp')).sort();

test('Porsche camp gallery offers 2026 first and keeps 2024 and 2023 tabs', () => {
  assert.match(pageSource, /year: '2026'[\s\S]*year: '2024'/);
  assert.match(pageSource, /year: '2024'/);
  assert.match(pageSource, /year: '2023'/);
  assert.match(pageSource, /role="tablist" aria-label="Campjahr auswählen"/);
  assert.match(pageSource, /data-porsche-gallery-panel/);
});

test('all five optimized 2024 camp images are included', () => {
  assert.equal(images.length, 5);
  for (const image of images) {
    const bytes = readFileSync(new URL(image, imageDirectory));
    assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP');
    assert.ok(statSync(new URL(image, imageDirectory)).size < 500_000, `${image} ist größer als 500 KB`);
    assert.match(pageSource, new RegExp(image.replaceAll('.', '\\.')));
  }
});

test('gallery lightbox supports buttons and keyboard arrow navigation', () => {
  assert.match(pageSource, /aria-label="Vorheriges Bild"/);
  assert.match(pageSource, /aria-label="Nächstes Bild"/);
  assert.match(pageSource, /event\.key === 'ArrowLeft'/);
  assert.match(pageSource, /event\.key === 'ArrowRight'/);
  assert.match(pageSource, /showLightboxImage\(activeIndex - 1\)/);
  assert.match(pageSource, /showLightboxImage\(activeIndex \+ 1\)/);
});

test('every 2026 camp photo has a web version without location or camera data', async () => {
  const directory = new URL('../public/images/events/porsche-maedchenfussballcamp/2026/', import.meta.url);
  const files = readdirSync(directory).sort();
  const captions = [...pageSource.matchAll(/campPhoto\('([^']+\.webp)', '([^']+)'/g)];
  assert.equal(files.length, 11);
  assert.deepEqual(captions.map(([, file]) => file).sort(), files);
  assert.equal(new Set(captions.map(([, , caption]) => caption)).size, files.length);
  for (const file of files) {
    const bytes = readFileSync(new URL(file, directory));
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.exif, undefined);
    assert.ok(meta.width <= 1600 && meta.height <= 1600 && bytes.length < 500_000, file);
  }
});

test('the 2027 camp uses the public Kickers event and identifies the member rate', () => {
  const data = readFileSync(new URL('../src/data/erlebnis.ts', import.meta.url), 'utf8');
  assert.match(data, /02\.11\.2027 – 04\.11\.2027/);
  assert.match(pageSource, /events\/1278-herbstcamp-m-dchen-bsv-nordstern-radolfzell-halle\//);
  assert.match(pageSource, /28\.10\.2027 · 09:30 Uhr/);
  assert.match(pageSource, /199,00 €.*regulär/);
  assert.match(pageSource, /189,05 €.*Räuberle Club/);
  assert.doesNotMatch(pageSource, /767-herbstcamp|\.10\.2026|Herbstferien 2026/);
});

test('the BSV Christmas offer ends after 31 December in Germany', () => {
  assert.match(pageSource, /Markolfhalle in Markelfingen/);
  assert.match(pageSource, /31\. Dezember 2026[\s\S]*BSV Nordstern eine Freikarte für den Erlebnispark Tripsdrill/);
  const cutoff = Date.parse(pageSource.match(/offerEndsAt = Date\.parse\('([^']+)'\)/)[1]);
  assert.equal(cutoff, Date.UTC(2026, 11, 31, 23));
  assert.match(pageSource, /Date\.now\(\) < offerEndsAt/);
});
