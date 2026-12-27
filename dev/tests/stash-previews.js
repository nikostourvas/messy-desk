// Stashes grow to full size when hovered (previews.js, setting
// stash-previews). Calculator stashed at the left, half its size. With the
// setting off, resting on it does nothing. On: resting on it grows it to
// 1:1, its frame under it, the point under the pointer still there; leaving
// shrinks it back to its place. Crossing it without resting, even slowly
// (100 px/s): nothing; the pointer trembling by a few px as it rests: it grows
// as soon as if it were still. Popups
// over part of it: the grown stash is over Popups, under it again after;
// clicked while grown, it stays on top. Dragged by hand to the edge and
// dropped: it stays small under the pointer until the pointer has left it.
// From a grown stash onto a tile: the tile's preview. (One too large for the
// screen: fit-previews.sh.) Needs Calculator, Files and the
// Popups test app open (dev/open.sh gnome-calculator; dev/open.sh nautilus;
// dev/open.sh gjs -m "$PWD/dev/tests/popup-app.js").
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/stash-previews.js)"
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
const list = r => r && [r.x, r.y, r.width, r.height].map(Math.round);
const scaleOf = w => +w.get_compositor_private().scale_x.toFixed(3);
const over = (a, b) => {
    const stack = global.display.sort_windows_by_stacking([a, b]);
    return stack[1] === a;
};
const out = {};
const cases = [];
const check = (name, ok) => {
    out[name] = {...out[name], ok: !!ok};
    cases.push(name);
};
const off = async () => {
    const r = room();
    dev.move(r.x + r.width - 30, r.y + r.height - 30);
    await dev.sleep(1000);
};
// `window` stashed at the left at `scale`, its top-left at (x, y) of the
// work area.
const stash = async (window, x, y, scale) => {
    const f = frame(window);
    const r = room();
    parking.stash(window, {x: r.x + x, y: r.y + y, width: f.width * scale, height: f.height * scale},
        {width: f.width, height: f.height}, 0, G.Edge.LEFT, f);
    await dev.sleep(800);
};
const rest = async (x, y) => {
    dev.move(x - 5, y - 5);
    await dev.sleep(50);
    dev.move(x, y);
    await dev.sleep(1100);
};

const saved = ['park-buried-windows', 'room-for-returning-windows', 'room-for-new-windows'];
for (const key of saved)
    settings.set_boolean(key, false);
settings.set_boolean('stash-left', true);
settings.set_boolean('stash-right', true);
settings.set_boolean('park-left', true);
settings.set_boolean('park-right', true);
Main.overview.hide();
for (const w of all()) {
    parking.get(w) && parking.unpark(w);
    if (w.get_maximize_flags())
        w.unmaximize();
}
await dev.sleep(1500);
{
    const r = room();
    popups.move_resize_frame(true, r.x + r.width - 820, r.y + 20, 800, 600);
    files.move_resize_frame(true, r.x + r.width - 700, r.y + r.height - 420, 640, 400);
}
await off();
await stash(calc, 0, 200, 0.5);
const home = {...parking.get(calc).shown};
const at = {x: home.x + home.width * 0.6, y: home.y + home.height * 0.5};

settings.set_boolean('stash-previews', false);
await rest(at.x, at.y);
out.off = {preview: list(parking.get(calc).preview)};
check('off', !out.off.preview);
await off();

settings.set_boolean('stash-previews', true);
await rest(at.x, at.y);
{
    const p = parking.get(calc).preview;
    out.grows = {preview: list(p), frame: list(frame(calc)), scale: scaleOf(calc),
        along: p && +((at.y - p.y) / p.height).toFixed(2)};
    check('grows', p && scaleOf(calc) === 1 && `${list(p)}` === `${list(frame(calc))}` &&
        Math.abs(out.grows.along - 0.5) < 0.02);
}
await off();
out.shrinks = {preview: list(parking.get(calc).preview), drawn: list(parking.drawnRect(calc)), home: list(home)};
check('shrinks', !out.shrinks.preview && `${out.shrinks.drawn}` === `${list(home)}`);

