// ?console (ILI-2386): a square's actions in one fixed place, ORION-3's panel, instead of the
// menus that float over the map. A prototype beside the game as it is: without the flag nothing changes.
export const CONSOLE = new URLSearchParams(location.search).has('console');
