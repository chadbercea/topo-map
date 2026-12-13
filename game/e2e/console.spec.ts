import { expect, test } from '@playwright/test';
import { start, untilOnStation } from './helpers';

// ?console (ILI-2386): a square's actions in one fixed place, ORION-3's panel.
test('a picked square opens the console, not a menu on the map', async ({ page }) => {
  await start(page, '?debug&console');
  await page.evaluate(() => window.game.selectSquare('F4'));
  const console_ = page.getByTestId('console');
  await expect(console_).toBeVisible();
  await expect(console_).toHaveAttribute('data-square', 'F4');
  await expect(page.getByTestId('square-anchor')).toHaveCount(0);
  // The same five slots, in the same order, whatever the square.
  await expect(console_.locator('.cs-slots button b')).toHaveText(['ORION-3', 'Analyze', 'Signal', 'Strike', 'ALPHA']);
  // A slot that can't be used stays, and says why when opened.
  await page.getByTestId('slot-strike').click();
  await expect(page.getByTestId('console-why')).toContainText('No target on F4');
});

test('the slots walk the square from move to analyze', async ({ page }) => {
  await start(page, '?debug&console');
  await page.evaluate(() => window.game.selectSquare('F4'));
  await expect(page.getByTestId('slot-orion')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('slot-analyze')).toHaveAttribute('data-tone', 'off');
  await page.getByTestId('console-move').click();
  await untilOnStation(page);
  await expect(page.getByTestId('slot-orion')).toHaveAttribute('data-tone', 'on');
  await expect(page.getByTestId('slot-analyze')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('console-analyze').click();
  await expect(page.getByTestId('slot-analyze')).not.toHaveAttribute('data-tone', 'lit');
});

test('console controls are at least 44 px', async ({ page }) => {
  await start(page, '?debug&console');
  await page.evaluate(() => window.game.selectSquare('F4'));
  await expect(page.getByTestId('console-move')).toBeVisible();
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.cs-slots button, .cs-detail button')].map((b) => b.getBoundingClientRect()).filter((r) => r.width && (r.height < 44 || r.width < 44)).length,
  );
  expect(small).toBe(0);
});