let opened = false;
for (let i = 0; i <= 16; i++) {
    dev.move(home.x + 10 + (home.width - 20) * (i % 9) / 9, at.y + i);
    await dev.sleep(60);
    opened ||= !!parking.get(calc).preview;
}
await off();
check('crossing', !opened && !parking.get(calc).preview);

{
    // 160 px in 1.6 s.
    let slow = false;
    for (let i = 0; i <= 40; i++) {
        dev.move(home.x + 10 + 4 * i, at.y);
        await dev.sleep(40);
        slow ||= !!parking.get(calc).preview;
    }
    await off();
    out.slowly = {opened: slow};
    check('slowly', !slow);
    // Never still for 300 ms, within 6 px.
    const start = Date.now();
    let after = null;
    for (let i = 0; i < 30 && after === null; i++) {
        dev.move(at.x + 6 * Math.sin(i), at.y + 6 * Math.cos(i * 1.7));
        await dev.sleep(40);
        if (parking.get(calc).preview)
            after = Date.now() - start;
    }
    out.trembling = {after};
    check('trembling', after !== null && after < 500);
    await off();
}

popups.move_resize_frame(true, home.x + home.width * 0.7, room().y + 20, 800, 600);
popups.activate(global.get_current_time());
await dev.sleep(800);
out.stacking = {before: over(popups, calc)};
await rest(home.x + home.width * 0.3, at.y);
out.stacking.grown = !!parking.get(calc).preview && over(calc, popups);
await off();
out.stacking.after = over(popups, calc);
check('stacking', out.stacking.before && out.stacking.grown && out.stacking.after);

await rest(home.x + home.width * 0.3, at.y);
await dev.click(home.x + home.width * 0.3, at.y);
await dev.sleep(500);
await off();
out.clicked = {focused: global.display.focus_window === calc, onTop: over(calc, popups),
    small: !parking.get(calc).preview};
check('clicked', out.clicked.focused && out.clicked.onTop && out.clicked.small);

// By hand.
parking.unpark(calc);
await dev.sleep(1500);
{
    const r = room();
    popups.move_frame(true, r.x + r.width - 820, r.y + 20);
    calc.move_frame(true, r.x + 300, r.y + 150);
    calc.activate(global.get_current_time());
    await dev.sleep(800);
    const f = frame(calc);
    const from = [f.x + f.width / 2, f.y + f.height / 2];
    // Its left edge at the screen's: small, the pointer still well inside.
    const to = [r.x + f.width / 2 - 20, from[1]];
    await dev.drag([from, [from[0] - 10, from[1]], to], {steps: 30, superKey: true});
    await dev.sleep(300);
    dev.move(to[0] - 2, to[1] + 2);
    await dev.sleep(1200);
    out.dropped = {stashed: parking.isStashed(calc), scale: scaleOf(calc), grew: !!parking.get(calc)?.preview};
    await off();
    const s = parking.get(calc)?.shown;
    if (s)
        await rest(s.x + s.width / 2, s.y + s.height / 2);
    out.dropped.grewLater = !!parking.get(calc)?.preview;
    check('dropped', out.dropped.stashed && out.dropped.scale < 0.99 && !out.dropped.grew && out.dropped.grewLater);
    await off();
}

// A tile, below; from the grown stash onto it.
{
    parking.toParking(popups, G.Edge.RIGHT, 0);
    await dev.sleep(1200);
    const s = parking.get(calc).shown;
    await rest(s.x + s.width / 2, s.y + s.height / 2);
    const grown = !!parking.get(calc).preview;
    const t = parking.get(popups).shown;
    await rest(t.x + t.width / 2, t.y + t.height / 2);
    out.toTile = {grown, tile: !!parking.get(popups).preview, stash: !!parking.get(calc).preview};
    check('toTile', grown && out.toTile.tile && !out.toTile.stash);
    await off();
    dev.move(room().x + room().width / 2, room().y + room().height - 20);
    await dev.sleep(1000);
}

parking.unpark(calc);
await dev.sleep(1000);
parking.get(popups) && parking.unpark(popups);
for (const key of [...saved, 'stash-previews'])
    settings.reset(key);
out.failed = cases.filter(k => !out[k].ok);
out.passed = `${cases.length - out.failed.length}/${cases.length}`;
return JSON.stringify(out);
