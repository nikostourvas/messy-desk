// A dragged window is painted where the pointer has it (drag.js): each
// frame, as it is about to be painted, drawing it afresh would change
// nothing (off: by how much it would, in px, the median over the frames). A regular
// window, moved in the open and shrinking toward the left edge; a tile and
// a stash dragged from there to the middle, the point grabbed under the
// pointer at full size, growing to it without a jump. Needs Files open
// (dev/open.sh nautilus).
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/drag-smooth.js)"
const {Clutter, GLib} = imports.gi;
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const parking = desk._parking;
const settings = desk._settings;
const w = global.get_window_actors().map(a => a.meta_window).find(x => x.get_wm_class() === 'org.gnome.Nautilus');
const actor = w.get_compositor_private();
const ms = () => GLib.get_monotonic_time() / 1000;
const quiet = ['park-buried-windows', 'room-for-returning-windows', 'room-for-new-windows'];
for (const key of quiet)
    settings.set_boolean(key, false);
for (const key of ['park-left', 'stash-left'])
    settings.set_boolean(key, true);
Main.overview.hide();
if (w.get_maximize_flags())
    w.unmaximize();
await dev.sleep(500);
const area = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0);

// Its frame's left and top as drawn, and scale.
const drawn = () => {
    const f = w.get_frame_rect(), b = w.get_buffer_rect();
    const [tx, ty] = actor.get_translation();
    return {x: actor.x + tx + (f.x - b.x) * actor.scale_x, y: actor.y + ty + (f.y - b.y) * actor.scale_x,
        width: f.width * actor.scale_x, scale: actor.scale_x};
};
const median = a => [...a].sort((p, q) => p - q)[a.length >> 1];
// Super+dragged from `from` by (dx, dy) in `time` ms, moving about every 4 ms.
const drag = async (from, dx, dy, time) => {
    const frames = [];
    const paint = global.stage.connect('before-paint', () => {
        const d = desk._drag._drag;
        if (!d?.started)
            return;
        const is = drawn();
        desk._drag._step();
        const should = drawn();
        frames.push({...is, off: Math.hypot(should.x - is.x, should.y - is.y),
            grabbed: is.x + is.width * from.gx - global.get_pointer()[0]});
    });
    dev.key(Clutter.KEY_Super_L, true);
    dev.move(from.x, from.y);
    await dev.sleep(60);
    dev.press();
    await dev.sleep(60);
    const start = ms();
    for (let t = 0; t < time; t = ms() - start) {
        dev.move(from.x + dx * t / time, from.y + dy * t / time);
        await dev.sleep(4);
    }
    global.stage.disconnect(paint);
    dev.release();
    dev.key(Clutter.KEY_Super_L, false);
    await dev.sleep(900);
    const full = frames.filter(f => f.scale === 1);
    return {frames: frames.length, off: +median(frames.map(f => f.off)).toFixed(2),
        // The point grabbed from the pointer, at full size.
        grabbed: full.length ? +median(full.map(f => Math.abs(f.grabbed))).toFixed(2) : null,
        jump: +Math.max(...frames.slice(1).map((f, i) => Math.abs(f.scale - frames[i].scale))).toFixed(2),
        scales: [frames[0].scale, frames.at(-1).scale].map(s => +s.toFixed(2))};
};
const place = async () => {
    parking.get(w) && parking.unpark(w);
    await dev.sleep(700);
    w.move_resize_frame(true, area.x + 700, area.y + 200, 800, 500);
    await dev.sleep(700);
};
const middle = (r, gx = 0.5) => ({x: r.x + r.width * gx, y: r.y + r.height / 2, gx});

const out = {};
await place();
out.regular = await drag(middle(w.get_frame_rect()), 700, 100, 700);
out.regular.ok = out.regular.off < 0.5 && out.regular.grabbed <= 1 && out.regular.jump === 0;
await place();
out.shrinking = await drag(middle(w.get_frame_rect(), 0.1), area.x + 60 - (area.x + 780), 60, 900);
out.shrinking.ok = out.shrinking.off < 0.5 && out.shrinking.scales[1] < 0.9;
await place();
parking.toParking(w, 0, 0, {center: 400});
await dev.sleep(900);
out.tile = await drag(middle(parking.get(w).shown), 1300, 100, 1100);
out.tile.ok = out.tile.off < 0.5 && out.tile.grabbed <= 1 && out.tile.jump < 0.3 && out.tile.scales[1] === 1;
await place();
parking.stash(w, {x: area.x, y: area.y + 200, width: 360, height: 225}, {width: 800, height: 500}, 0, 0, null);
await dev.sleep(500);
out.stash = await drag(middle(parking.get(w).shown), 1300, 100, 1100);
out.stash.ok = out.stash.off < 0.5 && out.stash.grabbed <= 1 && out.stash.jump < 0.2 && out.stash.scales[1] === 1;
parking.get(w) && parking.unpark(w);
for (const key of quiet)
    settings.reset(key);
const cases = ['regular', 'shrinking', 'tile', 'stash'];
out.failed = cases.filter(k => !out[k].ok);
out.passed = `${cases.length - out.failed.length}/${cases.length}`;
return JSON.stringify(out);
