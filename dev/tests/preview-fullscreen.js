// A tile under a fullscreen window doesn't open a hover preview (previews.js
// _coveredAt): with Calculator parked at the left and Text Editor
// fullscreen, resting the pointer on the tile leaves Text Editor on top; out
// of fullscreen, the preview opens as before. Needs Text Editor and
// Calculator open (dev/open.sh gnome-text-editor, gnome-calculator).
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/preview-fullscreen.js)"
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const byClass = c => global.get_window_actors().map(a => a.meta_window).find(w => w.get_wm_class() === c);
const editor = byClass('org.gnome.TextEditor');
const calc = byClass('org.gnome.Calculator');
const screen = global.display.get_monitor_geometry(0);
const top = () => global.display.sort_windows_by_stacking([editor, calc]).at(-1).get_wm_class();
const middle = [screen.x + screen.width / 2, screen.y + screen.height / 2];
const out = {};
desk._settings.set_boolean('park-left', true);
for (const w of [editor, calc]) {
    if (w.is_maximized())
        w.unmaximize();
}
dev.move(...middle);
await dev.sleep(300);
calc.move_frame(true, 700, 200);
desk._parking.toParking(calc, 0 /* G.Edge.LEFT */, 0);
await dev.sleep(1000);
const tile = desk._parking.get(calc).shown;
const onTile = [tile.x + tile.width / 2, tile.y + tile.height / 2];

editor.activate(global.get_current_time());
editor.make_fullscreen();
await dev.sleep(1000);
dev.move(...onTile);
await dev.sleep(1000);
out.fullscreen = {preview: !!desk._parking.get(calc).preview, top: top()};

dev.move(...middle);
editor.unmake_fullscreen();
await dev.sleep(1000);
dev.move(...onTile);
await dev.sleep(1000);
out.windowed = {preview: !!desk._parking.get(calc).preview, top: top()};

dev.move(screen.x + screen.width - 20, middle[1]);
await dev.sleep(900);
desk._parking.unpark(calc);
await dev.sleep(1200);
return JSON.stringify(out);
