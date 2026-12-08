// Moving or resizing a window by hand parks the windows it buries (room.js,
// setting room-for-moved-windows), by real drags. Calculator in the middle,
// the Popups test window to its right, the rest out of the way. Popups
// Super+dragged over Calculator, leaving it 8 px: Calculator is parked,
// Popups stays where it was dropped. Dragged to leave Calculator a 60 px
// strip: nothing parked. Its left edge dragged over Calculator (a resize):
// Calculator is parked. Raising Popups over Calculator: nothing parked
// (raising alone doesn't count); then nudging it 12 px: Calculator, already
// buried, is parked. With the setting off,
// nothing parked. Needs Calculator and the Popups test app open
// (dev/open.sh gnome-calculator; dev/open.sh gjs -m "$PWD/dev/tests/popup-app.js").
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/moved-room.js)"
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const G = await import(`file://${Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').path}/geometry.js`);
const settings = desk._settings;
const parking = desk._parking;
const all = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_window_type() === 0);
const calc = all().find(w => w.get_wm_class() === 'org.gnome.Calculator');
const popups = all().find(w => w.get_title() === 'Popups');
const room = () => G.rect(global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0));
const frame = w => G.rect(w.get_frame_rect());
const list = r => [r.x, r.y, r.width, r.height].map(Math.round);
const parkedNow = () => all().filter(w => parking.isParked(w)).map(w => w.get_title());
const out = {};

const reset = async () => {
    // Unparked as they were, nothing else parked for them.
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
    const c = calc.get_frame_rect();
    calc.move_frame(true, r.x + Math.round((r.width - c.width) / 2), r.y + Math.round((r.height - c.height) / 2));
    popups.move_resize_frame(true, r.x + r.width - 840, r.y + 100, 800, 600);
    // The rest small at the bottom left, out of the way.
    all().filter(w => w !== calc && w !== popups).forEach((w, i) =>
        w.move_resize_frame(true, r.x + i * 40, r.y + r.height - 300, 300, 250));
    await dev.sleep(800);
    calc.activate(global.get_current_time());
    popups.activate(global.get_current_time());
    await dev.sleep(500);
};
// Popups Super+dragged by its middle so its top-left lands at (x, y).
const dragPopupsTo = async (x, y) => {
    const p = frame(popups);
    const from = [p.x + p.width / 2, p.y + p.height / 2];
    const to = [from[0] + x - p.x, from[1] + y - p.y];
    await dev.drag([from, [from[0] + 6, from[1] + 4], to], {steps: 30, superKey: true});
    await dev.sleep(1500);
};
const result = () => ({
    popups: list(frame(popups)), calcParked: parking.isParked(calc), parked: parkedNow(),
    calcShows: parking.isParked(calc) ? null : Math.round(G.visibleSize(frame(calc), [frame(popups)], room())),
});

settings.reset('room-for-moved-windows');
settings.set_boolean('park-left', true);
settings.set_boolean('park-right', true);

await reset();
let c = frame(calc);
await dragPopupsTo(c.x + c.width / 2 - 400, c.y + c.height / 2 - 300);
out.buries = result();
out.buries.ok = out.buries.calcParked && !parking.get(popups);

await reset();
c = frame(calc);
await dragPopupsTo(c.x + 60, c.y);
out.strip = result();
out.strip.ok = !out.strip.calcParked && out.strip.calcShows >= G.minVisible;

await reset();
c = frame(calc);
{
    // Resize: Popups beside Calculator, its left edge dragged across it.
    popups.move_resize_frame(true, c.x + c.width + 40, c.y, 800, 600);
    await dev.sleep(800);
    const p = frame(popups);
    await dev.drag([[p.x - 3, p.y + 300], [p.x - 9, p.y + 300], [c.x - 20, p.y + 300]], {steps: 30});
    await dev.sleep(1500);
    out.resize = result();
    out.resize.ok = out.resize.calcParked && frame(popups).x < c.x;
}

await reset();
c = frame(calc);
{
    // Popups put over Calculator without a grab, under it; then raised and
    // nudged.
    popups.move_frame(true, c.x + c.width / 2 - 400, c.y + c.height / 2 - 300);
    calc.activate(global.get_current_time());
    await dev.sleep(800);
    popups.activate(global.get_current_time());
    await dev.sleep(1500);
    const raisedOnly = parking.isParked(calc);
    const p = frame(popups);
    await dragPopupsTo(p.x + 12, p.y);
    out.raised = {...result(), raisedOnly};
    out.raised.ok = !raisedOnly && out.raised.calcParked && !parking.get(popups);
}

settings.set_boolean('room-for-moved-windows', false);
await reset();
c = frame(calc);
await dragPopupsTo(c.x + c.width / 2 - 400, c.y + c.height / 2 - 300);
out.settingOff = result();
out.settingOff.ok = !out.settingOff.calcParked;
settings.reset('room-for-moved-windows');

await reset();
out.passed = ['buries', 'strip', 'resize', 'raised', 'settingOff'].filter(k => out[k].ok).length + '/5';
return JSON.stringify(out);
