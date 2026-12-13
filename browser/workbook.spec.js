import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const cell = (page, address) => page.locator('[data-cell="' + address + '"]');

async function edit(page, address, input) {
  await cell(page, address).click();
  await page.locator('#formula').fill(input);
  await page.getByRole('button', { name: 'Apply' }).click();
}

test('traces a moving dependency, retains the workbook, and exports both formats', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Greenhouse allocation' })).toBeVisible();
  await expect(cell(page, 'C11')).toHaveText('39');
  await edit(page, 'B11', 'C9');
  await expect(cell(page, 'C11')).toHaveText('49');
  await expect(page.getByRole('status')).toHaveText('Updated B11. 3 formulas evaluated.');
  const report = page.getByRole('table', { name: 'Evaluated formulas' });
  const changed = report.getByRole('row', { name: /^C11 / });
  await expect(changed).toContainText('Added C9');
  await expect(changed).toContainText('Removed B9');
  await changed.getByRole('button', { name: 'C11' }).click();
  const inspector = page.getByRole('complementary', { name: 'Inspect cell' });
  await expect(inspector.getByRole('button', { name: 'C9' })).toBeVisible();
  await expect(inspector.getByRole('button', { name: 'B9' })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('recalculation-desktop.png'), fullPage: true });

  await edit(page, 'B4', '99');
  await expect(cell(page, 'C11')).toHaveText('49');
  await expect(report.getByRole('row', { name: /^C11 / })).toHaveCount(0);

  const jsonPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const json = await jsonPromise;
  const document = JSON.parse(await readFile(await json.path(), 'utf8'));
  expect(document.cells).toContainEqual(['C11', '=INDIRECT(B11)']);
  expect(document.cells).toContainEqual(['B4', '99']);

  const csvPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const csv = await csvPromise;
  const rows = (await readFile(await csv.path(), 'utf8')).split(/\r?\n/);
  expect(rows[10]).toContain('"Selected bench","C9","49"');
  await page.reload();
  await expect(cell(page, 'B4')).toHaveText('99');
  await expect(cell(page, 'C11')).toHaveText('49');
});

test('imports workbook files, fixes a cycle with the keyboard, and stays usable at 390px', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const upload = page.locator('#file');
  const doc = { version: 1, title: 'Cycle lab', cells: [['A1', '=B1'], ['B1', '=A1']] };
  page.once('dialog', dialog => dialog.accept());
  await upload.setInputFiles({ name: 'cycle.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) });
  await expect(page.getByRole('heading', { name: 'Cycle lab' })).toBeVisible();
  await expect(cell(page, 'A1')).toHaveText('#CYCLE!');
  await cell(page, 'A1').focus();
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, 'B1')).toBeFocused();
  await page.keyboard.press('Enter');
  const formula = page.locator('#formula');
  await expect(formula).toBeFocused();
  await formula.fill('9');
  await page.keyboard.press('Enter');
  await expect(cell(page, 'A1')).toHaveText('9');

  await upload.setInputFiles({
    name: 'unsafe.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...doc, cells: [['A129', 'invalid']] })),
  });
  await expect(page.getByRole('status')).toContainText('address');
  await expect(cell(page, 'A1')).toHaveText('9');

  await upload.setInputFiles({
    name: 'legacy.csv', mimeType: 'text/csv', buffer: Buffer.from([0x63, 0x61, 0x66, 0xe9]),
  });
  await expect(page.getByRole('status')).toContainText('valid UTF-8');
  await expect(cell(page, 'A1')).toHaveText('9');

  page.once('dialog', dialog => dialog.dismiss());
  await upload.setInputFiles({
    name: 'replacement.csv', mimeType: 'text/csv', buffer: Buffer.from('Replacement,5'),
  });
  await expect(page.getByRole('heading', { name: 'Cycle lab' })).toBeVisible();

  page.once('dialog', dialog => dialog.accept());
  await upload.setInputFiles({
    name: 'seedlings.csv', mimeType: 'text/csv', buffer: Buffer.from('Variety,Trays\r\n"Basil, Genovese",23\r\n'),
  });
  await expect(page.getByRole('heading', { name: 'seedlings' })).toBeVisible();
  await expect(cell(page, 'A2')).toHaveText('Basil, Genovese');
  await expect(cell(page, 'B2')).toHaveText('23');

  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Load sample' }).click();
  await edit(page, 'B11', 'C9');
  await expect(cell(page, 'C11')).toHaveText('49');
  await cell(page, 'C11').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const report = page.getByRole('region', { name: 'Scrollable recalculation report' });
  expect(await report.evaluate(element => element.scrollWidth)).toBe(await report.evaluate(element => element.clientWidth));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
  await page.screenshot({ path: info.outputPath('recalculation-mobile.png'), fullPage: true });
});

test('a stale tab keeps its edits available for export without replacing the saved workbook', async ({ page, context }) => {
  await page.goto('/');
  const newerTab = await context.newPage();
  await newerTab.goto(page.url());
  await edit(newerTab, 'B4', '99');
  await expect.poll(() => newerTab.evaluate(() => localStorage.getItem('calcweft-sheet-v1'))).toContain('["B4","99"]');
  await edit(page, 'B4', '73');

  await expect(cell(page, 'B4')).toHaveText('73');
  await expect(page.getByRole('status')).toContainText('Another tab saved this workbook');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const copy = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(copy.cells).toContainEqual(['B4', '73']);

  await newerTab.reload();
  await expect(cell(newerTab, 'B4')).toHaveText('99');
});
