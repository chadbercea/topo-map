import { expect, test } from '@playwright/test';
import { start } from './helpers';

type Audio = { state: () => string; level: () => string | null; played: () => string[]; voices: () => number };
const audio = <K extends keyof Audio>(page: import('@playwright/test').Page, k: K) => page.evaluate((k) => (window as unknown as { audio: Audio }).audio[k](), k) as Promise<ReturnType<Audio[K]>>;
const fight = { contactId: 'c', eventId: 'e', square: 'F4', enemy: 100, full: 100, units: 5, startedMs: 0 };

// Sound (ILI-2388): silent until the first tap, as browsers require; then cues and the track.
test('sound opens on the first tap and a picked square is heard', async ({ page }) => {
  await start(page, '?debug');
  expect(await audio(page, 'state')).toBe('locked');
  await page.mouse.click(5, 5); // any tap opens it
  await expect.poll(() => audio(page, 'state')).toBe('running');
  await page.evaluate(() => window.game.selectSquare('F4'));
  await expect.poll(() => audio(page, 'played')).toContain('map.select');
  expect(await audio(page, 'voices')).toBeLessThanOrEqual(12);
});

// The track (ILI-2397): the same music at three levels, and the game says which.
test('the music goes to combat with a fight, and holds before it comes down', async ({ page }) => {
  await start(page, '?debug');
  await page.mouse.click(5, 5); // any tap opens it
  await expect.poll(() => audio(page, 'level')).not.toBeNull();
  await page.evaluate((fight) => {
    const s = window.game.get();
    window.game.set({ ...s, team: { ...s.team, fight } });
  }, fight);
  await expect.poll(() => audio(page, 'level')).toBe('combat');
  expect(await audio(page, 'played')).toContain('team.contact');
  await page.evaluate(() => {
    const s = window.game.get();
    window.game.set({ ...s, team: { ...s.team, fight: null } });
  });
  await page.waitForTimeout(1000);
  expect(await audio(page, 'level')).toBe('combat'); // no flicker: it stays up for a few seconds
  await expect.poll(() => audio(page, 'level'), { timeout: 10_000 }).not.toBe('combat');
});

// The pause menu's sound switch and volume (ILI-2391), kept across a reload.
test('sound can be turned off in the pause menu, and stays off', async ({ page }) => {
  await start(page, '?debug');
  await page.evaluate(() => window.game.pause());
  const toggle = page.getByTestId('sound-toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  for (const id of ['sound-toggle', 'sound-volume']) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('sound-volume')).toBeDisabled();
  await page.reload();
  await page.getByTestId('team-panel').waitFor({ state: 'attached' });
  expect(await page.evaluate(() => window.game.get().settings.sound)).toBe(false);
});
