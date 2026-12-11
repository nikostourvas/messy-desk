// Lines of tiles keep their places (parking.js arrangeLine, G.stableLine)
// and a full line sends a tile to the opposite edge (_roomyEdge); windows
// pushed out of a new tile strip keep each other in sight
// (KeepInSight.pushed). Parking at the left and right, tiles up to 180 px
// along their edge, the windows portrait-shaped. Two tiles parked apart stay
// where they were put; a third parked between them pushes them apart only
// as needed; when it leaves, the two stay. Then every window parked at the
// left: once the left line is full, they go to the right, and no tile is
// shrunk (six of them). Then three Text Editor windows overlapping at the left, 40 px
// apart, with no tiles: Popups parked at the left pushes them out of its
// strip, and each still shows a strip (or is parked). With
// park-buried-windows off: the setups overlap windows 30 px apart. Needs Files,
// Calculator, Text Editor (several windows) and the Popups test app open.
// Best at SIZE=1280x800.
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/tile-lines.js)"
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const G = await import(`file://${Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').path}/geometry.js`);
const settings = desk._settings;
const parking = desk._parking;
const all = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_window_type() === 0);
const editors = all().filter(w => w.get_wm_class() === 'org.gnome.TextEditor');
const popups = all().find(w => w.get_title() === 'Popups');
const room = () => G.rect(global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0));
const area = () => G.rect(Main.layoutManager.getWorkAreaForMonitor(0));
const shown = w => parking.get(w).shown;
const middle = w => Math.round(shown(w).y + shown(w).height / 2);
const out = {};

const reset = async () => {
    const returning = settings.get_boolean('room-for-returning-windows');
    settings.set_boolean('room-for-returning-windows', false);
    for (const w of all()) {
        parking.get(w) && parking.unpark(w);
        if (w.get_maximize_flags())
            w.unmaximize();
    }
    settings.set_boolean('room-for-returning-windows', returning);
    await dev.sleep(1500);
    const r = room();
    all().forEach((w, i) => w.move_resize_frame(true, r.x + 300 + i * 30, r.y + 20 + i * 10, 450, 650));
    await dev.sleep(1000);
};

settings.set_boolean('park-left', true);
settings.set_boolean('park-right', true);
settings.set_int('tile-length', 180);
settings.set_boolean('park-buried-windows', false);
await reset();
const [a, b, c] = all();
const top = area().y;
parking.toParking(a, 0, 0, {center: top + 150});
await dev.sleep(600);
parking.toParking(b, 0, 0, {center: top + 500});
await dev.sleep(1200);
out.apart = {a: middle(a), b: middle(b), wanted: [top + 150, top + 500]};
out.apart.ok = Math.abs(out.apart.a - (top + 150)) <= 1 && Math.abs(out.apart.b - (top + 500)) <= 1;
parking.toParking(c, 0, 0, {center: top + 330});
await dev.sleep(1200);
const between = [a, c, b].map(w => shown(w));
out.between = {a: middle(a), c: middle(c), b: middle(b)};
out.between.ok = between.every((s, i) => i === 0 || s.y >= between[i - 1].y + between[i - 1].height + G.arrangeGap - 1) &&
    out.between.a <= top + 150 && out.between.b >= top + 500 &&
    out.between.a > top + 150 - 120 && out.between.b < top + 500 + 120;
const settled = {a: middle(a), b: middle(b)};
parking.unpark(c);
await dev.sleep(1500);
out.left = {a: middle(a), b: middle(b)};
out.left.ok = out.left.a === settled.a && out.left.b === settled.b;

// Six windows to the left, one by one (as many as fit at both sides: at
// SIZE=1280x800, three 180 px tiles a column, G.lineGap apart).
await reset();
for (const w of all().slice(0, 6)) {
    parking.toParking(w, 0, 0);
    await dev.sleep(500);
}
await dev.sleep(1000);
const line = edge => parking.line(edge, 0);
const lengths = line(0).map(w => shown(w).height);
out.spill = {
    left: line(0).length, right: line(1).length,
    leftFits: G.lineFits(lengths, area().height, G.lineGap(0)),
    crowded: all().filter(w => parking.isParked(w) && parking.get(w).zoom < parking.get(w).baseZoom - 1e-6).length,
};
out.spill.ok = out.spill.right > 0 && out.spill.leftFits && out.spill.crowded === 0;

// Pushed out of a new strip.
await reset();
{
    const r = room();
    const three = editors.slice(0, 3);
    three.forEach((w, i) => w.move_resize_frame(true, r.x + i * 40, r.y + 300, 360, 300));
    await dev.sleep(500);
    three.forEach(w => w.raise());
    await dev.sleep(500);
    const showing = () => {
        const stack = global.display.sort_windows_by_stacking(three.filter(w => !parking.isParked(w)));
        return stack.map((w, i) => Math.round(G.visibleSize(parking.drawnRect(w),
            stack.slice(i + 1).map(o => parking.drawnRect(o)), room())));
    };
    const before = showing();
    parking.toParking(popups, 0, 0, {center: r.y + 100});
    await dev.sleep(2500);
    out.pushed = {before, after: showing(), parked: three.filter(w => parking.isParked(w)).length,
        frames: three.map(w => [w.get_frame_rect().x, w.get_frame_rect().y])};
    out.pushed.ok = out.pushed.after.every(v => v >= G.minVisible);
}
settings.reset('tile-length');
await reset();
out.passed = ['apart', 'between', 'left', 'spill', 'pushed'].filter(k => out[k].ok).length + '/5';
settings.reset('park-buried-windows');
return JSON.stringify(out);
