#!/bin/bash
# Making room for new windows (room.js). With Mutter centering new windows,
# Calculator in the middle and the other windows out of the way, a new
# Popups test window opens centered over Calculator, burying it: it moves
# to the nearest spot that leaves Calculator well in sight (120 px), nothing
# parked. Six more opened one after another, each centered: no pile, every
# window keeps what it showed (well in sight stays so, a strip stays a
# strip), or is parked. Then Popups, as large as the work area allows, over
# Calculator: no free spot, so the windows it covers are parked. With the setting off, a new window is left where it opens.
# With park-buried-windows off, so that only this makes room.
# Needs Calculator (dev/open.sh gnome-calculator); opens and closes Popups.
# Run: NESTED=headless dev/tests/new-window-room.sh
set -euo pipefail
dev=$(dirname "$(readlink -f "$0")")/..
eval_() { "$dev/eval.sh" "$1" | sed 's/^(true, .\(.*\).)$/\1/; s/\\"/"/g'; }
prelude='const desk = Main.extensionManager.lookup("messy-desk@nikostourvas.github.io").stateObj;
const all = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_window_type() === 0);
const calc = all().find(w => w.get_wm_class() === "org.gnome.Calculator");
const popups = () => all().find(w => w.get_title() === "Popups");
const room = () => global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0);
const frame = w => { const r = w.get_frame_rect(); return [r.x, r.y, r.width, r.height]; };
const buried = w => { const p = desk._room.plan([{window: w, rect: w.get_frame_rect()}], 0), to = p.places.get(w), f = w.get_frame_rect();
    return {wouldMove: !to || to.x !== f.x || to.y !== f.y, park: p.park.map(b => b.get_title())}; };'
setup='Main.overview.hide();
desk._settings.set_boolean("park-buried-windows", false);
const mutter = new imports.gi.Gio.Settings({schema_id: "org.gnome.mutter"});
mutter.set_boolean("center-new-windows", true);
popups()?.delete(global.get_current_time());
for (const w of all()) { desk._parking.get(w) && desk._parking.unpark(w); if (w.get_maximize_flags()) w.unmaximize(); }
await dev.sleep(1500);
const r = room(), c = calc.get_frame_rect();
calc.move_frame(true, r.x + Math.round((r.width - c.width) / 2), r.y + Math.round((r.height - c.height) / 2));
all().filter(w => w !== calc).forEach((w, i) => w.move_frame(true, r.x + r.width - w.get_frame_rect().width, r.y + i * 40));
await dev.sleep(800);
return frame(calc).join();'

run() {
    local setting=$1
    eval_ "$prelude desk._settings.set_boolean('room-for-new-windows', $setting); $setup" >/dev/null
    "$dev/open.sh" gjs -m "$dev/tests/popup-app.js"
    sleep 4
    eval_ "$prelude await dev.sleep(0); return JSON.stringify({setting: $setting, calc: frame(calc), popups: frame(popups()),
        buried: buried(popups()), parked: all().filter(w => desk._parking.isParked(w)).map(w => w.get_title())});"
}
run true
run false
# A pile: six more Popups windows opened one after another, each centered
# over the last. Each window stays well in sight or is parked.
eval_ "$prelude desk._settings.reset('room-for-new-windows'); $setup" >/dev/null
for i in 1 2 3 4 5 6; do
    "$dev/open.sh" gjs -m "$dev/tests/popup-app.js"
    sleep 2
done
sleep 2
eval_ "$prelude const G = await import('file://' + Main.extensionManager.lookup('messy-desk@nikostourvas.github.io').path + '/geometry.js');
const area = G.rect(room());
const stack = global.display.sort_windows_by_stacking(all().filter(w => w.showing_on_its_workspace() && !desk._parking.isParked(w)));
const shown = stack.map((w, i) => Math.round(G.visibleSize(desk._parking.drawnRect(w), stack.slice(i + 1).map(o => desk._parking.drawnRect(o)), area)));
return JSON.stringify({windows: stack.length, parked: all().filter(w => desk._parking.isParked(w)).length, shown});"
for i in 1 2 3 4 5; do
    eval_ "$prelude all().filter(w => w.get_title() === 'Popups').slice(1).forEach(w => w.delete(global.get_current_time())); 'ok'" >/dev/null
done

# No free spot: Popups as large as the room, over Calculator.
eval_ "$prelude desk._settings.reset('room-for-new-windows');
desk._settings.set_boolean('park-buried-windows', false);
const p = popups(), r = room();
p.move_resize_frame(true, r.x + 10, r.y + 10, r.width - 20, r.height - 20);
p.raise();
await dev.sleep(1000);
const before = buried(p).park;
desk._room.makeRoom(p);
await dev.sleep(2000);
const out = {before, calcParked: desk._parking.isParked(calc), parked: all().filter(w => desk._parking.isParked(w)).map(w => w.get_title())};
for (const w of all()) desk._parking.get(w) && desk._parking.unpark(w);
p.delete(global.get_current_time());
new imports.gi.Gio.Settings({schema_id: 'org.gnome.mutter'}).reset('center-new-windows');
desk._settings.reset('park-buried-windows');
await dev.sleep(1500);
return JSON.stringify(out);"
