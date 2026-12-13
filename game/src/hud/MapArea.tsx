import { useLayoutEffect, useRef } from 'react';
import { bus, EV } from '../game/events';
import { COMPACT, FOLD, MEDIUM, tier } from './tier';
import { CONSOLE } from './console-flag';

// An empty grid cell between the panels. It reports its box so the map fits inside it,
// and passes input through to the canvas underneath. It also reports the open screen the
// grid covers (ILI-1186): below the phone's status line, right of the docked intel stream and above
// the bottom-right panels on a wide screen, above the dock on a phone. At the medium tier the
// panels sit in a rail on the right and the map runs under it (ILI-1213).
export function MapArea() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const stream = document.querySelector('.slot-satcom'); // the left column (COMMS, ILI-1225)
    const bottom = document.querySelector('.slot-bottom'); // the small widgets and TEAM (wide)
    const orion = document.querySelector('.slot-orion'); // ORION-3 down the right (wide)
    const small = document.querySelector('.slot-small'); // the small widgets' line (fold, phone)
    const tabs = document.querySelector('.dock-tabs');
    const widget = document.querySelector('.slot-widget');

    const tiers = [matchMedia(COMPACT), matchMedia(MEDIUM), matchMedia(FOLD)];
    const report = () => {
      const t = tier();
      const { x, y, width, height } = el.getBoundingClientRect();
      // COMMS is a drawer over the map now (ILI-1393): opening it never moves the map.
      const coverLeft = 0;
      // The open map ends at the dock (phone), the small widgets' line (fold, tablet) or the
      // bottom row (wide, ILI-1226).
      const fold = document.querySelector('.hud')?.getAttribute('data-layout') === 'fold';
      const foot = (fold ? bottom : t === 'compact' ? tabs : t === 'medium' ? small : bottom)?.getBoundingClientRect().top;
      // On a phone the small widgets are a row of their own above the map. On a wide screen the
      // mission bar runs across the map's top (ILI-1464): the grid fits below it, so it never
      // covers a marker. On a fold the deadline floats in the map's corner and the grid runs under it.
      const coverTop = t === 'wide' || fold || t === 'compact' ? (widget?.getBoundingClientRect().bottom ?? 0) : 0;
      // The side rail (medium) and ORION-3's column (wide) are columns of their own: the grid
      // stops at their edge.
      const coverRight = fold ? undefined : t === 'medium' ? tabs?.getBoundingClientRect().left : t === 'wide' ? orion?.getBoundingClientRect().left : undefined;
      // On a phone the map takes the screen and a panel slides up over it (ILI-1461): the open map
      // ends at the open panel's top, so ALPHA and the square's details stay above it. Its laid-out
      // top, not its box mid-slide.
      if (t === 'compact') {
        const open = [...document.querySelectorAll<HTMLElement>('.slot-team, .slot-satcom, .slot-orion')].filter((e) => e.offsetHeight > 0 && getComputedStyle(e).display !== 'none');
        const top = Math.min(foot ?? y + height, ...open.map((e) => e.offsetTop - 8));
        bus.emit(EV.mapRect, { x, y, width, height: Math.max(80, top - y), coverLeft, coverTop, coverBottom: top, coverRight, zoomBottom: CONSOLE ? (foot ?? y + height) : undefined }); // ?console: the sheet moves the map, it doesn't shrink its squares (ILI-2386)
        return;
      }
      bus.emit(EV.mapRect, { x, y, width, height, coverLeft, coverTop, coverBottom: foot || undefined, coverRight });
    };
    const ro = new ResizeObserver(report);
    ro.observe(el);
    for (const other of [stream, bottom, orion, small, tabs, widget]) if (other) ro.observe(other);
    tiers.forEach((q) => q.addEventListener('change', report));
    // A phone's panel opening or closing (ILI-1461) changes the open map.
    const hud = el.closest('.hud');
    const mo = new MutationObserver(report);
    if (hud) mo.observe(hud, { attributes: true, attributeFilter: ['data-sheet', 'data-tab', 'data-tier'] });
    report();
    return () => {
      mo.disconnect();
      ro.disconnect();
      tiers.forEach((q) => q.removeEventListener('change', report));
    };
  }, []);
  return <div ref={ref} className="map-area" data-testid="map-area" />;
}
