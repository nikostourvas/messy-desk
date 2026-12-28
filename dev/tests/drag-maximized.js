// A maximized window dragged quickly to the left edge, its app slow to
// redraw at its unmaximized size: drawn small there already when GNOME
// thaws it and animates the change. Reacting to its actor moving inside
// that thaw ended GNOME's animation, which thawed it again: Mutter aborts
// ("Error in freeze/thaw accounting"), and the session with it. Dragged so
// at a few speeds, and once dropped before the app has redrawn; it parks each
// time, and the shell lives. Needs the Slow test app
// (dev/open.sh gjs -m "$PWD/dev/tests/slow-app.js").
// Run: NESTED=headless dev/eval.sh "$(cat dev/tests/drag-maximized.js)"
const {Clutter, Meta, St} = imports.gi;
const desk = Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').stateObj;
const parking = desk._parking;
desk._settings.set_boolean('park-left', true);
Main.overview.hide();
const w = global.get_window_actors().map(a => a.meta_window).find(x => x.get_title() === 'Slow');
const actor = w.get_compositor_private();
const screen = global.display.get_monitor_geometry(0);
const out = {animations: St.Settings.get().enable_animations, runs: []};
for (const [time, hold] of [[150, true], [300, true], [500, true], [150, false]]) {
    parking.get(w) && parking.unpark(w);
    await dev.sleep(1000);
    w.maximize(Meta.MaximizeFlags?.BOTH);
    await dev.sleep(1500);
    const run = {time, hold, maximized: w.is_maximized(), animated: false, drawnSmall: false};
    // Drawn small as GNOME's animation of the change begins?
    const id = global.window_manager.connect('size-changed', (wm, a) => {
        if (a === actor) {
            run.animated = true;
            run.drawnSmall ||= desk._drag._drag?.total < 1;
        }
    });
    const from = [screen.x + 500, screen.y + 300];
    await dev.drag([from, [screen.x + 3, from[1] + 60]],
        {superKey: true, steps: Math.round(time / 16), ms: 16, release: false});
    if (hold)
        await dev.sleep(900);
    dev.release();
    await dev.sleep(hold ? 900 : 1500);
    global.window_manager.disconnect(id);
    run.parked = parking.isParked(w);
    out.runs.push(run);
}
parking.get(w) && parking.unpark(w);
out.failed = out.runs.filter(r => !(r.maximized && r.animated && (r.drawnSmall || !r.hold) && r.parked))
    .map(r => `${r.time}${r.hold ? '' : ' dropped'}`);
out.passed = `${out.runs.length - out.failed.length}/${out.runs.length}`;
return JSON.stringify(out);
