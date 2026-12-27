// Buried windows are parked (room.js, setting park-buried-windows),
// whatever buried them. Calculator in the middle, the Popups test window to
// its right, the rest out of the way. Popups Super+dragged over
// Calculator, leaving it 8 px: Calculator is parked, Popups stays where it
// was dropped. Dragged to leave Calculator a 60 px strip: nothing parked.
// Its left edge dragged over Calculator (a resize): Calculator is parked.
// Popups put over Calculator under it, then raised (activated): Calculator
// is parked. Popups moved over Calculator by the app (no grab): parked.
// Popups and Files each over part of Calculator, together all of it:
// parked. Calculator pushed off screen but for 20 px, nothing over it: not
// parked. A tile's preview open over Calculator: not parked. Popups'
// dialog over all of Calculator: not parked. With the
// setting off, raising parks nothing. Needs Calculator, Files and the Popups
// test app open (dev/open.sh gnome-calculator; dev/open.sh nautilus;
// dev/open.sh gjs -m "$PWD/dev/tests/popup-app.js").
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/buried-windows.js)"
const {Gio} = imports.gi;
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const G = await import(`file://${Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').path}/geometry.js`);
const settings = desk._settings;
const parking = desk._parking;
const all = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_window_type() === 0);
const calc = all().find(w => w.get_wm_class() === 'org.gnome.Calculator');
const popups = all().find(w => w.get_title() === 'Popups');
const files = all().find(w => w.get_wm_class() === 'org.gnome.Nautilus');
const room = () => G.rect(global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0));
const frame = w => G.rect(w.get_frame_rect());
const list = r => [r.x, r.y, r.width, r.height].map(Math.round);
const parkedNow = () => all().filter(w => parking.isParked(w)).map(w => w.get_title());
const out = {};

const reset = async () => {
    // Unparked as they were, nothing else parked for them, nor while they
    // are put in place.
    const buried = settings.get_boolean('park-buried-windows');
    settings.set_boolean('park-buried-windows', false);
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
    settings.set_boolean('park-buried-windows', buried);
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

settings.reset('park-buried-windows');
settings.set_boolean('park-left', true);
settings.set_boolean('park-right', true);
const cases = [];
const check = (name, ok) => {
    out[name].ok = ok;
    cases.push(name);
};
// Popups at (x, y) under Calculator, without a grab.
const under = async (x, y) => {
    popups.move_frame(true, x, y);
    calc.activate(global.get_current_time());
    await dev.sleep(1200);
};

await reset();
let c = frame(calc);
await dragPopupsTo(c.x + c.width / 2 - 400, c.y + c.height / 2 - 300);
out.buries = result();
check('buries', out.buries.calcParked && !parking.get(popups));

await reset();
c = frame(calc);
await dragPopupsTo(c.x + 60, c.y);
out.strip = result();
check('strip', !out.strip.calcParked && out.strip.calcShows >= G.minVisible);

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
    check('resize', out.resize.calcParked && frame(popups).x < c.x);
}

await reset();
c = frame(calc);
await under(c.x + c.width / 2 - 400, c.y + c.height / 2 - 300);
{
    const before = parking.isParked(calc);
    popups.activate(global.get_current_time());
    await dev.sleep(1500);
    out.raised = {...result(), before};
    check('raised', !before && out.raised.calcParked && !parking.get(popups));
}

await reset();
c = frame(calc);
popups.move_frame(true, c.x + c.width / 2 - 400, c.y + c.height / 2 - 300);
await dev.sleep(1500);
out.appMoved = result();
check('appMoved', out.appMoved.calcParked);

await reset();
c = frame(calc);
{
    // Popups over the left two thirds, Files over the rest, both on top.
    popups.move_resize_frame(true, c.x - 300, c.y - 20, 300 + Math.round(c.width * 2 / 3), c.height + 40);
    files.move_resize_frame(true, c.x + Math.round(c.width / 2), c.y - 20, 600, c.height + 40);
    files.activate(global.get_current_time());
    popups.activate(global.get_current_time());
    await dev.sleep(1500);
    out.together = {...result(), calcShowsAlone: Math.round(G.visibleSize(frame(calc), [frame(popups)], room()))};
    check('together', out.together.calcParked && out.together.calcShowsAlone >= G.minVisible);
}

await reset();
{
    // Pushed off the left of the screen, nothing over it.
    const r = room();
    calc.move_frame(true, r.x - calc.get_frame_rect().width + 20, r.y + 200);
    calc.activate(global.get_current_time());
    await dev.sleep(1500);
    out.offScreen = {calcParked: parking.isParked(calc), calc: list(frame(calc))};
    check('offScreen', !out.offScreen.calcParked);
}

await reset();
{
    // Files a tile at the left; Calculator where its preview opens.
    const r = room();
    files.move_resize_frame(true, r.x + 200, r.y + 40, 900, 800);
    await dev.sleep(800);
    parking.toParking(files, 0, 0, {center: r.y + 300});
    await dev.sleep(1500);
    const ra = room();
    calc.move_frame(true, ra.x + 40, ra.y + 150);
    calc.activate(global.get_current_time());
    await dev.sleep(800);
    // As from the keyboard: where the pointer is doesn't matter.
    desk._previews._keyboardOpen(files);
    await dev.sleep(1500);
    const preview = parking.get(files)?.preview;
    out.preview = {calcParked: parking.isParked(calc), previewOpen: !!preview,
        calcShows: Math.round(G.visibleSize(frame(calc), preview ? [G.rect(preview)] : [], room()))};
    desk._previews._close(files);
    await dev.sleep(1500);
    out.preview.afterClose = parking.isParked(calc);
    check('preview', out.preview.previewOpen && out.preview.calcShows < G.minVisible && !out.preview.calcParked &&
        !out.preview.afterClose);
}

// Popups' dialog (transient for it) opened and put over all of Calculator:
// not parked, nor when the dialog closes.
// (Detached, so that it moves without its parent.)
const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
const attached = mutter.get_boolean('attach-modal-dialogs');
mutter.set_boolean('attach-modal-dialogs', false);
await reset();
{
    const p = frame(popups);
    await dev.click(p.x + p.width / 4, p.y + p.height / 2);
    await dev.sleep(1500);
    const dialog = global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === 'New Subcollection');
    out.dialog = {open: !!dialog};
    if (dialog) {
        const cf = frame(calc);
        dialog.move_resize_frame(true, cf.x - 10, cf.y - 10, cf.width + 20, cf.height + 20);
        await dev.sleep(1500);
        out.dialog.calcShows = Math.round(G.visibleSize(frame(calc), [frame(dialog)], room()));
        out.dialog.calcParked = parking.isParked(calc);
        dialog.delete(global.get_current_time());
        await dev.sleep(1500);
        out.dialog.afterClose = parking.isParked(calc);
    }
}
mutter.set_boolean('attach-modal-dialogs', attached);
check('dialog', out.dialog.open && out.dialog.calcShows < G.minVisible && !out.dialog.calcParked &&
    !out.dialog.afterClose);

settings.set_boolean('park-buried-windows', false);
await reset();
c = frame(calc);
await under(c.x + c.width / 2 - 400, c.y + c.height / 2 - 300);
popups.activate(global.get_current_time());
await dev.sleep(1500);
out.settingOff = result();
check('settingOff', !out.settingOff.calcParked);
settings.reset('park-buried-windows');

await reset();
out.failed = cases.filter(k => !out[k].ok);
out.passed = `${cases.length - out.failed.length}/${cases.length}`;
return JSON.stringify(out);
