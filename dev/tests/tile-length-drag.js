// Dragging into the edge zone shrinks a window to the size of its tile there
// (tile-length, see drag.js), so dropping it doesn't shrink it again:
// Calculator (taller than wide) Super+dragged to the left edge, with
// stashing on and off there, is drawn at its tile's size before the release
// and parks at it. Needs Calculator open (dev/open.sh gnome-calculator).
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/tile-length-drag.js)"
const {Meta} = imports.gi;
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const settings = desk._settings;
const calc = global.get_window_actors().map(a => a.meta_window).find(w => w.get_wm_class() === 'org.gnome.Calculator');
const size = r => r && [Math.round(r.width), Math.round(r.height)];
for (const key of ['tile-length', 'zone-percent', 'glance-zone-percent', 'glance-smallest-percent'])
    settings.reset(key);
settings.set_boolean('park-left', true);
const out = {frame: size(calc.get_frame_rect())};
for (const stash of [true, false]) {
    settings.set_boolean('stash-left', stash);
    desk._parking.get(calc) && desk._parking.unpark(calc);
    await dev.sleep(1200);
    calc.move_frame(true, 700, 200);
    calc.activate(global.get_current_time());
    await dev.sleep(500);
    const f = calc.get_frame_rect();
    const grab = [f.x + f.width / 2, f.y + f.height / 2];
    await dev.drag([grab, [grab[0] - 6, grab[1]], [2, grab[1]]], {steps: 40, superKey: true, release: false});
    const drawn = size(desk._drag._drag?.drawn);
    dev.release();
    dev.key(imports.gi.Clutter.KEY_Super_L, false);
    await dev.sleep(1200);
    out[stash ? 'stashOn' : 'stashOff'] = {drawnBeforeRelease: drawn, tile: size(desk._parking.get(calc)?.shown),
        parked: desk._parking.isParked(calc)};
}
desk._parking.unpark(calc);
settings.set_boolean('stash-left', true);
await dev.sleep(1200);
return JSON.stringify(out);
