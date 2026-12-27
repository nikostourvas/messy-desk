// Hover previews: hovering a parking tile grows it in place to its app's
// real size (1:1, so sharp and as easy to use as at full size; shrunk only
// if it is larger than the screen; Glance grows it 2.5x), against its
// screen edge, centered on its spot. The
// other tiles in its line (a column at a side, a row at the top or bottom) move
// aside, so the pointer can roam the preview (Glance leaves them under
// it). The first preview opens after previewDelay; moving onto another tile
// switches at once; leaving shrinks it after previewGrace, unless a menu or
// dialog of it is open (it stays under it until that closes). A tile another
// window covers under the pointer (a fullscreen video, say) doesn't open:
// hovering there is hovering that window. Glance's kwin/previews.cpp and
// docs/hover-previews.md.
//
// Stashes too, if setting stash-previews is on (Glance leaves them small):
// one grows to its real size around the pointer, so that what was under it
// stays there as far as the work area allows, over whatever is beside it
// (nothing moves aside). They are large and in the way, so one opens only
// once the pointer rests on it for previewDelay (give or take restSlack),
// and one just dropped only after the pointer has left it once. Shrunk
// again, it goes back under the windows that were over it, unless it was
// given the focus meanwhile.
//
// X11 apps get clicks where their frame is, at 1:1, not where they are
// drawn. So that a stash or tile of one can be used as drawn, small, its
// (invisible) frame follows the pointer over it: placed so that the
// point of the app under the pointer is the one drawn there. It stays put
// while a button is held, so a press, drag and release go to one place.
// (A preview is drawn at 1:1, so its frame is simply under it.)
//
// From the keyboard (settings cycle-tiles, Super+G, and cycle-tiles-backward,
// Super+Shift+G): the tiles of the pointer's monitor are previewed in turn
// (the left column, the top row, the right column, the bottom row; Super+G
// on, Super+Shift+G back). As with Alt+Tab, while Super is held G (or the
// arrow keys) goes on, Enter brings the previewed window back (unparks it)
// and Esc closes the preview, focus going back where it was; letting go of
// Super leaves the preview open, its window focused, to work in. Such a
// preview stays wherever the pointer is, until another window is focused
// (or the pointer previews another tile).

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as G from './geometry.js';
import {POPUP_TYPES, frameRect} from './draw.js';
import {screenOf, workAreaOf} from './parking.js';

const BUTTONS = Clutter.ModifierType.BUTTON1_MASK | Clutter.ModifierType.BUTTON2_MASK |
    Clutter.ModifierType.BUTTON3_MASK | Clutter.ModifierType.BUTTON4_MASK | Clutter.ModifierType.BUTTON5_MASK;

function contains(r, x, y) {
    return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
}

function isX11(window) {
    return window.get_client_type() === Meta.WindowClientType.X11;
}

export class HoverPreviews {
    constructor(parking, settings) {
        this._parking = parking;
        this._settings = settings;
        // A preview opened from the keyboard: the window, and the one focused
        // before the first; and the keyboard grab while Super is held.
        this._keyboard = null;
        this._grab = null;
        // Windows resized to fit while previewed (see _open), watched under
        // their own owner.
        this._fitted = {};
        this._fittedWindows = new Set();
        // The previewed window, the one the pointer waits on to open and
        // where that wait began, and the tiles moved aside for the preview.
        this._preview = null;
        this._candidate = null;
        this._restedAt = null;
        this._aside = new Set();
        // The windows that were over the previewed stash.
        this._above = null;
        // Menus and dialogs of the preview watched for closing (see
        // _heldOpenBy).
        this._watched = new Set();
        this._recheck = 0;
        this._openTimer = 0;
        this._closeTimer = 0;
        global.backend.get_cursor_tracker().connectObject(
            'position-invalidated', () => this._update(), this);
        global.display.connectObject('notify::focus-window', () => this._focusChanged(), this);
        // The handler gets the binding last (after the key event, which
        // GNOME versions pass or not).
        const binding = args => args.find(a => a instanceof Meta.KeyBinding) ?? null;
        Main.wm.addKeybinding('cycle-tiles', settings, Meta.KeyBindingFlags.NONE, Shell.ActionMode.NORMAL,
            (...args) => this._cycle(false, binding(args)));
        Main.wm.addKeybinding('cycle-tiles-backward', settings, Meta.KeyBindingFlags.NONE, Shell.ActionMode.NORMAL,
            (...args) => this._cycle(true, binding(args)));
    }

