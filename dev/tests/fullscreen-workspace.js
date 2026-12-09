// Fullscreen windows get a workspace of their own (fullscreen.js, setting
// fullscreen-own-workspace). Files and Calculator on the first workspace, a
// Text Editor window alone on the second. Files going fullscreen moves to a
// new workspace between them, shown and focused; leaving fullscreen, it
// goes back, the view with it, and the new workspace goes. The Text Editor
// window, alone, stays put. Files leaving fullscreen while the first
// workspace is shown: back there, nothing else. Files moved by hand to the
// Text Editor's workspace while fullscreen: it stays there. Setting off:
// nothing moves. A window that opens fullscreen moves too. Calculator
// closed while fullscreen: back to the first workspace, the new one gone.
// Needs Calculator, Files and Text Editor open; dynamic workspaces.
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/fullscreen-workspace.js)"
const {GLib} = imports.gi;
const ext = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io');
const desk = ext.stateObj;
const settings = desk._settings;
const parking = desk._parking;
const manager = global.workspace_manager;
const all = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_window_type() === 0);
const calc = all().find(w => w.get_wm_class() === 'org.gnome.Calculator');
const files = all().find(w => w.get_wm_class() === 'org.gnome.Nautilus');
const editor = all().find(w => w.get_wm_class() === 'org.gnome.TextEditor');
const now = () => global.get_current_time();
const index = w => w.get_workspace()?.index() ?? -1;
const state = () => ({
    n: manager.get_n_workspaces(), active: manager.get_active_workspace_index(),
    files: index(files), calc: index(calc), editor: index(editor),
    focus: global.display.focus_window?.get_title()?.slice(0, 16) ?? null,
});
const out = {};

settings.reset('fullscreen-own-workspace');
const returning = settings.get_boolean('room-for-returning-windows');
settings.set_boolean('room-for-returning-windows', false);
for (const w of all()) {
    parking.get(w) && parking.unpark(w);
    if (w.is_fullscreen())
        w.unmake_fullscreen();
}
settings.set_boolean('room-for-returning-windows', returning);
await dev.sleep(1000);
const first = manager.get_workspace_by_index(0);
first.activate(now());
for (const w of all())
    w.change_workspace(first);
await dev.sleep(800);
editor.change_workspace(manager.get_workspace_by_index(1));
await dev.sleep(800);
const editorSpace = editor.get_workspace();
files.activate(now());
await dev.sleep(500);
out.start = state();

files.make_fullscreen();
await dev.sleep(1200);
out.entered = state();
files.unmake_fullscreen();
await dev.sleep(1500);
out.left = state();

editorSpace.activate_with_focus(editor, now());
await dev.sleep(500);
editor.make_fullscreen();
await dev.sleep(1200);
out.alone = state();
editor.unmake_fullscreen();
await dev.sleep(800);
first.activate_with_focus(files, now());
await dev.sleep(800);

files.make_fullscreen();
await dev.sleep(1200);
first.activate_with_focus(calc, now());
await dev.sleep(800);
files.unmake_fullscreen();
await dev.sleep(1500);
out.leftElsewhere = state();

files.activate(now());
await dev.sleep(300);
files.make_fullscreen();
await dev.sleep(1200);
files.change_workspace(editorSpace);
await dev.sleep(300);
files.unmake_fullscreen();
await dev.sleep(1500);
out.byHand = state();
files.change_workspace(first);
first.activate_with_focus(files, now());
await dev.sleep(1500);
out.afterByHand = state();

settings.set_boolean('fullscreen-own-workspace', false);
files.make_fullscreen();
await dev.sleep(1200);
out.settingOff = state();
files.unmake_fullscreen();
await dev.sleep(800);
settings.reset('fullscreen-own-workspace');
await dev.sleep(300);

GLib.spawn_command_line_async(`gjs -m ${GLib.file_read_link(ext.path)}/../dev/tests/fullscreen-app.js`);
let opened = null;
for (let i = 0; i < 40 && !opened; i++) {
    await dev.sleep(250);
    opened = all().find(w => w.get_title() === 'Starts fullscreen');
}
await dev.sleep(1200);
out.opened = {...state(), opened: opened ? index(opened) : null, fullscreen: opened?.is_fullscreen() ?? null};
opened?.delete(now());
await dev.sleep(1500);
out.openedClosed = state();

calc.activate(now());
await dev.sleep(300);
calc.make_fullscreen();
await dev.sleep(1200);
out.calcEntered = state();
calc.delete(now());
await dev.sleep(1500);
out.closed = {n: manager.get_n_workspaces(), active: manager.get_active_workspace_index(), editor: index(editor)};

const ok = {
    start: out.start.files === 0 && out.start.editor === 1 && out.start.n === 3,
    entered: out.entered.files === 1 && out.entered.editor === 2 && out.entered.active === 1 && out.entered.n === 4 &&
        out.entered.calc === 0,
    left: out.left.files === 0 && out.left.active === 0 && out.left.n === 3 && out.left.editor === 1,
    alone: out.alone.editor === 1 && out.alone.n === 3 && out.alone.active === 1,
    leftElsewhere: out.leftElsewhere.files === 0 && out.leftElsewhere.active === 0 && out.leftElsewhere.n === 3,
    byHand: out.byHand.files === out.byHand.editor,
    afterByHand: out.afterByHand.files === 0 && out.afterByHand.n === 3,
    settingOff: out.settingOff.files === 0 && out.settingOff.n === 3,
    opened: out.opened.opened === 1 && out.opened.fullscreen && out.opened.active === 1 && out.opened.n === 4,
    openedClosed: out.openedClosed.active === 0 && out.openedClosed.n === 3,
    calcEntered: out.calcEntered.calc === 1 && out.calcEntered.active === 1,
    closed: out.closed.active === 0 && out.closed.n === 3 && out.closed.editor === 1,
};
out.failed = Object.keys(ok).filter(k => !ok[k]);
out.passed = `${Object.values(ok).filter(Boolean).length}/${Object.keys(ok).length}`;
return JSON.stringify(out);
