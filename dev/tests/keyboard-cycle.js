// Previewing the tiles in turn from the keyboard (previews.js), by
// synthetic keys. Three tiles: two at the left, one at the right;
// Calculator focused, the pointer away from them. Super+G previews the top
// left tile; G again (Super held) the next, Left back, G twice on to the
// right one; letting go of Super focuses it, its preview staying open as
// the pointer moves; focusing Calculator closes it. Super+G then Esc closes
// the preview and focuses Calculator again. Super+G then Enter unparks the
// window. Super+Shift+G previews the last tile. Needs Calculator, Files,
// Text Editor and the Popups test app open.
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/keyboard-cycle.js)"
const {Clutter} = imports.gi;
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const settings = desk._settings;
const parking = desk._parking;
const previews = desk._previews;
const all = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_window_type() === 0);
const calc = all().find(w => w.get_wm_class() === 'org.gnome.Calculator');
const room = () => global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0);
const name = w => w?.get_title()?.slice(0, 12) ?? null;
const state = () => ({
    preview: name(previews._current()), keyboard: name(previews._keyboard?.window), grab: !!previews._grab,
    focus: name(global.display.focus_window),
});
const tap = async (key, ms = 150) => {
    dev.key(key, true);
    dev.key(key, false);
    await dev.sleep(ms);
};
const out = {};

settings.reset('cycle-tiles');
settings.reset('cycle-tiles-backward');
settings.set_boolean('park-left', true);
settings.set_boolean('park-right', true);
const returning = settings.get_boolean('room-for-returning-windows');
settings.set_boolean('room-for-returning-windows', false);
for (const w of all())
    parking.get(w) && parking.unpark(w);
settings.set_boolean('room-for-returning-windows', returning);
await dev.sleep(1500);
const r = room();
const others = all().filter(w => w !== calc);
const [a, b, c] = others;
const top = Main.layoutManager.getWorkAreaForMonitor(0).y;
parking.toParking(a, 0, 0, {center: top + 150});
parking.toParking(b, 0, 0, {center: top + 450});
parking.toParking(c, 1, 0, {center: top + 300});
await dev.sleep(1200);
calc.move_frame(true, r.x + Math.round(r.width / 2) - 180, r.y + 100);
calc.activate(global.get_current_time());
dev.move(r.x + Math.round(r.width / 2), r.y + r.height - 20);
await dev.sleep(600);
out.order = previews._keyboardOrder().map(name);

dev.key(Clutter.KEY_Super_L, true);
await tap(Clutter.KEY_g, 400);
out.first = state();
await tap(Clutter.KEY_g, 400);
out.second = state();
await tap(Clutter.KEY_Left, 400);
out.back = state();
await tap(Clutter.KEY_g, 300);
await tap(Clutter.KEY_g, 400);
out.right = state();
dev.key(Clutter.KEY_Super_L, false);
await dev.sleep(600);
out.letGo = state();
dev.move(r.x + Math.round(r.width / 2) + 200, r.y + r.height - 60);
await dev.sleep(800);
out.pointerMoved = state();
calc.activate(global.get_current_time());
await dev.sleep(800);
out.calcFocused = state();

dev.key(Clutter.KEY_Super_L, true);
await tap(Clutter.KEY_g, 400);
await tap(Clutter.KEY_Escape, 400);
dev.key(Clutter.KEY_Super_L, false);
await dev.sleep(600);
out.escaped = state();

dev.key(Clutter.KEY_Super_L, true);
await tap(Clutter.KEY_g, 400);
await tap(Clutter.KEY_Return, 400);
dev.key(Clutter.KEY_Super_L, false);
await dev.sleep(1500);
out.broughtBack = {...state(), aParked: parking.isParked(a), aFocused: a.has_focus()};

calc.activate(global.get_current_time());
await dev.sleep(400);
dev.key(Clutter.KEY_Super_L, true);
dev.key(Clutter.KEY_Shift_L, true);
await tap(Clutter.KEY_g, 400);
dev.key(Clutter.KEY_Shift_L, false);
dev.key(Clutter.KEY_Super_L, false);
await dev.sleep(600);
out.backward = state();
calc.activate(global.get_current_time());
await dev.sleep(500);

const [na, nb, nc] = [a, b, c].map(name);
const ok = {
    order: out.order.join() === [na, nb, nc].join(),
    first: out.first.preview === na && out.first.grab,
    second: out.second.preview === nb,
    back: out.back.preview === na,
    right: out.right.preview === nc,
    letGo: out.letGo.preview === nc && !out.letGo.grab && out.letGo.focus === nc,
    pointerMoved: out.pointerMoved.preview === nc,
    calcFocused: out.calcFocused.preview === null,
    escaped: out.escaped.preview === null && out.escaped.focus === name(calc) && !out.escaped.grab,
    broughtBack: !out.broughtBack.aParked && out.broughtBack.aFocused && !out.broughtBack.grab,
    backward: out.backward.preview === nc,
};
out.failed = Object.keys(ok).filter(k => !ok[k]);
out.passed = `${Object.values(ok).filter(Boolean).length}/${Object.keys(ok).length}`;
return JSON.stringify(out);
