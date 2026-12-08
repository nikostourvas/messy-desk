// Maximize parks the others (a setting, on by default): maximizing a window
// (its maximize button, a title bar double-click, Super+Up) parks the
// other windows on its monitor, as shaking does (see Declutter.parkOthers),
// so that it covers none of them: they stay in sight as tiles beside it
// (the work area leaves out the tiles' strips, see struts.js). Windows kept
// on top stay. Unmaximizing it (minimizing it too, which parks it) or
// closing it brings back those it parked that are still tiles, as they were
// (Declutter.bringBack). Only a window already shown being maximized, not
// one that opens maximized; and nothing when this extension maximizes or
// unmaximizes windows itself (undoing a declutter, parking the others).

import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class MaximizeParks {
    constructor(declutter, settings) {
        this._declutter = declutter;
        this._settings = settings;
        // Per window watched: whether it is maximized (both ways), has been
        // shown, and the windows its maximizing parked (as parkOthers
        // returned them), until it is unmaximized.
        this._windows = new Map();
        global.display.connectObject('window-created', (display, window) => this._watch(window, false), this);
        for (const actor of global.get_window_actors())
            this._watch(actor.meta_window, true);
    }

    destroy() {
        global.display.disconnectObject(this);
        for (const window of this._windows.keys())
            window.disconnectObject(this);
        this._windows.clear();
    }

    _watch(window, shown) {
        if (window.is_override_redirect() || this._windows.has(window))
            return;
        const state = {maximized: isMaximized(window), shown, parked: null};
        this._windows.set(window, state);
        const changed = () => this._changed(window, state);
        window.connectObject(
            'notify::maximized-horizontally', changed,
            'notify::maximized-vertically', changed,
            'shown', () => {
                state.shown = true;
            },
            'unmanaged', () => {
                window.disconnectObject(this);
                this._windows.delete(window);
                // Closed while maximized: as if unmaximized.
                if (state.parked && !Main.sessionMode.isLocked)
                    this._declutter.bringBack(state.parked, window);
            }, this);
    }

    _changed(window, state) {
        const maximized = isMaximized(window);
        if (maximized === state.maximized)
            return;
        state.maximized = maximized;
        const parked = state.parked;
        state.parked = null;
        if (this._declutter.undoing || this._declutter.unmaximizing || Main.sessionMode.isLocked)
            return;
        if (!maximized) {
            if (parked)
                this._declutter.bringBack(parked, window);
            return;
        }
        if (!state.shown || !this._settings.get_boolean('maximize-parks') ||
            window.get_window_type() !== Meta.WindowType.NORMAL || window.minimized ||
            !window.located_on_workspace(global.workspace_manager.get_active_workspace()))
            return;
        this._declutter.parkOthers(window).then(result => {
            // Unless unmaximized meanwhile.
            if (result && state.maximized && this._windows.get(window) === state)
                state.parked = result;
        }).catch(e => console.error(`messy-desk: parkOthers: ${e}`));
    }
}

function isMaximized(window) {
    return window.get_maximize_flags() === Meta.MaximizeFlags.BOTH;
}
