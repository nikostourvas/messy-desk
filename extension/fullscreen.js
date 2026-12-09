// Fullscreen windows get a workspace of their own (setting
// fullscreen-own-workspace, on by default), so that they hide no other
// window: a window going fullscreen (or opening fullscreen) over others on
// its monitor moves to a new workspace put just to the right of its own,
// shown at once if its own was. Leaving fullscreen, it goes back to its
// workspace, and the view with it if it was on its new one; closing it while
// fullscreen goes back too (unless other windows were opened there
// meanwhile). The new workspace, left empty, is removed.
//
// Not when switching workspaces would hide windows on another monitor
// (workspaces spanning every monitor, GNOME's workspaces-only-on-primary
// off): the fullscreen window then covers only those on its own monitor.
// Windows on every workspace (or, with workspaces only on the primary
// monitor, on another monitor) stay as they are. A fullscreen window moved
// to another workspace by hand stays there; if its workspace is gone when
// it leaves fullscreen, it stays where it is.

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// ms: a tile going fullscreen is let go first (ParkedWindows._apply).
const SETTLE = 100;
// ms: the empty workspace removed once the switch away has played.
const CLEANUP = 600;

// Whether `workspace` is still there.
function exists(workspace) {
    const manager = global.workspace_manager;
    for (let i = 0; i < manager.get_n_workspaces(); i++) {
        if (manager.get_workspace_by_index(i) === workspace)
            return true;
    }
    return false;
}

export class FullscreenWorkspaces {
    constructor(parking, settings) {
        this._parking = parking;
        this._settings = settings;
        // Per window moved: {from: its workspace, to: the new one}.
        this._moved = new Map();
        this._watched = new Set();
        this._timeouts = new Set();
        // While this moves a window itself.
        this._moving = false;
        global.display.connectObject('window-created', (display, window) => this._watch(window, false), this);
        for (const actor of global.get_window_actors())
            this._watch(actor.meta_window, true);
    }

    destroy() {
        global.display.disconnectObject(this);
        for (const window of this._watched)
            window.disconnectObject(this);
        this._watched.clear();
        this._moved.clear();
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

    // `shown`: already on screen (then only a later change counts).
    _watch(window, shown) {
        if (window.is_override_redirect() || this._watched.has(window))
            return;
        this._watched.add(window);
        const state = {fullscreen: window.is_fullscreen(), shown};
        window.connectObject(
            'notify::fullscreen', () => this._changed(window, state),
            'shown', () => {
                if (state.shown)
                    return;
                // Opened fullscreen.
                state.shown = true;
                state.fullscreen = window.is_fullscreen();
                if (state.fullscreen)
                    this._after(SETTLE, () => this._enter(window));
            },
            'workspace-changed', () => this._workspaceChanged(window),
            // Before it leaves its workspace (not a move by hand).
            'unmanaging', () => this._closed(window),
            this);
    }

    _changed(window, state) {
        const fullscreen = window.is_fullscreen();
        if (fullscreen === state.fullscreen)
            return;
        state.fullscreen = fullscreen;
        if (!state.shown)
            return;
        if (fullscreen)
            this._after(SETTLE, () => this._enter(window));
        else
            this._leave(window);
    }

    // Whether `window`, fullscreen on `workspace`, covers other windows on
    // its monitor, and switching away hides none on another.
    _hides(window, workspace) {
        const monitor = window.get_monitor();
        const others = workspace.list_windows().filter(w => w !== window && !w.is_override_redirect() &&
            w.get_window_type() === Meta.WindowType.NORMAL && !w.is_skip_taskbar() && !w.is_on_all_workspaces() &&
            w.showing_on_its_workspace() && w.find_root_ancestor() !== window);
        const on = w => this._parking.monitorOf(w);
        return others.some(w => on(w) === monitor) && !others.some(w => on(w) !== monitor);
    }

    _enter(window) {
        if (!window.get_compositor_private() || !window.is_fullscreen() || this._moved.has(window) ||
            !this._settings.get_boolean('fullscreen-own-workspace') || Main.sessionMode.isLocked ||
            window.get_window_type() !== Meta.WindowType.NORMAL || window.is_on_all_workspaces() ||
            window.is_skip_taskbar())
            return;
        const from = window.get_workspace();
        if (!from || !this._hides(window, from))
            return;
        const manager = global.workspace_manager;
        const shown = manager.get_active_workspace() === from;
        const time = global.get_current_time();
        this._moving = true;
        const to = manager.append_new_workspace(false, time);
        manager.reorder_workspace(to, from.index() + 1);
        window.change_workspace(to);
        this._moving = false;
        this._moved.set(window, {from, to});
        if (shown)
            to.activate_with_focus(window, time);
    }

    _leave(window) {
        const moved = this._moved.get(window);
        if (!moved)
            return;
        this._moved.delete(window);
        const {from, to} = moved;
        const manager = global.workspace_manager;
        if (window.get_workspace() !== to || !exists(from))
            return;
        const shown = manager.get_active_workspace() === to;
        this._moving = true;
        window.change_workspace(from);
        this._moving = false;
        if (shown && Main.sessionMode.isLocked)
            from.activate(global.get_current_time());
        else if (shown)
            from.activate_with_focus(window, global.get_current_time());
        this._dropLater(to);
    }

    // Moved to another workspace by hand: it stays there.
    _workspaceChanged(window) {
        const moved = this._moved.get(window);
        if (this._moving || !moved || window.get_workspace() === moved.to)
            return;
        this._moved.delete(window);
        this._dropLater(moved.to);
    }

    _closed(window) {
        window.disconnectObject(this);
        this._watched.delete(window);
        const moved = this._moved.get(window);
        this._moved.delete(window);
        if (!moved)
            return;
        const manager = global.workspace_manager;
        const {from, to} = moved;
        if (manager.get_active_workspace() === to && exists(from) &&
            !this._windowsOn(to, window).length)
            from.activate(global.get_current_time());
        this._dropLater(to);
    }

    // The windows of `workspace` alone (not those on every workspace), but
    // `except`.
    _windowsOn(workspace, except = null) {
        return workspace.list_windows().filter(w => w !== except && !w.is_override_redirect() &&
            !w.is_on_all_workspaces());
    }

    // `workspace` removed if left empty (GNOME's dynamic workspaces may have
    // done it already, or keep it as the empty last one).
    _dropLater(workspace) {
        this._after(CLEANUP, () => {
            const manager = global.workspace_manager;
            if (!exists(workspace) || manager.get_active_workspace() === workspace ||
                this._windowsOn(workspace).length ||
                [...this._moved.values()].some(m => m.to === workspace))
                return;
            if (Meta.prefs_get_dynamic_workspaces() && workspace.index() === manager.get_n_workspaces() - 1)
                return;
            manager.remove_workspace(workspace, global.get_current_time());
        });
    }
}
