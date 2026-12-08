// Minimizing parks (minimize.js): Text Editor, left of the middle, minimized
// with Super+H (or minimize(), if the session doesn't take the synthetic
// key), parks at the left without minimizing (no minimize
// animation), focus moving off it (to Calculator, or to another Text Editor
// window if it restored drafts); Calculator, right of the middle and
// maximized, minimized, parks at the right at its unmaximized size, focus
// moving off it too; a
// tile minimized is hidden as usual; with the setting off, minimizing is as
// usual. Needs Text Editor and Calculator open (dev/open.sh
// gnome-text-editor, gnome-calculator).
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/minimize-parks.js)"
const {Clutter} = imports.gi;
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const settings = desk._settings;
const byClass = c => global.get_window_actors().map(a => a.meta_window).find(w => w.get_wm_class() === c);
const editor = byClass('org.gnome.TextEditor');
const calc = byClass('org.gnome.Calculator');
const screen = global.display.get_monitor_geometry(0);
const size = w => { const r = w.get_frame_rect(); return [r.width, r.height]; };
const state = w => ({
    minimized: w.minimized,
    parked: desk._parking.isParked(w),
    edge: desk._parking.get(w)?.edge,
    original: desk._parking.get(w)?.original && [desk._parking.get(w).original.width, desk._parking.get(w).original.height],
    visible: w.get_compositor_private()?.visible,
});
const out = {};
settings.set_boolean('park-left', true);
settings.set_boolean('park-right', true);
settings.reset('minimize-parks');
// Maximizing Calculator below would park the others (maximize.js).
settings.set_boolean('maximize-parks', false);
for (const w of [editor, calc]) {
    desk._parking.get(w) && desk._parking.unpark(w);
    if (w.is_maximized())
        w.unmaximize();
}
dev.move(screen.width / 2, screen.height - 5);
await dev.sleep(1200);
editor.move_resize_frame(true, 200, 150, 800, 600);
calc.move_frame(true, screen.width - 700, 150);
await dev.sleep(600);

// Super+H on Text Editor (focused).
editor.activate(global.get_current_time());
await dev.sleep(300);
dev.key(Clutter.KEY_Super_L, true);
dev.key(Clutter.KEY_h, true);
dev.key(Clutter.KEY_h, false);
dev.key(Clutter.KEY_Super_L, false);
await dev.sleep(100);
// GNOME 50's headless session may not take the synthetic Super+H.
out.viaKey = desk._parking.isParked(editor);
if (!out.viaKey) {
    editor.minimize();
    await dev.sleep(100);
}
const actor = editor.get_compositor_private();
out.editorSoon = {...state(editor), scaleTransition: !!actor.get_transition('scale-x'),
    shellMinimizing: Main.wm._minimizing.has(actor)};
await dev.sleep(1200);
out.editor = {...state(editor), hasFocus: editor.has_focus(), focus: global.display.focus_window?.get_title() ?? null,
    editorSize: size(editor)};

// Calculator maximized, then minimized.
const before = size(calc);
calc.maximize();
await dev.sleep(800);
const maximized = calc.is_maximized();
calc.activate(global.get_current_time());
calc.minimize();
await dev.sleep(1500);
out.calc = {...state(calc), maximized, sizeBefore: before, size: size(calc),
    hasFocus: calc.has_focus(), focus: global.display.focus_window?.get_title() ?? null};

// A tile minimized: as usual.
editor.minimize();
await dev.sleep(800);
out.tileMinimized = state(editor);
editor.unminimize();
await dev.sleep(800);
out.tileBack = state(editor);

// The setting off.
for (const w of [editor, calc])
    desk._parking.unpark(w);
await dev.sleep(1500);
settings.set_boolean('minimize-parks', false);
editor.minimize();
await dev.sleep(800);
out.settingOff = state(editor);
editor.unminimize();
settings.reset('minimize-parks');
settings.reset('maximize-parks');
await dev.sleep(800);
return JSON.stringify(out);
