// Windows coming back from parking make room (room.js, setting
// room-for-returning-windows). Calculator in the middle, the other windows
// out of the way. Unparking the Popups test window, parked from right over
// Calculator: it comes back at the nearest place that leaves Calculator
// well in sight; with the setting off, exactly where it was. Popups as large
// as the work area allows: no free spot, so Calculator is parked (and
// Popups kept out of its tile strip). Bringing
// back after a maximize: a small Text Editor window, parked by maximizing
// Files, comes back under Calculator, unparked meanwhile and put over its
// place: it moves to where it shows well; with the setting off, exactly
// where it was. With park-buried-windows off: the setups leave windows
// buried. Needs Files, Calculator, Text Editor and the Popups test app
// open (dev/open.sh nautilus, gnome-calculator, gnome-text-editor;
// dev/open.sh gjs -m "$PWD/dev/tests/popup-app.js").
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/returning-room.js)"
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const G = await import(`file://${Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').path}/geometry.js`);
const settings = desk._settings;
const parking = desk._parking;
const all = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_window_type() === 0);
const files = all().find(w => w.get_wm_class() === 'org.gnome.Nautilus');
const calc = all().find(w => w.get_wm_class() === 'org.gnome.Calculator');
const editor = all().find(w => w.get_wm_class() === 'org.gnome.TextEditor');
const popups = all().find(w => w.get_title() === 'Popups');
const room = () => G.rect(global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0));
const frame = w => G.rect(w.get_frame_rect());
const list = r => [r.x, r.y, r.width, r.height].map(Math.round);
const shows = (w, over) => Math.round(G.visibleSize(frame(w), over.map(frame), room()));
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
    // The rest at the right, out of the way.
    all().filter(w => w !== calc).forEach((w, i) =>
        w.move_resize_frame(true, r.x + r.width - 300, r.y + i * 40, 300, 250));
    await dev.sleep(800);
    calc.activate(global.get_current_time());
    await dev.sleep(300);
};

// Popups over Calculator, parked, then unparked.
const unparkOver = async size => {
    await reset();
    const c = frame(calc);
    popups.move_resize_frame(true, c.x + c.width / 2 - size.width / 2, c.y + c.height / 2 - size.height / 2,
        size.width, size.height);
    popups.activate(global.get_current_time());
    await dev.sleep(800);
    const origin = frame(popups);
    const covered = shows(calc, [popups]);
    parking.toParking(popups, 1 /* RIGHT */, 0);
    await dev.sleep(1500);
    parking.unpark(popups);
    await dev.sleep(2000);
    const result = {
        origin: list(origin), coveredBefore: covered, popups: list(frame(popups)),
        calcShows: parking.isParked(calc) ? 'parked' : shows(calc, [popups]),
        popupsParked: parking.isParked(popups),
    };
    result.atOrigin = G.near(frame(popups).x, origin.x) && G.near(frame(popups).y, origin.y);
    return result;
};

settings.reset('room-for-returning-windows');
settings.reset('maximize-parks');
settings.set_boolean('park-buried-windows', false);
settings.set_boolean('park-left', true);
settings.set_boolean('park-right', true);
out.unpark = await unparkOver({width: 800, height: 600});
out.unpark.ok = !out.unpark.atOrigin && out.unpark.calcShows >= G.wellVisible;
settings.set_boolean('room-for-returning-windows', false);
out.unparkOff = await unparkOver({width: 800, height: 600});
out.unparkOff.ok = out.unparkOff.atOrigin && out.unparkOff.calcShows < G.minVisible;
settings.reset('room-for-returning-windows');
{
    const r = room();
    out.noSpot = await unparkOver({width: r.width - 20, height: r.height - 20});
    // Calculator's tile strip then narrows the work area: Popups is kept
    // out of it, so not quite where it was.
    await dev.sleep(1500);
    out.noSpot.room = list(room());
    out.noSpot.tiles = all().filter(w => parking.isParked(w)).map(w => `${w.get_title()}@${parking.get(w).edge}`);
    out.noSpot.ok = !out.noSpot.popupsParked && out.noSpot.calcShows === 'parked';
}

// Bringing back after a maximize.
const bringBackUnder = async () => {
    await reset();
    const c = frame(calc);
    // The editor small, to the left of Calculator.
    editor.move_resize_frame(true, c.x - 700, c.y + 100, 400, 400);
    await dev.sleep(800);
    const place = frame(editor);
    files.activate(global.get_current_time());
    await dev.sleep(300);
    files.maximize();
    await dev.sleep(2500);
    const parkedBy = {editor: parking.isParked(editor), calc: parking.isParked(calc)};
    // Calculator unparked by hand and put over the editor's place.
    parking.unpark(calc);
    await dev.sleep(1500);
    calc.move_frame(true, place.x + 20, place.y - 100);
    await dev.sleep(800);
    files.unmaximize();
    await dev.sleep(2500);
    return {
        parkedBy, place: list(place), editor: list(frame(editor)), editorParked: parking.isParked(editor),
        editorShows: shows(editor, [calc]), calcShows: shows(calc, []),
        atPlace: G.near(frame(editor).x, place.x) && G.near(frame(editor).y, place.y),
    };
};
out.bringBack = await bringBackUnder();
out.bringBack.ok = out.bringBack.parkedBy.editor && !out.bringBack.editorParked && !out.bringBack.atPlace &&
    out.bringBack.editorShows >= G.wellVisible;
settings.set_boolean('room-for-returning-windows', false);
out.bringBackOff = await bringBackUnder();
out.bringBackOff.ok = out.bringBackOff.atPlace && out.bringBackOff.editorShows < G.minVisible;
settings.reset('room-for-returning-windows');
await reset();
settings.reset('park-buried-windows');
out.passed = ['unpark', 'unparkOff', 'noSpot', 'bringBack', 'bringBackOff'].filter(k => out[k].ok).length + '/5';
return JSON.stringify(out);
