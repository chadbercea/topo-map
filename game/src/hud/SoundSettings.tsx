import { game, useGame } from '../sim/store';

// Sound, in the pause menu (ILI-2391): on or off, and how loud. Both apply at once and are kept
// with the other settings.
export function SoundSettings() {
  const sound = useGame((s) => s.settings.sound);
  const volume = useGame((s) => s.settings.volume);
  return (
    <div className="views sound" role="group" aria-label="Sound" data-testid="sound-settings">
      <button aria-pressed={sound} onClick={() => game.setSettings({ sound: !sound })} data-testid="sound-toggle">
        Sound {sound ? 'on' : 'off'}
      </button>
      <label className="sound-volume">
        <span>Volume</span>
        <input type="range" min={0} max={1} step={0.05} value={volume} disabled={!sound} onChange={(e) => game.setSettings({ volume: Number(e.target.value) })} aria-label="Volume" data-testid="sound-volume" />
      </label>
    </div>
  );
}