    destroy() {
        Main.wm.removeKeybinding('cycle-tiles');
        Main.wm.removeKeybinding('cycle-tiles-backward');
        this._endGrab();
        for (const window of this._fittedWindows)
            window.disconnectObject(this._fitted);
        this._fittedWindows.clear();
        global.display.disconnectObject(this);
        global.backend.get_cursor_tracker().disconnectObject(this);
        for (const w of this._watched)
            w.disconnectObject(this);
        this._watched.clear();
        if (this._recheck)
            GLib.source_remove(this._recheck);
        this._stopOpen();
        this._stopClose();
        this._clearAside();
        this._preview = this._candidate = this._keyboard = null;
    }

    // The previewed window, if it still is one (a drag or close ends it
    // elsewhere; its column then goes back home).
    _current() {
        if (this._preview && !this._parking.get(this._preview)?.preview) {
            this._preview = null;
            this._above = null;
            this._clearAside();
        }
        if (this._keyboard && this._keyboard.window !== this._preview)
            this._keyboard = null;
        return this._preview;
    }

    // Whether `window` can be previewed: a tile, or, with the setting, a
    // stash.
    _previewable(window) {
        return this._parking.isParked(window) ||
            (this._parking.isStashed(window) && this._settings.get_boolean('stash-previews'));
    }

    // The parking tile drawn at (x, y) (where it is headed: home, or moved
    // aside), half the gap around it included (G.lineGap: its icon's
    // overhang too) so moving along the column never falls between two; or
    // the stash there (see _previewable). Where they overlap (a crowded
    // line), the one on top.
    _iconAt(x, y) {
        const workspace = global.workspace_manager.get_active_workspace();
        const found = [];
        for (const [window, parked] of this._parking.entries()) {
            if (!this._previewable(window) || window.minimized || !window.located_on_workspace(workspace))
                continue;
            const spot = parked.aside ?? parked.shown;
            const gap = parked.stash ? 0 : G.lineGap(parked.edge);
            if (contains({...spot, y: spot.y - gap / 2, height: spot.height + gap}, x, y))
                found.push(window);
        }
        if (found.length < 2)
            return found[0] ?? null;
        // Within one: those it actually covers first, then the top.
        const inside = found.filter(w => contains(this._parking.get(w).aside ?? this._parking.get(w).shown, x, y));
        return global.display.sort_windows_by_stacking(inside.length ? inside : found).at(-1);
    }

    // The menus, dialogs and tooltips `window` has open: shown windows
    // transient for it (or for one of them); X11 menus may not say whose
    // they are (or even that they are menus), so also menus and
    // override-redirect windows of its process that don't.
    _ownWindows(window) {
        const workspace = global.workspace_manager.get_active_workspace();
        return global.get_window_actors().map(a => a.meta_window).filter(w => w !== window &&
            w.showing_on_its_workspace() && w.located_on_workspace(workspace) &&
            (w.find_root_ancestor() === window ||
             (!w.get_transient_for() && (w.is_override_redirect() || POPUP_TYPES.has(w.get_window_type())) &&
              w.get_pid() === window.get_pid())));
    }

    // Whether a window other than a tile, or than the menus and dialogs of
    // `window`, is drawn over `window` at (x, y): above it in the stack, its
    // drawing there.
    _coveredAt(window, x, y) {
        const workspace = global.workspace_manager.get_active_workspace();
        const own = new Set(this._ownWindows(window));
        const windows = global.display.sort_windows_by_stacking(global.get_window_actors()
            .map(a => a.meta_window)
            .filter(w => w === window || (w.showing_on_its_workspace() && w.located_on_workspace(workspace) &&
                !this._parking.isParked(w) && !own.has(w))));
        return windows.slice(windows.indexOf(window) + 1)
            .some(w => contains(this._parking.drawnRect(w), x, y));
    }

    // Whether the preview of `window` stays whatever the pointer does: while
    // a menu or dialog of it is open (not just a tooltip), so it opens, over
    // the window at full size, and can be used. When the last one goes, the
    // pointer decides again.
    _heldOpenBy(window) {
        const own = this._ownWindows(window).filter(w => w.get_window_type() !== Meta.WindowType.TOOLTIP);
        for (const w of own) {
            if (this._watched.has(w))
                continue;
            this._watched.add(w);
            w.connectObject('unmanaged', () => {
                w.disconnectObject(this);
                this._watched.delete(w);
                if (!this._recheck)
                    this._recheck = this._after(50, () => {
                        this._recheck = 0;
                        this._update();
                    });
            }, this);
        }
        return own.length > 0;
    }

