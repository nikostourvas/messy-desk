// Keeping windows in sight: a window put over others must leave each what
// it shows (G.keepShowing: one well in sight stays so, one showing a strip
// keeps it), and show what it would itself. If it doesn't, it moves to the
// nearest place where it does (G.freeSpot), inside the work area as Mutter
// keeps it (without the tiles' strips); with no such place, the windows it
// would cover too much are parked, each at its nearest parking edge (see
// config.parkingEdges), or, if it is the one covered, it is (see plan).
//
// Applies to new windows (setting room-for-new-windows, on by default):
// once an app's window is shown where Mutter placed it (and the app has had
// a moment to settle its size). Not dialogs (windows transient for
// another), windows that open maximized or fullscreen, or any in the first
// seconds after the extension starts (at login, restored windows open all
// at once). And to windows coming back from parking (setting
// room-for-returning-windows, on by default): one unparked
// (ParkedWindows.unpark), and those brought back when the maximized window
// that parked them is unmaximized (Declutter.bringBack); one that would
// come back covered stays parked. Undoing a declutter puts everything back
// exactly as it was.

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as G from './geometry.js';
import {parkingEdges} from './config.js';
import {screenOf} from './parking.js';

// How long after it is shown a new window is looked at (ms): apps often
// size themselves just after.
const SETTLE = 200;
// How long after the extension starts new windows are left as they are (ms).
const STARTUP = 10000;

function now() {
    return GLib.get_monotonic_time() / 1000;
}

// The work area of `monitor` as Mutter keeps it on the active workspace:
// without the tiles' strips (see struts.js).
function roomOf(monitor) {
    return G.rect(global.workspace_manager.get_active_workspace().get_work_area_for_monitor(monitor));
}

export class KeepInSight {
    constructor(parking, declutter, settings) {
        this._parking = parking;
        this._declutter = declutter;
        this._settings = settings;
        this._started = now();
        this._watched = new Set();
        this._timeouts = new Set();
        // New windows shown while the overview is open, for when it closes.
        this._waiting = new Set();
        global.display.connectObject('window-created', (display, window) => this._created(window), this);
        // For unpark and bringBack.
        parking.room = this;
        Main.overview.connectObject('hidden', () => {
            const waiting = [...this._waiting];
            this._waiting.clear();
            waiting.forEach(window => this._settle(window));
        }, this);
    }

    destroy() {
        this._parking.room = null;
        global.display.disconnectObject(this);
        Main.overview.disconnectObject(this);
        this._waiting.clear();
        for (const window of this._watched)
            window.disconnectObject(this);
        this._watched.clear();
        for (const id of this._timeouts)
            GLib.source_remove(id);
        this._timeouts.clear();
    }

