// A preview stays open while its window's own menu or dialog is open, under
// it (previews.js): with the Popups test app parked at the left and
// previewed, a context menu opened in it and then a dialog (its button
// clicked) both show, the pointer on them, with the preview open under
// them; with the dialog still open, the pointer off both, the preview
// stays; once it is closed, the preview shrinks back. Needs the test app
// open (dev/open.sh gjs -m "$PWD/dev/tests/popup-app.js").
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/preview-popups.js)"
const {Clutter, Meta} = imports.gi;
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const windows = () => global.get_window_actors().map(a => a.meta_window);
const app = windows().find(w => w.get_title() === 'Popups');
const screen = global.display.get_monitor_geometry(0);
const round = r => r && [r.x, r.y, r.width, r.height].map(Math.round);
const others = () => windows().filter(w => w !== app && w.showing_on_its_workspace());
const state = extra => ({
    preview: round(desk._parking.get(app)?.preview),
    others: others().map(w => `${w.get_title() ?? ''}/${w.get_window_type()}@${round(desk._parking.drawnRect(w))}`),
    ...extra,
});
const out = {client: app.get_client_type()};
desk._settings.set_boolean('park-left', true);
if (app.is_maximized())
    app.unmaximize();
dev.move(screen.width - 20, screen.height / 2);
await dev.sleep(300);
app.move_frame(true, 700, 200);
desk._parking.toParking(app, 0 /* G.Edge.LEFT */, 0);
await dev.sleep(1000);
const tile = desk._parking.get(app).shown;
dev.move(tile.x + tile.width / 2, tile.y + tile.height / 2);
await dev.sleep(1000);
const preview = desk._parking.get(app).preview;
out.opened = round(preview);
if (!preview)
    return JSON.stringify(out);

// A context menu, at three quarters across, a third down; the pointer down
// onto its third item.
const at = [preview.x + preview.width * 0.75, preview.y + preview.height / 3];
await dev.click(...at, Clutter.BUTTON_SECONDARY);
await dev.sleep(800);
const menu = others().find(w => w.get_window_type() !== Meta.WindowType.NORMAL);
out.menuOpen = state();
if (menu) {
    const r = desk._parking.drawnRect(menu);
    dev.move(r.x + r.width / 2, r.y + r.height / 2);
    await dev.sleep(1000);
    out.onMenu = state();
}
dev.key(Clutter.KEY_Escape, true);
dev.key(Clutter.KEY_Escape, false);
await dev.sleep(600);

// The dialog: its button, at a quarter across.
dev.move(preview.x + preview.width / 4, preview.y + preview.height / 2);
await dev.sleep(500);
await dev.click(preview.x + preview.width / 4, preview.y + preview.height / 2);
await dev.sleep(1000);
const dialog = others().find(w => w.get_title() === 'New Subcollection');
out.dialogOpen = state();
if (dialog) {
    const r = desk._parking.drawnRect(dialog);
    dev.move(r.x + r.width / 2, r.y + r.height / 2);
    await dev.sleep(1000);
    out.onDialog = state();
    dev.move(screen.width - 20, screen.height - 20);
    await dev.sleep(1000);
    out.offBoth = state();
    dialog.delete(global.get_current_time());
    await dev.sleep(1200);
    out.dialogClosed = state();
}
dev.move(screen.width - 20, screen.height / 2);
await dev.sleep(900);
desk._parking.unpark(app);
await dev.sleep(1200);
return JSON.stringify(out);