    // The stash or tile of an X11 app drawn at (x, y), if no other window
    // is over it there.
    _x11HeldAt(x, y) {
        const workspace = global.workspace_manager.get_active_workspace();
        const windows = global.display.sort_windows_by_stacking(global.get_window_actors()
            .map(a => a.meta_window)
            .filter(w => !w.minimized && w.located_on_workspace(workspace) &&
                w.get_window_type() === Meta.WindowType.NORMAL));
        for (const window of windows.reverse()) {
            if (!contains(this._parking.drawnRect(window), x, y))
                continue;
            const held = this._parking.isStashed(window) || this._parking.isParked(window);
            // A preview's frame is put under it by setPreview.
            return held && isX11(window) && !this._parking.get(window).preview ? window : null;
        }
        return null;
    }

    // Moves the frame of the X11 stash or tile `window` so that the point of the
    // app under the pointer (x, y) is the one drawn there.
    _alignX11(window, x, y) {
        const drawn = this._parking.drawnRect(window);
        const frame = frameRect(window);
        const scale = drawn.width / frame.width;
        const frameX = Math.round(x - (x - drawn.x) / scale);
        const frameY = Math.round(y - (y - drawn.y) / scale);
        if (frameX !== frame.x || frameY !== frame.y)
            window.move_frame(true, frameX, frameY);
    }

    // On every pointer motion: open, switch or close previews. Anywhere on
    // the preview, it stays.
    _update() {
        const preview = this._current();
        const [x, y, mods] = global.get_pointer();
        if ((mods & BUTTONS) !== 0 || global.display.is_grabbed() || Main.overview.visible ||
            Main.sessionMode.isLocked) {
            this._stopOpen();
            return;
        }
        for (const [, parked] of this._parking.entries()) {
            if (parked.fresh && !contains(parked.shown, x, y))
                parked.fresh = false;
        }
        const held = this._x11HeldAt(x, y);
        if (held)
            this._alignX11(held, x, y);
        if (preview && (this._heldOpenBy(preview) ||
            (contains(this._parking.get(preview).preview, x, y) && !this._coveredAt(preview, x, y)))) {
            this._stopOpen();
            this._stopClose();
            return;
        }
        let icon = this._iconAt(x, y);
        if (icon && this._coveredAt(icon, x, y))
            icon = null;
        const stash = icon && this._parking.isStashed(icon);
        if (stash && icon !== preview && this._parking.get(icon).fresh)
            icon = null;
        if (!icon || (stash && icon !== preview)) {
            // A keyboard preview stays wherever the pointer is.
            if (preview && !this._closeTimer && this._keyboard?.window !== preview)
                this._closeTimer = this._after(G.previewGrace, () => {
                    this._closeTimer = 0;
                    const current = this._current();
                    if (current)
                        this._close(current);
                });
        } else {
            this._stopClose();
        }
        if (!icon) {
            this._stopOpen();
            this._candidate = null;
        } else if (icon === preview) {
            this._stopOpen();
        } else if (preview && !stash) {
            this._stopOpen();
            this._open(icon);
        } else if (icon !== this._candidate || !this._openTimer ||
            (stash && Math.hypot(x - this._restedAt[0], y - this._restedAt[1]) > G.restSlack)) {
            // Over a stash, moving on starts the wait again.
            this._stopOpen();
            this._candidate = icon;
            this._restedAt = [x, y];
            this._openTimer = this._after(G.previewDelay, () => {
                this._openTimer = 0;
                const [px, py] = global.get_pointer();
                if (this._candidate && this._previewable(this._candidate) &&
                    !this._coveredAt(this._candidate, px, py))
                    this._open(this._candidate);
            });
        }
    }

