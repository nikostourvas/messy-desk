// Keeping windows in sight (setting room-for-new-windows, on by default): a
// window put over others must leave each what it shows (G.keepShowing: one
// well in sight stays so, one showing a strip keeps it). If it doesn't, it
// moves to the nearest place where it does (G.freeSpot), inside the work
// area as Mutter keeps it (without the tiles' strips); with no such place,
// the windows it would cover too much are parked, each at its nearest
// parking edge (see config.parkingEdges).
//
// Applies to new windows: once an app's window is shown where Mutter
// placed it (and the app has had a moment to settle its size). Not dialogs
// (windows transient for another), windows that open maximized or
// fullscreen, or any in the first seconds after the extension starts (at
// login, restored windows open all at once).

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
        Main.overview.connectObject('hidden', () => {
            const waiting = [...this._waiting];
            this._waiting.clear();
            waiting.forEach(window => this._settle(window));
        }, this);
    }

    destroy() {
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

    // The windows under `window` that it covers too much (see
    // G.keepShowing), and those under it to keep showing (see G.freeSpot),
    // on its monitor and the active workspace.
    _under(window, monitor) {
        const workspace = global.workspace_manager.get_active_workspace();
        const stack = global.display.sort_windows_by_stacking(global.get_window_actors()
            .map(a => a.meta_window)
            .filter(w => !w.is_override_redirect() && w.showing_on_its_workspace() &&
                w.located_on_workspace(workspace)));
        const area = roomOf(monitor);
        const at = stack.indexOf(window);
        const buried = [], keep = [];
        stack.slice(0, Math.max(0, at)).forEach((w, i) => {
            if (w.get_window_type() !== Meta.WindowType.NORMAL || w.is_skip_taskbar() ||
                this._parking.isParked(w) || this._parking.monitorOf(w) !== monitor)
                return;
            const rect = this._parking.drawnRect(w);
            const covers = stack.slice(i + 1).filter(o => o !== window).map(o => this._parking.drawnRect(o));
            const need = G.keepShowing(G.visibleSize(rect, covers, area));
            if (!need)
                return; // hidden by others anyway
            keep.push({rect, covers});
            if (G.visibleSize(rect, [...covers, this._parking.drawnRect(window)], area) < need)
                buried.push(w);
        });
        return {buried, keep, area};
    }

    // Room for the windows `window` covers too much: it moves to a free
    // spot, or they are parked.
    makeRoom(window) {
        const monitor = window.get_monitor();
        const {buried, keep, area} = this._under(window, monitor);
        if (!buried.length)
            return;
        const frame = G.rect(window.get_frame_rect());
        const spot = G.freeSpot({width: frame.width, height: frame.height}, frame, area, area, keep);
        if (spot) {
            console.debug(`messy-desk: ${window.get_title()}: to a free spot, leaving the others in sight`);
            this._parking.restore(window, spot, {width: frame.width, height: frame.height}, monitor, frame);
            return;
        }
        const edges = parkingEdges(this._settings);
        if (!edges.length)
            return;
        console.debug(`messy-desk: ${window.get_title()}: no free spot, park the ${buried.length} it covers`);
        this._declutter.unmaximize(buried).then(() => {
            for (const w of buried) {
                if (!this._parking.isParked(w) && w.get_compositor_private())
                    this._parking.toParking(w, G.nearestEdge(edges, this._parking.drawnRect(w), screenOf(monitor)),
                        monitor);
            }
        }).catch(e => console.error(`messy-desk: makeRoom: ${e}`));
    }
}
