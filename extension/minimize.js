// Minimize parks (a setting, on by default, as in Glance): minimizing a
// window (its minimize button, Super+H, a dock) parks it instead, at the
// nearest side edge parking is on at (else the nearer of the top and bottom),
// keeping its place along it, as a drag there would. A maximized window is
// parked at its own (unmaximized) size. A tile minimizes as usual (hidden;
// it comes back a tile), and so does a fullscreen window, a dialog, or any
// window with no edge to park at.
//
// Mutter hides a minimized window only later, when it next works out what
// shows: unminimized as soon as it is marked minimized, it never goes (no
// minimize animation), and glides to its tile. Focus moves on, as it would
// have (see _focusNext).

import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as G from './geometry.js';
import {parkingEdges} from './config.js';
import {sizeChanged} from './declutter.js';
import {screenOf} from './parking.js';

export class MinimizeParks {
    constructor(parking, settings) {
        this._parking = parking;
        this._settings = settings;
        this._windows = new Set();
        this._laters = new Set();
        this._destroyed = false;
        global.display.connectObject('window-created', (display, window) => this._watch(window), this);
        for (const actor of global.get_window_actors())
            this._watch(actor.meta_window);
    }

    destroy() {
        this._destroyed = true;
        global.display.disconnectObject(this);
        for (const window of this._windows)
            window.disconnectObject(this);
        this._windows.clear();
        for (const later of this._laters)
            global.compositor.get_laters().remove(later);
        this._laters.clear();
    }

    _watch(window) {
        if (window.is_override_redirect() || this._windows.has(window))
            return;
        this._windows.add(window);
        window.connectObject(
            'notify::minimized', () => this._minimized(window),
            'unmanaged', () => {
                window.disconnectObject(this);
                this._windows.delete(window);
            }, this);
    }

    // The edge `window` parks at when minimized: of the side edges parking
    // is on at (else the top and bottom), the one nearest its middle.
    _edgeFor(window, monitor) {
        return G.nearestEdge(parkingEdges(this._settings), this._parking.drawnRect(window), screenOf(monitor));
    }

    // Focus goes where minimizing `window` would send it: to the topmost
    // window on its workspace but tiles (and it), else nowhere.
    _focusNext(window) {
        const workspace = global.workspace_manager.get_active_workspace();
        const time = global.get_current_time();
        const next = global.display.sort_windows_by_stacking(workspace.list_windows()).reverse()
            .find(w => w !== window && w.get_window_type() === Meta.WindowType.NORMAL && !w.minimized &&
                w.showing_on_its_workspace() && !this._parking.isParked(w));
        if (next)
            next.focus(time);
        else
            global.display.unset_input_focus(time);
    }

    async _minimized(window) {
        if (!window.minimized || !this._settings.get_boolean('minimize-parks') ||
            window.get_window_type() !== Meta.WindowType.NORMAL || window.is_fullscreen() ||
            this._parking.isParked(window) || Main.sessionMode.isLocked)
            return;
        const monitor = this._parking.monitorOf(window);
        const edge = this._edgeFor(window, monitor);
        if (edge === null)
            return;
        console.debug(`messy-desk: ${window.get_title()}: minimized, park it instead`);
        window.unminimize();
        // Once Mutter is done minimizing it (with Super+H, it may give the
        // window focus again on the way).
        const later = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._laters.delete(later);
            if (window.has_focus())
                this._focusNext(window);
            return false;
        });
        this._laters.add(later);
        if (window.get_maximize_flags() !== 0) {
            window.unmaximize();
            await sizeChanged(window);
            if (this._destroyed || !this._windows.has(window) || window.minimized)
                return;
        }
        this._parking.toParking(window, edge, monitor);
    }
}