    // The app at its real size (no taller than the work area, no wider than
    // the screen; at 1:1 its frame goes there too, see
    // ParkedWindows.setPreview), against its edge, centered along it on its
    // spot (where it is now, home or aside), but moved to leave room for at
    // least one tile of its line on each side, as long as the pointer stays
    // on it (unless opened from the keyboard); on whole pixels, so the frame
    // can go there too. A stash's: around the pointer (see the top), in the
    // work area.
    _previewRect(window, keyboard = false) {
        const parked = this._parking.get(window);
        const {edge} = parked;
        const screen = screenOf(parked.monitor);
        const area = workAreaOf(parked.monitor);
        const frame = this._parking.sizeOf(window);
        const spot = parked.aside ?? parked.shown;
        const scale = Math.min(1, area.height / frame.height, screen.width / frame.width);
        const rect = {width: frame.width * scale, height: frame.height * scale};
        if (parked.stash) {
            const [x, y] = global.get_pointer();
            const along = (at, start, length) => G.clamp((at - start) / length, 0, 1);
            rect.x = x - along(x, spot.x, spot.width) * rect.width;
            rect.y = y - along(y, spot.y, spot.height) * rect.height;
            const kept = G.keptIn(rect, area);
            return {...rect, x: Math.round(kept.x), y: Math.round(kept.y)};
        }
        // Across its line: against the edge.
        if (edge === G.Edge.TOP)
            rect.y = area.y;
        else if (edge === G.Edge.BOTTOM)
            rect.y = area.y + area.height - rect.height;
        else
            rect.x = edge === G.Edge.LEFT ? spot.x : spot.x + spot.width - rect.width;

        // Along it: centered on its spot, leaving room for a tile on each
        // side, the pointer on it.
        const {pos, size} = G.lineAxis(edge);
        const bounds = G.lineBounds(edge, screen, area);
        const line = this._parking.lineOf(window);
        const index = line.indexOf(window);
        const room = windows => windows.length
            ? Math.max(...windows.map(w => this._parking.get(w).shown[size])) + G.lineGap(edge)
            : 0;
        const low = bounds.start + room(line.slice(0, index));
        const high = bounds.start + bounds.length - room(line.slice(index + 1)) - rect[size];
        let start = spot[pos] + spot[size] / 2 - rect[size] / 2;
        if (low <= high)
            start = G.clamp(start, low, high);
        if (!keyboard) {
            const [pointerX, pointerY] = global.get_pointer();
            const pointer = pos === 'x' ? pointerX : pointerY;
            const margin = 20;
            start = G.clamp(start, pointer + margin - rect[size], pointer - margin);
        }
        rect[pos] = G.clamp(start, bounds.start, Math.max(bounds.start, bounds.start + bounds.length - rect[size]));
        return {...rect, x: Math.round(rect.x), y: Math.round(rect.y)};
    }

    _open(window, keyboard = false) {
        this._stopClose();
        const old = this._current();
        if (old && old !== window) {
            this._parking.setPreview(old, null);
            this._backUnder(old);
        }
        this._candidate = null;
        if (!keyboard)
            this._keyboard = null;
        // Too large for the screen (left from a larger one): resized to fit,
        // so as not to be drawn smaller.
        if (this._settings.get_boolean('fit-large-windows') && this._parking.fitToScreen(window)) {
            // Its preview follows the size it ends up with.
            window.connectObject('size-changed', () => {
                if (this._current() !== window)
                    return;
                const fitted = this._previewRect(window, this._keyboard?.window === window);
                this._parking.setPreview(window, fitted);
                if (this._parking.isParked(window))
                    this._moveAside(window, fitted);
            }, this._fitted);
            this._fittedWindows.add(window);
        }
        const rect = this._previewRect(window, keyboard);
        this._parking.setPreview(window, rect);
        this._preview = window;
        if (this._parking.isStashed(window)) {
            const stack = this._stack();
            this._above = new Set(stack.slice(stack.indexOf(window) + 1));
            window.raise();
            this._clearAside();
        } else {
            window.raise();
            this._moveAside(window, rect);
        }
    }

    // The windows shown on the active workspace, from the bottom up.
    _stack() {
        const workspace = global.workspace_manager.get_active_workspace();
        return global.display.sort_windows_by_stacking(global.get_window_actors()
            .map(a => a.meta_window)
            .filter(w => !w.is_override_redirect() && w.showing_on_its_workspace() &&
                w.located_on_workspace(workspace)));
    }

    // A stash whose preview closed, under the windows that were over it
    // before (raised over it, the order otherwise kept), unless it, or a
    // dialog of it, has the focus: then it was clicked, and stays on top.
    _backUnder(window) {
        const above = this._above;
        this._above = null;
        const focus = global.display.focus_window;
        if (!above || focus === window || focus?.find_root_ancestor() === window)
            return;
        const stack = this._stack();
        const at = stack.indexOf(window);
        const under = stack.slice(0, Math.max(0, at)).filter(w => above.has(w));
        if (!under.length)
            return;
        for (const w of [...under, ...stack.slice(at + 1)])
            w.raise();
    }