    _after(ms, callback) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._timeouts.delete(id);
            callback();
            return GLib.SOURCE_REMOVE;
        });
        this._timeouts.add(id);
    }

    _created(window) {
        if (window.is_override_redirect() || now() - this._started < STARTUP)
            return;
        this._watched.add(window);
        const forget = () => {
            window.disconnectObject(this);
            this._watched.delete(window);
        };
        window.connectObject(
            'shown', () => {
                forget();
                this._after(SETTLE, () => this._settle(window));
            },
            'unmanaged', forget, this);
    }

    // A new window, once shown: room for the windows it would bury. With
    // the overview open, once it closes.
    _settle(window) {
        if (!window.get_compositor_private() || !this._settings.get_boolean('room-for-new-windows'))
            return;
        if (Main.overview.visible) {
            this._waiting.add(window);
            return;
        }
        if (window.get_window_type() !== Meta.WindowType.NORMAL || window.get_transient_for() ||
            window.is_skip_taskbar() || !window.allows_move() || window.minimized ||
            window.get_maximize_flags() !== 0 || window.is_fullscreen() || window.is_above() ||
            this._parking.get(window) || Main.sessionMode.isLocked ||
            !window.located_on_workspace(global.workspace_manager.get_active_workspace()))
            return;
        this.makeRoom(window);
    }

    // Whether windows coming back from parking make room (see plan).
    get forReturning() {
        return this._settings.get_boolean('room-for-returning-windows');
    }

    // Where `comers` ([{window, rect}]: windows put at `rect` on `monitor`,
    // new or coming back) are to go so that every window stays in sight.
    // Each, from the bottom one up (in the stacking order, or, with `top`,
    // over all others in the order given), stays at its rect if it leaves
    // each window under it what it shows without the comers (G.keepShowing;
    // a comer under it, what it shows where it was put) and itself shows
    // what it would with only comers over it. Else it goes to the nearest
    // place where it does (G.freeSpot); else, if it covers others too much,
    // they are to be parked, and if it is the one covered, it is. `ignore`:
    // windows left out (one unmaximizing, its size not yet known). Returns
    // {places: Map of each comer to its rect (null: to be parked), park:
    // other windows to park}.
    plan(comers, monitor, {ignore = [], top = false} = {}) {
        const area = roomOf(monitor);
        const planned = new Map(comers.map(({window, rect}) => [window, G.rect(rect)]));
        let stack = this._stack().filter(w => !ignore.includes(w));
        if (top)
            stack = [...stack.filter(w => !planned.has(w)), ...comers.map(({window}) => window)];
        const counts = w => planned.has(w) || (w.get_window_type() === Meta.WindowType.NORMAL &&
            !w.is_skip_taskbar() && !this._parking.isParked(w) && this._parking.monitorOf(w) === monitor);
        const drawn = new Map(stack.map(w => [w, planned.get(w) ?? this._parking.drawnRect(w)]));
        // What each must keep showing: one already there what it shows
        // without the comers, a comer what it shows with only comers over it.
        const need = new Map();
        stack.forEach((w, i) => {
            if (counts(w)) {
                const over = stack.slice(i + 1).filter(o => planned.has(o) === planned.has(w));
                need.set(w, G.keepShowing(G.visibleSize(drawn.get(w), over.map(o => drawn.get(o)), area)));
            }
        });
        const places = new Map();
        const park = new Set();
        const gone = w => park.has(w) || places.get(w) === null;
        const rectOf = w => places.get(w) ?? drawn.get(w);
        for (const window of stack.filter(w => planned.has(w))) {
            const i = stack.indexOf(window);
            const rect = planned.get(window);
            // The windows under it, each with what covers it but this one
            // (no comers yet to be placed).
            const keep = stack.slice(0, i).filter(w => counts(w) && !gone(w) && need.get(w) > 0).map(w => ({
                window: w, rect: rectOf(w), need: need.get(w),
                covers: stack.slice(stack.indexOf(w) + 1)
                    .filter(o => o !== window && !gone(o) && (!planned.has(o) || places.has(o)))
                    .map(rectOf),
            }));
            const self = {covers: stack.slice(i + 1).filter(o => !gone(o)).map(rectOf), need: need.get(window)};
            const covered = r => keep.filter(k => G.visibleSize(k.rect, [...k.covers, r], area) < k.need);
            const shows = r => G.visibleSize(r, self.covers, area) >= self.need;
            if (shows(rect) && !covered(rect).length) {
                places.set(window, rect);
                continue;
            }
            const spot = G.freeSpot({width: rect.width, height: rect.height}, rect, area, area, keep, self);
            if (spot) {
                console.debug(`messy-desk: ${window.get_title()}: to a free spot, leaving the others in sight`);
                places.set(window, spot);
            } else if (!shows(rect)) {
                console.debug(`messy-desk: ${window.get_title()}: no free spot, covered, park it`);
                places.set(window, null);
            } else {
                const under = covered(rect).map(k => k.window);
                console.debug(`messy-desk: ${window.get_title()}: no free spot, park the ${under.length} it covers`);
                places.set(window, rect);
                for (const w of under) {
                    if (planned.has(w))
                        places.set(w, null);
                    else
                        park.add(w);
                }
            }
        }
        return {places, park: [...park]};
    }

    // The windows shown on the active workspace, bottom one first.
    _stack() {
        const workspace = global.workspace_manager.get_active_workspace();
        return global.display.sort_windows_by_stacking(global.get_window_actors()
            .map(a => a.meta_window)
            .filter(w => !w.is_override_redirect() && w.showing_on_its_workspace() &&
                w.located_on_workspace(workspace)));
    }

    // A new window put where it opened (see plan).
    makeRoom(window) {
        const monitor = window.get_monitor();
        const frame = G.rect(window.get_frame_rect());
        const {places, park} = this.plan([{window, rect: frame}], monitor);
        const place = places.get(window);
        if (place === null)
            this.parkAll([window], monitor);
        else if (!G.near(place.x, frame.x) || !G.near(place.y, frame.y))
            this._parking.restore(window, place, {width: frame.width, height: frame.height}, monitor, frame);
        this.parkAll(park, monitor);
    }

    // `windows` (on `monitor`) parked, each at its nearest parking edge.
    parkAll(windows, monitor) {
        const edges = parkingEdges(this._settings);
        if (!edges.length || !windows.length)
            return;
        this._declutter.unmaximize(windows).then(() => {
            for (const w of windows) {
                if (!this._parking.isParked(w) && w.get_compositor_private())
                    this._parking.toParking(w, G.nearestEdge(edges, this._parking.drawnRect(w), screenOf(monitor)),
                        monitor);
            }
        }).catch(e => console.error(`messy-desk: parkAll: ${e}`));
    }
}
