#!/bin/bash
# Windows too large for the screen are resized to fit when previewed
# (ParkedWindows.fitToScreen, setting fit-large-windows). Two Text Editor
# windows 1800x900 parked at the left; then the screen's scale goes to 2,
# as when unplugging from a larger monitor (the logical screen halves), so
# they no longer fit. Previewing the first resizes it to fit the work area,
# the preview showing it at 1:1; unparked, it comes back at that size.
# With the setting off, the second keeps its size, its preview shrunk; then,
# stashed and the setting on, it is resized to fit too, and stays a stash.
# Needs Text Editor open with at least two windows (dev/open.sh
# gnome-text-editor, twice). Leaves the scale at 2.
# Run: NESTED=headless dev/tests/fit-previews.sh
set -euo pipefail
dev=$(dirname "$(readlink -f "$0")")/..
eval_() { "$dev/eval.sh" "$1" | sed 's/^(true, .\(.*\).)$/\1/; s/\\"/"/g'; }
prelude='const desk = Main.extensionManager.lookup("messy-desk@nikostourvas.github.io").stateObj;
const parking = desk._parking, settings = desk._settings;
const editors = global.get_window_actors().map(a => a.meta_window).filter(w => w.get_wm_class() === "org.gnome.TextEditor");
const [e1, e2] = editors;
const size = w => { const f = w.get_frame_rect(); return [f.width, f.height]; };
const area = () => { const a = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0); return [a.x, a.y, a.width, a.height]; };'

eval_ "$prelude Main.overview.hide();
settings.set_boolean('park-buried-windows', false);
settings.set_boolean('park-left', true);
for (const w of editors) parking.get(w) && parking.unpark(w);
await dev.sleep(1500);
e1.move_resize_frame(true, 100, 60, 1800, 900);
e2.move_resize_frame(true, 300, 80, 1800, 900);
await dev.sleep(1000);
parking.toParking(e1, 0, 0, {center: 300});
parking.toParking(e2, 0, 0, {center: 700});
await dev.sleep(1500);
return JSON.stringify({editors: editors.length, e1: size(e1), e2: size(e2), area: area()});"
"$dev/scale.sh" 2 >/dev/null
sleep 4
eval_ "$prelude const out = {area: area(), before: {e1: size(e1), e2: size(e2)}};
const previews = desk._previews;
const look = async (w, fit) => {
    settings.set_boolean('fit-large-windows', fit);
    previews._keyboardOpen(w);
    await dev.sleep(2500);
    const p = parking.get(w)?.preview;
    const r = {size: size(w), preview: p && [p.x, p.y, p.width, p.height].map(Math.round),
        scale: +w.get_compositor_private().scale_x.toFixed(3)};
    previews._close(w);
    await dev.sleep(1200);
    return r;
};
out.fit = await look(e1, true);
out.noFit = await look(e2, false);
parking.stash(e2, {x: out.area[0], y: 100, width: 540, height: 270}, {width: 1800, height: 900}, 0, 0, null);
await dev.sleep(1000);
out.stash = await look(e2, true);
out.stash.stashed = parking.isStashed(e2);
out.stash.width = Math.round(parking.get(e2).shown.width);
settings.reset('fit-large-windows');
parking.unpark(e1);
await dev.sleep(2500);
out.unparked = {size: size(e1), parked: !!parking.get(e1)};
settings.reset('park-buried-windows');
const a = out.area;
const fits = s => s[0] <= a[2] && s[1] <= a[3];
out.ok = {
    tooBig: !fits(out.before.e1) && !fits(out.before.e2),
    fit: fits(out.fit.size) && Math.abs(out.fit.scale - 1) < 0.002 && out.fit.preview[2] === out.fit.size[0],
    noFit: !fits(out.noFit.size) && out.noFit.scale < 1,
    stash: fits(out.stash.size) && Math.abs(out.stash.scale - 1) < 0.002 && out.stash.stashed &&
        out.stash.width > 400 && out.stash.width <= 540,
    unparked: fits(out.unparked.size) && !out.unparked.parked,
};
out.passed = Object.values(out.ok).filter(Boolean).length + '/5';
return JSON.stringify(out);"
