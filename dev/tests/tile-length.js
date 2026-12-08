// Tile length (tile-length): the most room a tile takes along its edge.
// Calculator (taller than wide) and Text Editor (4:3) parked at the left,
// Files (wide) at the top: at the default (120) the column tiles are at most
// 120 tall and the row tile at most 120 wide; at 180, as before (180 on the
// longer side); at 60, the tiles already there shrink to 60. Needs those
// three apps open (dev/open.sh gnome-text-editor, gnome-calculator, nautilus).
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/tile-length.js)"
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const settings = desk._settings;
const byClass = c => global.get_window_actors().map(a => a.meta_window).find(w => w.get_wm_class() === c);
const editor = byClass('org.gnome.TextEditor');
const calc = byClass('org.gnome.Calculator');
const files = byClass('org.gnome.Nautilus');
const round = r => r && [r.x, r.y, r.width, r.height].map(Math.round);
const tiles = () => ({
    calc: round(desk._parking.get(calc)?.shown),
    editor: round(desk._parking.get(editor)?.shown),
    files: round(desk._parking.get(files)?.shown),
});
settings.set_boolean('park-top', true);
settings.reset('tile-length');
for (const w of [editor, calc, files]) {
    if (w.is_maximized())
        w.unmaximize();
}
await dev.sleep(300);
editor.move_resize_frame(true, 300, 100, 800, 600);
files.move_resize_frame(true, 250, 150, 1000, 500);
calc.move_frame(true, 700, 120);
await dev.sleep(600);
const out = {sizes: Object.fromEntries([['calc', calc], ['editor', editor], ['files', files]]
    .map(([k, w]) => [k, [w.get_frame_rect().width, w.get_frame_rect().height]]))};

desk._parking.toParking(calc, 0 /* LEFT */, 0);
desk._parking.toParking(editor, 0 /* LEFT */, 0);
desk._parking.toParking(files, 2 /* TOP */, 0);
await dev.sleep(1200);
out.default = {length: settings.get_int('tile-length'), ...tiles()};
for (const length of [180, 60]) {
    settings.set_int('tile-length', length);
    await dev.sleep(1200);
    out[length] = tiles();
}
settings.reset('tile-length');
await dev.sleep(800);
out.reset = tiles();
for (const w of [editor, calc, files])
    desk._parking.unpark(w);
settings.set_boolean('park-top', false);
await dev.sleep(1500);
return JSON.stringify(out);
