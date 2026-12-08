// Tile marks (icons.js): the Retitle test window parked, Calculator focused.
// Its title changing puts a dot on its tile; previewing it clears the dot,
// and so does focusing it; a title change while it is focused puts none.
// The dot follows its setting. Asking for attention (with Calculator over
// it, as Mutter only marks a covered window) rings the tile, the
// ring follows its setting, and focusing the window takes it away. Needs
// Calculator and the Retitle test app open (dev/open.sh gnome-calculator;
// dev/open.sh gjs -m "$PWD/dev/tests/retitle-app.js").
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/tile-marks.js)"
const {Gio, GLib} = imports.gi;
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const settings = desk._settings;
const parking = desk._parking;
const all = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_window_type() === 0);
const calc = all().find(w => w.get_wm_class() === 'org.gnome.Calculator');
const window = all().find(w => w.get_title()?.startsWith('Retitle'));
const retitle = () => new Promise(resolve => Gio.DBus.session.call('io.github.nikostourvas.MessyDeskRetitle',
    '/io/github/nikostourvas/MessyDeskRetitle', 'org.gtk.Actions', 'Activate',
    new GLib.Variant('(sava{sv})', ['retitle', [], {}]), null, Gio.DBusCallFlags.NONE, -1, null, (c, res) => {
        try {
            c.call_finish(res);
            resolve(true);
        } catch (e) {
            resolve(String(e));
        }
    }));
const marks = () => ({...parking.marks(window), title: window.get_title()});
const out = {};

settings.reset('tile-attention');
settings.reset('tile-title-dot');
settings.set_boolean('park-left', true);
if (!parking.isParked(window))
    parking.toParking(window, 0 /* LEFT */, 0);
await dev.sleep(1200);
calc.activate(global.get_current_time());
await dev.sleep(500);
out.parked = {parked: parking.isParked(window), ...marks()};

await retitle();
await dev.sleep(500);
out.retitled = marks();
parking.setPreview(window, parking.fullAtEdge(window));
await dev.sleep(500);
parking.setPreview(window, null);
await dev.sleep(500);
out.previewed = marks();

await retitle();
await dev.sleep(500);
const before = marks().titleChanged;
settings.set_boolean('tile-title-dot', false);
await dev.sleep(200);
const off = marks().titleChanged;
settings.reset('tile-title-dot');
await dev.sleep(200);
out.dotSetting = {before, off, back: marks().titleChanged};

window.activate(global.get_current_time());
await dev.sleep(500);
out.focused = marks();
await retitle();
await dev.sleep(500);
out.retitledFocused = marks();
calc.activate(global.get_current_time());
await dev.sleep(500);

// Mutter only marks a window that is covered (or elsewhere) as asking:
// Calculator over the tile's frame (which lies by the tile, see park).
const f = window.get_frame_rect();
calc.move_frame(true, f.x + 100, f.y + 50);
await dev.sleep(500);
window.set_demands_attention();
await dev.sleep(500);
const asking = marks().attention;
settings.set_boolean('tile-attention', false);
await dev.sleep(200);
const ringOff = marks().attention;
settings.reset('tile-attention');
await dev.sleep(200);
out.attention = {asking, demands: window.demands_attention, off: ringOff, back: marks().attention};
window.activate(global.get_current_time());
await dev.sleep(500);
out.attended = {demands: window.demands_attention, ...marks()};
calc.activate(global.get_current_time());

const ok = {
    parked: out.parked.parked && !out.parked.attention && !out.parked.titleChanged,
    retitled: out.retitled.titleChanged,
    previewed: !out.previewed.titleChanged,
    dotSetting: out.dotSetting.before && !out.dotSetting.off && out.dotSetting.back,
    focused: !out.focused.titleChanged,
    retitledFocused: !out.retitledFocused.titleChanged,
    attention: out.attention.asking && !out.attention.off && out.attention.back,
    attended: !out.attended.attention,
};
out.failed = Object.keys(ok).filter(k => !ok[k]);
out.passed = `${Object.values(ok).filter(Boolean).length}/${Object.keys(ok).length}`;
return JSON.stringify(out);