    _close(window) {
        if (this._fittedWindows.delete(window))
            window.disconnectObject(this._fitted);
        this._parking.setPreview(window, null);
        this._backUnder(window);
        if (window === this._preview)
            this._preview = null;
        if (this._keyboard?.window === window)
            this._keyboard = null;
        this._clearAside();
    }

    // The tiles to preview from the keyboard, in turn: on the pointer's
    // monitor and the active workspace, the left column (top to bottom),
    // the top row, the right column and the bottom row (left to right).
    _keyboardOrder() {
        const monitor = global.display.get_current_monitor();
        return [G.Edge.LEFT, G.Edge.TOP, G.Edge.RIGHT, G.Edge.BOTTOM]
            .flatMap(edge => this._parking.line(edge, monitor))
            .filter(w => !w.minimized);
    }

    // Super+G (or Super+Shift+G, `backward`): the next tile's preview, its
    // window focused once Super is let go (see the top).
    _cycle(backward, binding) {
        if (Main.overview.visible || Main.sessionMode.isLocked)
            return;
        const tiles = this._keyboardOrder();
        if (!tiles.length)
            return;
        const current = this._keyboard && this._current() === this._keyboard.window ? this._keyboard.window : null;
        const at = current ? tiles.indexOf(current) : -1;
        const step = backward ? -1 : 1;
        const index = at < 0 ? (backward ? tiles.length - 1 : 0) : (at + step + tiles.length) % tiles.length;
        this._keyboardOpen(tiles[index]);
        if (!this._grab)
            this._startGrab(binding?.get_mask() ?? 0);
    }

    _keyboardOpen(window) {
        const before = this._keyboard?.before ?? global.display.focus_window;
        this._stopOpen();
        this._stopClose();
        this._open(window, true);
        this._keyboard = {window, before};
    }

    // While the binding's modifiers (`mask`) are held, keys go to the
    // previews (as with Alt+Tab); let go, the preview's window is focused.
    _startGrab(mask) {
        const [, , mods] = global.get_pointer();
        if (!mask || !(mods & mask)) {
            this._finish();
            return;
        }
        const actor = new St.Widget({reactive: true, can_focus: true, width: 1, height: 1, opacity: 0});
        Main.uiGroup.add_child(actor);
        const grab = Main.pushModal(actor, {actionMode: Shell.ActionMode.SYSTEM_MODAL});
        // GNOME 51's grabs only tell whether they were taken away.
        const held = typeof grab.get_seat_state === 'function'
            ? (grab.get_seat_state() & Clutter.GrabState.KEYBOARD) !== 0
            : !grab.is_revoked();
        if (!held) {
            Main.popModal(grab);
            actor.destroy();
            this._finish();
            return;
        }
        this._grab = {actor, grab, mask};
        actor.connect('key-press-event', (a, event) => this._keyPressed(event));
        actor.connect('key-release-event', (a, event) => this._keyReleased(event));
        actor.grab_key_focus();
        // Let go meanwhile?
        const [, , now] = global.get_pointer();
        if (!(now & mask))
            this._finish();
    }

    _endGrab() {
        if (!this._grab)
            return;
        const {actor, grab} = this._grab;
        this._grab = null;
        Main.popModal(grab);
        actor.destroy();
    }

    _keyPressed(event) {
        const key = event.get_key_symbol();
        const shift = (event.get_state() & Clutter.ModifierType.SHIFT_MASK) !== 0;
        if (key === Clutter.KEY_g || key === Clutter.KEY_G || key === Clutter.KEY_Tab ||
            key === Clutter.KEY_ISO_Left_Tab) {
            this._step(shift || key === Clutter.KEY_ISO_Left_Tab);
        } else if (key === Clutter.KEY_Right || key === Clutter.KEY_Down) {
            this._step(false);
        } else if (key === Clutter.KEY_Left || key === Clutter.KEY_Up) {
            this._step(true);
        } else if (key === Clutter.KEY_Return || key === Clutter.KEY_KP_Enter) {
            this._bringBack();
        } else if (key === Clutter.KEY_Escape) {
            this._cancel();
        }
        return Clutter.EVENT_STOP;
    }

    _keyReleased(event) {
        const state = event.get_state();
        // The released key is still in the event's state.
        const released = {
            [Clutter.KEY_Super_L]: Clutter.ModifierType.MOD4_MASK,
            [Clutter.KEY_Super_R]: Clutter.ModifierType.MOD4_MASK,
            [Clutter.KEY_Alt_L]: Clutter.ModifierType.MOD1_MASK,
            [Clutter.KEY_Alt_R]: Clutter.ModifierType.MOD1_MASK,
            [Clutter.KEY_Control_L]: Clutter.ModifierType.CONTROL_MASK,
            [Clutter.KEY_Control_R]: Clutter.ModifierType.CONTROL_MASK,
        }[event.get_key_symbol()] ?? 0;
        if (this._grab && !((state & ~released) & this._grab.mask))
            this._finish();
        return Clutter.EVENT_STOP;
    }

