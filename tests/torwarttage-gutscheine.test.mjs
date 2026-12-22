import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildKeeperRegistration } from '../supabase/functions/contact-request/torwarttage-registration.mjs';

const fonts = fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url));
const directions = [
  [{ basic: 'reserved' }, 'BASIC', '30. März 2027'],
  [{ top: 'reserved' }, 'TOP', '31. März 2027'],
  [{ basic: 'reserved', top: 'reserved' }, 'BASIC + TOP', '30. & 31. März 2027'],
];

test('the six voucher links open the right single-page A5 PDF with two empty printable name fields', async () => {
  const links = new Set();
  for (const [allocations, level, date] of directions) {
    for (const seasonal of [true, false]) {
      const { confirmation } = buildKeeperRegistration({
        id: 'preview-2027', allocations, recipients: ['verein@example.invalid'], giftVoucher: true,
        firstName: 'Kim', lastName: 'Muster', email: 'kim@example.invalid', phone: '01234',
        childName: 'Mila Muster', birthDate: '2016-02-29',
        message: 'Test\nAuswahl\nBeitrag\nKind: Mila Muster · Geburtsdatum 29.02.2016',
        now: new Date(seasonal ? '2026-12-23T22:59:59Z' : '2026-12-23T23:00:00Z'),
      });
      const link = confirmation.text.split('\n').find(line => line.endsWith('.pdf'));
      assert.ok(link && confirmation.html.includes('href="' + link + '"'));
      links.add(link);
      const path = new URL(link).pathname;
      const data = await readFile(new URL('../public' + path, import.meta.url));
      const task = getDocument({ data: new Uint8Array(data), standardFontDataUrl: fonts });
      try {
        const doc = await task.promise;
        assert.equal(doc.numPages, 1);
        const page = await doc.getPage(1);
        assert.deepEqual(page.view.map(Math.round), [0, 0, 595, 420]);
        const text = (await page.getTextContent()).items.map(item => item.str).join(' ').replace(/\s+/g,' ');
        assert.ok(text.includes('Nordstern Torwarttage 2027') && text.includes(level) && text.includes(date));
        assert.ok(text.includes('09:30 bis 17:00 Uhr'));
        assert.equal(text.includes('Weihnachten!'), seasonal);
        assert.equal(text.includes('GLANZPARADE!'), !seasonal);
        assert.doesNotMatch(text, /Mila|Muster|example\.invalid|2016/);
        const fields = await page.getAnnotations();
        assert.deepEqual(fields.map(f => f.fieldName), ['Für', 'Von']);
        assert.ok(fields.every(f => f.fieldType === 'Tx' && !f.readOnly && f.fieldValue === '' && (f.annotationFlags & 4)));
        assert.equal(await doc.getJSActions(), null);
      } finally {
        await task.destroy();
      }
    }
  }
  assert.equal(links.size, 6);
});
