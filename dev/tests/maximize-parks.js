// Maximizing parks the others (maximize.js), and unmaximizing brings them
// back. With Files, Calculator and Text Editor (and any drafts it restored)
// on screen, one Text Editor window already a tile and Calculator a stash:
// Super+Up on Files (or, if the session doesn't take the synthetic key,
// maximize()) parks the rest, Files then filling the work area beside the
// tiles. One of them is unparked by hand meanwhile. Unmaximizing Files
// brings back the others it parked, where they were (Calculator a stash
// again), and leaves the tile from before and the one unparked by hand
// as they are. A window kept on top stays; minimizing a maximized window
// brings the others back too, and so does closing it. Undoing a
// Super+double-click on the desktop that had unmaximized Files maximizes
// it again without parking anything. With the setting off, maximizing
// parks nothing. Needs Files, Calculator and Text Editor open (dev/open.sh
// nautilus, gnome-calculator, gnome-text-editor), and the Popups test app
// for the closing (dev/open.sh gjs -m "$PWD/dev/tests/popup-app.js").
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/maximize-parks.js)"
const {Clutter} = imports.gi;
const glance = Main.extensionManager.lookup('glance-gnome@nikostourvas.github.io').stateObj;
const settings = glance._settings;
const parking = glance._parking;
const all = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_window_type() === 0);
const files = all().find(w => w.get_wm_class() === 'org.gnome.Nautilus');
const calc = all().find(w => w.get_wm_class() === 'org.gnome.Calculator');
const editors = all().filter(w => w.get_wm_class() === 'org.gnome.TextEditor');
const others = () => all().filter(w => w !== files && w.get_title() !== 'Popups');
const frame = w => { const r = w.get_frame_rect(); return [r.x, r.y, r.width, r.height]; };
const name = w => w === calc ? 'calc' : w === files ? 'files' : `editor${editors.indexOf(w)}`;
const states = () => Object.fromEntries(others().map(w => [name(w),
    parking.isParked(w) ? 'tile' : parking.isStashed(w) ? 'stash' : 'window']));
const out = {};
const reset = async () => {
    for (const w of all()) {
        parking.get(w) && parking.unpark(w);
        if (w.get_maximize_flags())
            w.unmaximize();
    }
    await dev.sleep(1500);
    all().forEach((w, i) => w.move_frame(true, 300 + i * 120, 120 + i * 60));
    await dev.sleep(600);
};
const maximizeFiles = async () => {
    files.activate(global.get_current_time());
    await dev.sleep(300);
    dev.key(Clutter.KEY_Super_L, true);
    dev.key(Clutter.KEY_Up, true);
    dev.key(Clutter.KEY_Up, false);
    dev.key(Clutter.KEY_Super_L, false);
    await dev.sleep(2000);
    // GNOME 50's headless session may not take the synthetic Super+Up.
    out.viaKey ??= files.get_maximize_flags() !== 0;
    if (!files.get_maximize_flags() && !out.viaKey) {
        files.maximize();
        await dev.sleep(2000);
    }
};
settings.reset('maximize-parks');
settings.set_boolean('park-left', true);
settings.set_boolean('park-right', true);
dev.move(20, 600);
await reset();

// A tile and a stash from before; the frames of the rest.
parking.toParking(editors[0], 0 /* LEFT */, 0);
const c = calc.get_frame_rect();
parking.park(calc, {x: 1700, y: 300, width: c.width * 0.6, height: c.height * 0.6},
    {width: c.width, height: c.height}, 0, {edge: 1 /* RIGHT */, origin: frame(calc), stash: true});
await dev.sleep(1500);
const before = Object.fromEntries(others().filter(w => !parking.get(w)).map(w => [name(w), frame(w)]));
const stashBefore = parking.get(calc).shown;
out.before = states();
await maximizeFiles();
out.maximized = {files: frame(files), maximized: files.get_maximize_flags(), states: states()};
// One of them unparked by hand.
const byHand = editors.find(w => w !== editors[0] && parking.isParked(w));
if (byHand) {
    parking.unpark(byHand);
    await dev.sleep(1500);
}
files.unmaximize();
await dev.sleep(2000);
const stash = parking.get(calc)?.shown;
out.unmaximized = {
    states: states(),
    byHand: byHand && name(byHand),
    backWhereTheyWere: Object.fromEntries(Object.entries(before).map(([n, f]) => {
        const w = others().find(o => name(o) === n);
        return [n, frame(w).every((v, i) => Math.abs(v - f[i]) <= 2)];
    })),
    stashAsBefore: !!stash && Math.abs(stash.x - stashBefore.x) <= 2 && Math.abs(stash.width - stashBefore.width) <= 2,
};

// Kept on top: stays; minimizing the maximized window brings them back.
await reset();
calc.make_above();
await maximizeFiles();
out.onTop = states();
calc.unmake_above();
files.minimize();
await dev.sleep(2000);
out.minimizedMaximized = {files: parking.isParked(files), states: states()};

// Closing the maximized window brings them back too (Popups, if open).
const popups = all().find(w => w.get_title() === 'Popups');
if (popups) {
    await reset();
    popups.activate(global.get_current_time());
    popups.maximize();
    await dev.sleep(2000);
    out.popupsMaximized = states();
    popups.delete(global.get_current_time());
    await dev.sleep(2000);
    out.popupsClosed = states();
}

// Undo of a desktop declutter maximizes Files again: nothing more parks.
// (Files maximized with the setting off, so the others stay.)
await reset();
settings.set_boolean('maximize-parks', false);
files.maximize();
await dev.sleep(1500);
settings.reset('maximize-parks');
glance._declutter._toggle(null, 20, 600);
await dev.sleep(2000);
out.decluttered = {filesMaximized: files.get_maximize_flags(), held: others().filter(w => parking.get(w)).length};
glance._declutter._toggle(null, 20, 600);
await dev.sleep(2000);
out.undone = {filesMaximized: files.get_maximize_flags(), states: states()};

// The setting off.
await reset();
settings.set_boolean('maximize-parks', false);
await maximizeFiles();
out.settingOff = {maximized: files.get_maximize_flags(), states: states()};
settings.reset('maximize-parks');
await reset();
return JSON.stringify(out);