    _step(backward) {
        const tiles = this._keyboardOrder();
        const current = this._keyboard?.window;
        if (!tiles.length || !current)
            return;
        const at = tiles.indexOf(current);
        const step = backward ? -1 : 1;
        this._keyboardOpen(tiles[at < 0 ? 0 : (at + step + tiles.length) % tiles.length]);
    }

    // Super let go: the previewed window focused, its preview open.
    _finish() {
        this._endGrab();
        const window = this._keyboard?.window;
        if (window && this._current() === window)
            window.activate(global.get_current_time());
    }

    // Enter: the previewed window back (unparked, see ParkedWindows.unpark).
    _bringBack() {
        const window = this._keyboard?.window;
        this._endGrab();
        this._keyboard = null;
        if (!window || this._current() !== window)
            return;
        this._close(window);
        this._parking.unpark(window);
    }

    // Esc: the preview closed, focus back where it was.
    _cancel() {
        const keyboard = this._keyboard;
        this._endGrab();
        this._keyboard = null;
        if (!keyboard)
            return;
        if (this._current() === keyboard.window)
            this._close(keyboard.window);
        if (keyboard.before && keyboard.before !== keyboard.window && keyboard.before.get_compositor_private())
            keyboard.before.activate(global.get_current_time());
    }

    // Focus on a window other than the keyboard preview's (or its menus and
    // dialogs) closes it.
    _focusChanged() {
        const keyboard = this._keyboard;
        const focus = global.display.focus_window;
        if (!keyboard || this._grab || !focus || focus === keyboard.window ||
            focus.find_root_ancestor() === keyboard.window)
            return;
        this._keyboard = null;
        if (this._current() === keyboard.window)
            this._close(keyboard.window);
    }

    // The other tiles of the previewed window's line, before and after the
    // preview `rect` (above and below it in a column, left and right of it
    // in a row), in their order, G.lineGap apart, closing up if
    // there isn't room, never onto the preview unless there's no room at
    // all.
    _moveAside(window, rect) {
        const parked = this._parking.get(window);
        const {pos, size} = G.lineAxis(parked.edge);
        const bounds = G.lineBounds(parked.edge, screenOf(parked.monitor), workAreaOf(parked.monitor));
        const end = bounds.start + bounds.length;
        const line = this._parking.lineOf(window);
        const index = line.indexOf(window);
        const places = new Map();
        const lineGap = G.lineGap(parked.edge);
        const stack = (windows, from, room, forward) => {
            const sizes = windows.map(w => this._parking.get(w).shown[size]);
            const total = sizes.reduce((a, b) => a + b, 0);
            const gap = windows.length > 1 && total + lineGap * (windows.length - 1) > room
                ? (room - total) / (windows.length - 1)
                : lineGap;
            let edge = from;
            windows.forEach((w, i) => {
                const spot = this._parking.get(w).shown;
                let start = forward ? edge : edge - sizes[i];
                start = G.clamp(start, bounds.start, Math.max(bounds.start, end - sizes[i]));
                places.set(w, {...spot, [pos]: start});
                edge = forward ? start + sizes[i] + gap : start - gap;
            });
        };
        const before = rect[pos] - lineGap;
        const after = rect[pos] + rect[size] + lineGap;
        stack(line.slice(0, index).reverse(), before, before - bounds.start, false);
        stack(line.slice(index + 1), after, end - after, true);

        this._parking.setAside(window, null);
        for (const w of this._aside) {
            if (!places.has(w))
                this._parking.setAside(w, null);
        }
        this._aside = new Set(places.keys());
        for (const [w, place] of places)
            this._parking.setAside(w, place);
    }

    _clearAside() {
        for (const w of this._aside)
            this._parking.setAside(w, null);
        this._aside.clear();
    }

    _after(ms, callback) {
        return GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            callback();
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopOpen() {
        if (this._openTimer)
            GLib.source_remove(this._openTimer);
        this._openTimer = 0;
    }

    _stopClose() {
        if (this._closeTimer)
            GLib.source_remove(this._closeTimer);
        this._closeTimer = 0;
    }
}
