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
// exactly as it was. Windows this extension pushes out of the tiles'
// strips (struts.js) make room as windows coming back do, each keeping what
// it showed before.
//
// And whatever else leaves a window buried (setting park-buried-windows, on
// by default): a window moved, resized or raised over it (a click, Alt+Tab),
// by hand or by its app. Once things settle, every window on the active
// workspace that the windows over it leave less than G.minVisible showing
// (when it would show more without them: not one just pushed off screen) is
// parked; nothing else moves. Only an app's own windows bury others, not
// the ones that pop up over them for a moment (dialogs, windows transient
// for another, utility and splash windows, those kept off the taskbar).
// Not while a grab, the overview, a modal (the
// window switcher), a new window still to be placed, or a tile on the move
// or previewed is under way; nor under a fullscreen window (its tile would
// be hidden too) or in the first seconds after the extension starts.

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as G from './geometry.js';
import {parkingEdges} from './config.js';
import {screenOf, workAreaOf} from './parking.js';

// How long after it is shown a new window is looked at (ms): apps often
// size themselves just after.
const SETTLE = 200;
// How long after the extension starts new windows are left as they are (ms).
const STARTUP = 10000;
// How long things must be still before buried windows are looked for (ms).
const STILL = 300;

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
        // New windows watched until shown (their own signal owner, apart
        // from _track's).
        this._watched = new Set();
        this._newWindows = {};
        this._timeouts = new Set();
        // New windows shown while the overview is open, for when it closes.
        this._waiting = new Set();
        // New windows shown, still to be placed (see _settle).
        this._settling = new Set();
        // Windows whose moves and resizes are watched (see _queueCheck).
        this._tracked = new Set();
        this._grabbing = false;
        this._checkId = 0;
        global.display.connectObject(
            'window-created', (display, window) => {
                this._created(window);
                this._track(window);
            },
            'grab-op-begin', () => {
                this._grabbing = true;
            },
            'grab-op-end', () => {
                this._grabbing = false;
                this._queueCheck();
            },
            'restacked', () => this._queueCheck(),
            this);
        global.workspace_manager.connectObject('active-workspace-changed', () => this._queueCheck(), this);
        settings.connectObject('changed::park-buried-windows', () => this._queueCheck(), this);
        for (const actor of global.get_window_actors())
            this._track(actor.meta_window);
        this._after(STARTUP, () => this._queueCheck());
        // For unpark and bringBack.
        parking.room = this;
        Main.overview.connectObject('hidden', () => {
            const waiting = [...this._waiting];
            this._waiting.clear();
            waiting.forEach(window => this._settle(window));
            this._queueCheck();
        }, this);
    }

    destroy() {
        this._parking.room = null;
        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        this._settings.disconnectObject(this);
        Main.overview.disconnectObject(this);
        this._waiting.clear();
        this._settling.clear();
        for (const window of this._watched)
            window.disconnectObject(this._newWindows);
        for (const window of this._tracked)
            window.disconnectObject(this);
        this._watched.clear();
        this._tracked.clear();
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
            window.disconnectObject(this._newWindows);
            this._watched.delete(window);
        };
        window.connectObject(
            'shown', () => {
                forget();
                this._settling.add(window);
                this._after(SETTLE, () => {
                    this._settling.delete(window);
                    this._settle(window);
                });
            },
            'unmanaged', forget, this._newWindows);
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
        if (this._applies(window) && !this._parking.get(window))
            this.makeRoom(window);
    }

    // Whether room is made for `window`: an app's own (not a dialog), not
    // minimized, maximized, fullscreen or kept on top, on the active
    // workspace.
    _applies(window) {
        return window.get_window_type() === Meta.WindowType.NORMAL && !window.get_transient_for() &&
            !window.is_skip_taskbar() && window.allows_move() && !window.minimized &&
            window.get_maximize_flags() === 0 && !window.is_fullscreen() && !window.is_above() &&
            !Main.sessionMode.isLocked &&
            window.located_on_workspace(global.workspace_manager.get_active_workspace());
    }

    // A window's moves and resizes (by hand or by its app) watched.
    _track(window) {
        if (window.is_override_redirect() || this._tracked.has(window))
            return;
        this._tracked.add(window);
        window.connectObject(
            'position-changed', () => this._queueCheck(),
            'size-changed', () => this._queueCheck(),
            'unmanaged', () => {
                window.disconnectObject(this);
                this._tracked.delete(window);
                this._queueCheck();
            }, this);
    }

    // Buried windows looked for once things are still for STILL ms.
    _queueCheck() {
        if (this._checkId) {
            GLib.source_remove(this._checkId);
            this._timeouts.delete(this._checkId);
        }
        this._checkId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, STILL, () => {
            this._timeouts.delete(this._checkId);
            this._checkId = 0;
            this._check();
            return GLib.SOURCE_REMOVE;
        });
        this._timeouts.add(this._checkId);
    }

    // Whether `window` is parked when buried: an app's own (not a dialog),
    // not minimized, fullscreen or kept on top, nor a tile or a stash.
    _buriable(window) {
        return window.get_window_type() === Meta.WindowType.NORMAL && !window.get_transient_for() &&
            !window.is_skip_taskbar() && window.allows_move() && !window.minimized &&
            !window.is_fullscreen() && !window.is_above() && !this._parking.get(window);
    }

    // Whether `window` buries those under it (see the top): an app's own,
    // not one that pops up for a moment.
    _buries(window) {
        return window.get_window_type() === Meta.WindowType.NORMAL && !window.get_transient_for() &&
            !window.is_skip_taskbar();
    }

    // The windows on the active workspace that those over them bury, parked
    // (see the top). From the top one down, so that one parked no longer
    // counts over those under it.
    _check() {
        if (!this._settings.get_boolean('park-buried-windows') || Main.overview.visible ||
            Main.sessionMode.isLocked)
            return;
        if (this._grabbing || Main.modalCount > 0 || this._settling.size || this._parking.busy() ||
            now() - this._started < STARTUP) {
            this._queueCheck();
            return;
        }
        const stack = this._stack();
        const parked = new Map();
        for (let i = stack.length - 1; i >= 0; i--) {
            const window = stack[i];
            if (!this._buriable(window))
                continue;
            const monitor = this._parking.monitorOf(window);
            const area = roomOf(monitor);
            const rect = this._parking.drawnRect(window);
            const above = stack.slice(i + 1).filter(w => this._buries(w) &&
                !parked.get(this._parking.monitorOf(w))?.includes(w));
            if (G.visibleSize(rect, [], area) < G.minVisible ||
                above.some(w => w.is_fullscreen() && this._parking.monitorOf(w) === monitor) ||
                G.visibleSize(rect, above.map(w => this._parking.drawnRect(w)), area) >= G.minVisible)
                continue;
            console.debug(`messy-desk: ${window.get_title()}: buried, park it`);
            if (!parked.has(monitor))
                parked.set(monitor, []);
            parked.get(monitor).push(window);
        }
        for (const [monitor, windows] of parked)
            this.parkAll(windows, monitor);
    }

    // Where `window` is going: its target while going back to full size.
    _placed(window) {
        const parked = this._parking.get(window);
        return parked?.restoring ? G.rect(parked.shown) : G.rect(window.get_frame_rect());
    }

    // Windows moved out of the tiles' strips as they came (struts.js;
    // `before`, a Map: where windows were drawn): those that moved make room
    // as windows coming back do (see plan), each what it showed before kept.
    pushed(before) {
        const byMonitor = new Map();
        for (const [window, was] of before) {
            if (!window.get_compositor_private() || this._parking.isParked(window) ||
                this._parking.isStashed(window) || !this._applies(window))
                continue;
            const rect = this._placed(window);
            if (G.near(rect.x, was.x) && G.near(rect.y, was.y) && G.near(rect.width, was.width) &&
                G.near(rect.height, was.height))
                continue;
            const monitor = this._parking.monitorOf(window);
            if (!byMonitor.has(monitor))
                byMonitor.set(monitor, []);
            byMonitor.get(monitor).push({window, rect});
        }
        for (const [monitor, comers] of byMonitor) {
            // Before the strips came: GNOME Shell's work area.
            const {places, park} = this.plan(comers, monitor, {before, wasArea: G.rect(workAreaOf(monitor))});
            const parkToo = [];
            for (const {window, rect} of comers) {
                const place = places.get(window);
                if (place === null)
                    parkToo.push(window);
                else if (!G.near(place.x, rect.x) || !G.near(place.y, rect.y))
                    this._parking.restore(window, place, {width: rect.width, height: rect.height}, monitor,
                        this._parking.drawnRect(window));
            }
            this.parkAll([...park, ...parkToo], monitor);
        }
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
    // windows left out (one unmaximizing, its size not yet known).
    // `before` (a Map): where windows were (pushed out of a strip); what each
    // must keep showing is then what it
    // showed there (inside `wasArea`, the work area then). Returns {places: Map of each comer to its rect (null: to
    // be parked), park: other windows to park}.
    plan(comers, monitor, {ignore = [], top = false, before = null, wasArea = null} = {}) {
        const area = roomOf(monitor);
        const planned = new Map(comers.map(({window, rect}) => [window, G.rect(rect)]));
        let stack = this._stack().filter(w => !ignore.includes(w));
        if (top)
            stack = [...stack.filter(w => !planned.has(w)), ...comers.map(({window}) => window)];
        const counts = w => planned.has(w) || (w.get_window_type() === Meta.WindowType.NORMAL &&
            !w.is_skip_taskbar() && !this._parking.isParked(w) && this._parking.monitorOf(w) === monitor);
        const drawn = new Map(stack.map(w => [w, planned.get(w) ?? this._parking.drawnRect(w)]));
        // What each must keep showing: what it showed before (with
        // `before`), else one already there what it shows without the
        // comers, a comer what it shows with only comers over it.
        const was = w => before?.get(w) ?? drawn.get(w);
        const need = new Map();
        stack.forEach((w, i) => {
            if (!counts(w))
                return;
            const above = stack.slice(i + 1);
            if (before)
                need.set(w, G.keepShowing(G.visibleSize(was(w), above.map(was), wasArea ?? area)));
            else
                need.set(w, G.keepShowing(G.visibleSize(drawn.get(w), above.filter(o => planned.has(o) === planned.has(w))
                    .map(o => drawn.get(o)), area)));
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
