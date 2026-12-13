import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createGame } from './game/createGame';
import { Hud } from './hud/Hud';
import { loadSettings, saveSettings } from './hud/settings';
import { game } from './sim/store';
import { intro } from './hud/intro';
import { clearOldSaves, opening } from './hud/ledger';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/fira-mono/400.css'; // ORION-3's picture overlay (ILI-1504)
import '@fontsource/fira-mono/500.css';
import './styles.css';
import { startPwa } from './pwa';
import { startAudio } from './audio';

// Phaser and React each own one layer. The game is created once, outside React,
// so StrictMode's double mount never spins up a second canvas.
// ?minutes=8 tunes the mission length (GDD: tune by feel; ten minutes by default since ILI-1251).
const minutes = Number(new URLSearchParams(location.search).get('minutes'));
if (minutes > 0) game.setMissionLength(minutes);
// ?seed=42 plays the mission on another seed; the same seed replays it exactly (ILI-1454).
const seed = new URLSearchParams(location.search).get('seed');
if (seed && Number.isFinite(Number(seed))) game.setSeed(Number(seed));

const saved = loadSettings();
if (saved) game.setSettings(saved);
let settings = game.get().settings;
game.subscribe(() => {
  if (game.get().settings !== settings) saveSettings((settings = game.get().settings));
});

// Castle House's terminal idles, the clock held, until HQ logs in (ILI-1280).
if (navigator.webdriver) document.documentElement.dataset.automated = '';
// Under test automation ALPHA's intel gauge is pinned full, so a test of something else isn't
// a test of keeping the team fed; ?gauge plays it for real (ILI-1314).
if (navigator.webdriver && !new URLSearchParams(location.search).has('gauge')) game.setWalkFree(true);
// Every mission opens on $10M with everything on call; nothing carries over (ILI-1405).
clearOldSaves();
game.setOpening(...opening());
intro.idle();
startPwa(); // installable and offline (ILI-1335)
// The game's sound (ILI-2388): it opens on the first tap. ?debug puts it, and an offline render, on window.
const audio = startAudio();
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { audio, renderAudioDemo: (what?: 'track' | 'cues') => import('./audio/demo').then((m) => m.renderDemo(what)) });

const phaser = createGame(document.getElementById('game')!);

createRoot(document.getElementById('hud')!).render(
  <StrictMode>
    <Hud />
  </StrictMode>,
);

if (import.meta.hot) import.meta.hot.dispose(() => phaser.destroy(true));
