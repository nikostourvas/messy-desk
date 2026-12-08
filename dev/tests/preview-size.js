// Hover previews at full size (previews.js): Text Editor, 80% of the
// screen wide, parked at the left, grows to its real size when the pointer
// rests on its tile (its frame moved under the preview), and Calculator,
// parked too, previews at 1:1. Needs Text Editor and Calculator open
// (dev/open.sh gnome-text-editor, gnome-calculator).
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/preview-size.js)"
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const byClass = c => global.get_window_actors().map(a => a.meta_window).find(w => w.get_wm_class() === c);
const editor = byClass('org.gnome.TextEditor');
const calc = byClass('org.gnome.Calculator');
const screen = global.display.get_monitor_geometry(0);
const frame = w => { const r = w.get_frame_rect(); return [r.x, r.y, r.width, r.height]; };
const drawnWidth = w => Math.round(w.get_frame_rect().width * w.get_compositor_private().scale_x);
const out = {screen: [screen.width, screen.height]};
for (const w of [editor, calc]) {
    if (w.is_maximized())
        w.unmaximize();
}
dev.move(screen.width / 2, screen.height / 2);
await dev.sleep(300);
editor.move_resize_frame(true, 300, 100, Math.round(screen.width * 0.8), 600);
calc.move_frame(true, 700, 120);
await dev.sleep(600);
out.editorFrame = frame(editor);

for (const [name, w] of [['editor', editor], ['calc', calc]]) {
    desk._parking.toParking(w, 0 /* G.Edge.LEFT */, 0);
    await dev.sleep(1000);
}
for (const [name, w] of [['editor', editor], ['calc', calc]]) {
    const tile = desk._parking.get(w).aside ?? desk._parking.get(w).shown;
    dev.move(tile.x + tile.width / 2, tile.y + tile.height / 2);
    await dev.sleep(1000);
    const preview = desk._parking.get(w).preview;
    out[name] = {
        preview: preview && [preview.x, preview.y, preview.width, preview.height],
        frame: frame(w),
        drawnWidth: drawnWidth(w),
        oneToOne: !!preview && preview.width === w.get_frame_rect().width,
    };
    // Off it (it covers the middle).
    dev.move(screen.width - 20, screen.height / 2);
    await dev.sleep(900);
    out[name].closed = !desk._parking.get(w).preview;
}
for (const w of [editor, calc])
    desk._parking.unpark(w);
await dev.sleep(1500);
return JSON.stringify(out);
