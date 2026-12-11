// Each tile shows its app's icon, as the overview's window previews do:
// hanging over the tile's bottom edge (ICON_BELOW of it below), but kept on
// its screen (tiles at the bottom). The icon is a child of the window's actor: it moves
// with the tile, and a window over the tile covers it too. Scaled against the
// tile's scale, it stays one size and sharp. It isn't reactive, so clicks go
// through it to the window. It fades out while the tile is previewed.
//
// Two marks tell what happened in a tile meanwhile (settings
// tile-attention, tile-title-dot): a ring in the accent color around a
// tile whose window asks for attention (GNOME's "is ready" or an urgent
// window), until it gets it; and a dot on the icon of one whose title
// changed since it was last looked at (previewed, unparked or focused),
// as a chat or a mail window's does with news. Like the icon, they belong
// to the window's actor.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as G from './geometry.js';

const ICON_SIZE = G.iconSize;
// The part of an icon below its tile's bottom edge (tiles in a column are
// that much further apart, see G.lineGap).
const ICON_BELOW = G.iconBelow;
// Room around the icon: on a tile shorter than it and this, it shrinks.
const ICON_MARGIN = 6;
// The title dot, over the icon's top right corner.
const DOT_SIZE = 14;
// The attention ring, as drawn (px), and its corners.
const RING_WIDTH = 3;
const RING_RADIUS = 8;

// A workspace switch's copies of tiles, which have the tile's scale (see
// overview.js).
const tileCopies = new Set();

export function addTileCopy(clone) {
    tileCopies.add(clone);
    clone.connect('destroy', () => tileCopies.delete(clone));
}

const TileMark = GObject.registerClass(
class TileMark extends St.Widget {
    // Other copies of the window (the overview's, which have their own icon,
    // and Alt+Tab's) don't have the tile's scale: there it would come out
    // huge.
    vfunc_paint(context) {
        if (tileCopies.size > 0 || !this.is_in_clone_paint())
            super.vfunc_paint(context);
    }
});

function fade(actor, show) {
    if (actor.shown === show)
        return;
    actor.shown = show;
    actor.ease({
        opacity: show ? 255 : 0,
        duration: G.animationTime,
        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
    });
}

export class TileIcons {
    constructor(settings) {
        this._settings = settings;
        // Per window: its icon (with the dot), ring, whether it is shown as
        // a tile, and whether its title changed since it was looked at.
        this._marks = new Map();
        const refresh = () => {
            for (const [window, mark] of this._marks)
                this._refresh(window, mark);
        };
        settings.connectObject('changed::tile-attention', refresh, 'changed::tile-title-dot', refresh, this);
    }

    destroy() {
        this._settings.disconnectObject(this);
        for (const window of [...this._marks.keys()])
            this.remove(window);
    }

    // Puts `window`'s icon at the bottom of its tile, drawn at (x, y) at
    // `scale`, and its ring around it, fading in or out as `show` says (not
    // shown: looked at, so no news since).
    update(window, x, y, scale, show) {
        const actor = window.get_compositor_private();
        const mark = this._marks.get(window) ?? (show && actor ? this._create(window, actor) : null);
        if (!mark)
            return;
        // The actor is at the buffer's top-left (see draw.js).
        const frame = window.get_frame_rect();
        const buffer = window.get_buffer_rect();
        const width = frame.width * scale;
        const height = frame.height * scale;
        // Smaller only on a tile too short for it.
        const fit = Math.min(1, height / (ICON_SIZE + 2 * ICON_MARGIN));
        const size = ICON_SIZE * fit;
        // On whole pixels, to stay sharp. Hanging partly below the tile, as
        // in GNOME's overview, but kept on its screen.
        const screen = global.display.get_monitor_geometry(Math.max(0, window.get_monitor()));
        const left = Math.round(x + (width - size) / 2);
        const top = Math.round(Math.min(y + height - size * (1 - ICON_BELOW), screen.y + screen.height - size));
        mark.icon.set_scale(fit / scale, fit / scale);
        mark.icon.set_position((left - x) / scale + frame.x - buffer.x, (top - y) / scale + frame.y - buffer.y);
        mark.ring.set_position(frame.x - buffer.x, frame.y - buffer.y);
        mark.ring.set_size(frame.width, frame.height);
        const style = `border: ${Math.max(1, Math.round(RING_WIDTH / scale))}px solid -st-accent-color; ` +
            `border-radius: ${Math.round(RING_RADIUS / scale)}px;`;
        if (mark.style !== style) {
            mark.style = style;
            mark.ring.set_style(style);
        }
        mark.show = show;
        if (!show)
            mark.changed = false;
        this._refresh(window, mark);
    }

    remove(window) {
        const mark = this._marks.get(window);
        if (!mark)
            return;
        this._marks.delete(window);
        window.disconnectObject(this);
        mark.icon.destroy();
        mark.ring.destroy();
    }

    // Whether `window`'s tile shows the attention ring, and the title dot.
    marks(window) {
        const mark = this._marks.get(window);
        return {attention: !!mark?.ring.shown, titleChanged: !!mark?.dot.visible && !!mark?.icon.shown};
    }

    _refresh(window, mark) {
        fade(mark.icon, mark.show);
        fade(mark.ring, mark.show && this._settings.get_boolean('tile-attention') &&
            (window.demands_attention || window.urgent));
        mark.dot.visible = mark.changed && this._settings.get_boolean('tile-title-dot');
    }

    _create(window, actor) {
        const app = Shell.WindowTracker.get_default().get_window_app(window);
        if (!app)
            return null;
        const texture = app.create_icon_texture(ICON_SIZE);
        texture.add_style_class_name?.('icon-dropshadow');
        const icon = new TileMark({opacity: 0, width: ICON_SIZE, height: ICON_SIZE});
        icon.add_child(texture);
        const dot = new St.Widget({
            visible: false, width: DOT_SIZE, height: DOT_SIZE,
            x: ICON_SIZE - DOT_SIZE + 2, y: -2,
            style: `background-color: -st-accent-color; border-radius: ${DOT_SIZE / 2}px; ` +
                'border: 2px solid rgba(0, 0, 0, 0.6);',
        });
        icon.add_child(dot);
        const ring = new TileMark({opacity: 0});
        actor.add_child(ring);
        actor.add_child(icon);
        const mark = {icon, dot, ring, show: false, changed: false, style: null};
        this._marks.set(window, mark);
        // They also go when the actor does.
        icon.connect('destroy', () => {
            if (this._marks.get(window) === mark)
                this.remove(window);
        });
        const refresh = () => this._refresh(window, mark);
        window.connectObject(
            'notify::title', () => {
                // News only while a tile, and not being worked in.
                if (mark.show && !window.has_focus()) {
                    mark.changed = true;
                    refresh();
                }
            },
            'notify::appears-focused', () => {
                if (window.appears_focused) {
                    mark.changed = false;
                    refresh();
                }
            },
            'notify::demands-attention', refresh,
            'notify::urgent', refresh,
            this);
        return mark;
    }
}
