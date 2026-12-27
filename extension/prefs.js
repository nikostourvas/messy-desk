// The settings window, in tabs: where windows park and how close to an edge
// they must come, where they are stashed (as in Glance) and how they shrink
// on the way, and credits (see config.js).

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const EDGES = [
    ['left', 'Left edge', null],
    ['right', 'Right edge', null],
    ['top', 'Top edge', 'Just below the top bar'],
    ['bottom', 'Bottom edge', 'Works best on large screens'],
];

const DIALOGS = "Dialogs, like this settings window, don't shrink, park or stash.";

export default class MessyDeskPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.add(this._parkingPage(settings));
        window.add(this._stashingPage(settings));
        window.add(this._aboutPage());
    }

    _edgeSwitches(settings, prefix, group) {
        for (const [edge, title, subtitle] of EDGES) {
            const row = new Adw.SwitchRow({title});
            if (subtitle)
                row.subtitle = subtitle;
            settings.bind(`${prefix}-${edge}`, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
        }
    }

    // The shortcut that previews the tiles in turn (cycle-tiles); with
    // Shift, backward (cycle-tiles-backward).
    _shortcutRow(settings) {
        const row = new Adw.EntryRow({
            title: 'Preview the tiles in turn (with Shift, backward)',
            text: settings.get_strv('cycle-tiles')[0] ?? '',
            show_apply_button: true,
        });
        row.connect('apply', () => {
            const [ok, key, mods] = Gtk.accelerator_parse(row.text);
            if (!ok || !key) {
                row.add_css_class('error');
                return;
            }
            row.remove_css_class('error');
            settings.set_strv('cycle-tiles', [Gtk.accelerator_name(key, mods)]);
            settings.set_strv('cycle-tiles-backward', [Gtk.accelerator_name(key, mods | Gdk.ModifierType.SHIFT_MASK)]);
            row.text = settings.get_strv('cycle-tiles')[0];
        });
        return row;
    }

    _spinRow(settings, key, title, subtitle, lower, upper, step, digits) {
        const row = new Adw.SpinRow({
            title, subtitle, digits,
            adjustment: new Gtk.Adjustment({lower, upper, step_increment: step, page_increment: step * 5}),
        });
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _parkingPage(settings) {
        const page = new Adw.PreferencesPage({title: 'Parking', icon_name: 'sidebar-show-symbolic'});

        const edges = new Adw.PreferencesGroup({
            title: 'Park At',
            description: 'Drag a window to an edge parking is on at and it becomes a small, live tile ' +
                'there. ' + DIALOGS,
        });
        this._edgeSwitches(settings, 'park', edges);
        page.add(edges);

        const tiles = new Adw.PreferencesGroup({title: 'Tiles'});
        tiles.add(this._spinRow(settings, 'tile-length', 'Tile length along the edge',
            'The most room a tile takes along its edge, in pixels: its height at the left and ' +
            'right, its width at the top and bottom. Tiles are at most 180 px either way.',
            60, 180, 10, 0));
        const attention = new Adw.SwitchRow({
            title: 'Ring a tile that asks for attention',
            subtitle: 'A ring in the accent color, until the window gets it (GNOME\'s "is ready", or an ' +
                'urgent window).',
        });
        settings.bind('tile-attention', attention, 'active', Gio.SettingsBindFlags.DEFAULT);
        tiles.add(attention);
        const titleDot = new Adw.SwitchRow({
            title: 'Dot a tile whose title changed',
            subtitle: 'Since you last looked at it (previewed, unparked or focused), as a chat or mail ' +
                'window\'s title does with news.',
        });
        settings.bind('tile-title-dot', titleDot, 'active', Gio.SettingsBindFlags.DEFAULT);
        tiles.add(titleDot);
        const fit = new Adw.SwitchRow({
            title: 'Resize windows too large for the screen when previewed',
            subtitle: 'A window bigger than the screen (say, left from a larger monitor) is resized to ' +
                'fit when its tile is previewed, instead of being shown shrunk and blurry. It keeps ' +
                'that size when it comes back.',
        });
        settings.bind('fit-large-windows', fit, 'active', Gio.SettingsBindFlags.DEFAULT);
        tiles.add(fit);
        tiles.add(this._shortcutRow(settings));
        page.add(tiles);

        const minimize = new Adw.PreferencesGroup({title: 'Minimizing and Maximizing'});
        const parks = new Adw.SwitchRow({
            title: 'Minimize parks windows',
            subtitle: 'The minimize button and Super+H park a window at the nearest side edge parking ' +
                'is on at (else at the top or bottom) instead of hiding it, as in Glance. A tile, a ' +
                'fullscreen window or a dialog minimizes as usual.',
        });
        settings.bind('minimize-parks', parks, 'active', Gio.SettingsBindFlags.DEFAULT);
        minimize.add(parks);
        const others = new Adw.SwitchRow({
            title: 'Maximize parks the other windows',
            subtitle: 'Maximizing a window (its maximize button, a title bar double-click, Super+Up) ' +
                'parks the other windows on its screen, so they stay in sight as tiles beside it ' +
                'instead of being covered. Unmaximizing or closing it brings back those still parked. ' +
                'Windows kept on top stay as they are. Off, the windows it covers are still parked ' +
                'while "Park buried windows" is on, but don\'t come back with it.',
        });
        settings.bind('maximize-parks', others, 'active', Gio.SettingsBindFlags.DEFAULT);
        minimize.add(others);
        page.add(minimize);

        const sight = new Adw.PreferencesGroup({
            title: 'Keep Windows in Sight',
            description: 'A window put over others must leave each what it shows: one well in sight ' +
                '(120 px) stays so, one showing only a strip keeps at least 32 px.',
        });
        const newWindows = new Adw.SwitchRow({
            title: 'Make room for new windows',
            subtitle: 'A window that opens over others so that one would show less moves to the ' +
                'nearest place where they keep it; with no such place, those windows are parked. Not ' +
                'dialogs, or windows that open maximized or fullscreen.',
        });
        settings.bind('room-for-new-windows', newWindows, 'active', Gio.SettingsBindFlags.DEFAULT);
        sight.add(newWindows);
        const returning = new Adw.SwitchRow({
            title: 'Make room for windows coming back',
            subtitle: 'The same for a window unparked, or brought back when the maximized window that ' +
                'parked it is unmaximized. One that would come back covered by a window opened ' +
                'meanwhile stays parked.',
        });
        settings.bind('room-for-returning-windows', returning, 'active', Gio.SettingsBindFlags.DEFAULT);
        sight.add(returning);
        const buried = new Adw.SwitchRow({
            title: 'Park buried windows',
            subtitle: 'A window that the windows over it leave showing less than a 32 px strip is ' +
                'parked, whatever put them there: a window moved, resized or raised over it (a click, ' +
                'Alt+Tab), by you or by its app. Nothing else moves. Not under a fullscreen window.',
        });
        settings.bind('park-buried-windows', buried, 'active', Gio.SettingsBindFlags.DEFAULT);
        sight.add(buried);
        const fullscreen = new Adw.SwitchRow({
            title: 'Fullscreen windows get a workspace of their own',
            subtitle: 'A window going fullscreen over others moves to a new workspace just to the right ' +
                'of its own, and back when it leaves fullscreen (or closes). Not when switching ' +
                'workspaces would hide windows on another monitor.',
        });
        settings.bind('fullscreen-own-workspace', fullscreen, 'active', Gio.SettingsBindFlags.DEFAULT);
        sight.add(fullscreen);
        page.add(sight);

        const zone = new Adw.PreferencesGroup({title: 'Dragging'});
        zone.add(this._spinRow(settings, 'zone-percent', 'Edge zone width',
            'How close to an edge the pointer must come for a dragged window to shrink to tile ' +
            'size and park, in percent of the screen width', 1, 20, 0.5, 1));
        page.add(zone);

        const animations = new Adw.PreferencesGroup({title: 'Animations'});
        const patch = new Adw.SwitchRow({
            title: 'Tiles in overview and workspace switches',
            subtitle: "Parked windows stay tiles when switching workspaces and grow from their edge " +
                "in the overview. This changes GNOME's own animations: turn it off if a GNOME " +
                'update breaks them.',
        });
        settings.bind('patch-overview', patch, 'active', Gio.SettingsBindFlags.DEFAULT);
        animations.add(patch);
        page.add(animations);
        return page;
    }

    _stashingPage(settings) {
        const page = new Adw.PreferencesPage({title: 'Stashing', icon_name: 'view-restore-symbolic'});

        const edges = new Adw.PreferencesGroup({
            title: 'Stash At',
            description: 'As in Glance for KDE: a window dragged toward an edge stashing is on at ' +
                'shrinks as its own edge nears the screen edge. Dropped there, it stays as small as it ' +
                'is, still usable (a stash). Where parking is on too, dropping it in the edge zone ' +
                'parks it. ' + DIALOGS,
        });
        this._edgeSwitches(settings, 'stash', edges);
        page.add(edges);

        const shrinking = new Adw.PreferencesGroup({title: 'Shrinking'});
        const start = this._spinRow(settings, 'glance-zone-percent', 'Start shrinking at',
            "The window's edge's distance from the screen edge, in percent of the screen width " +
            '(height for the top and bottom)', 5, 50, 1, 0);
        shrinking.add(start);
        shrinking.add(this._spinRow(settings, 'glance-smallest-percent', 'Shrink down to',
            'The smallest a window gets before the edge zone, and in the Super+triple-click grid, ' +
            'in percent of its full size', 15, 90, 5, 0));
        page.add(shrinking);

        const hovering = new Adw.PreferencesGroup({title: 'Hovering'});
        const grow = new Adw.SwitchRow({
            title: 'Grow stashes to full size when hovered',
            subtitle: 'Rest the pointer on a stash and it grows to its full size, as a tile does; leave ' +
                'and it shrinks back. One you just dropped waits until the pointer has left it once.',
        });
        settings.bind('stash-previews', grow, 'active', Gio.SettingsBindFlags.DEFAULT);
        hovering.add(grow);
        page.add(hovering);

        const shaking = new Adw.PreferencesGroup({title: 'Shaking'});
        const scatter = new Adw.SwitchRow({
            title: 'Shake stashes instead of parking',
            subtitle: 'Shaking a window (or Super+double-clicking the desktop) puts the other windows ' +
                'in a stash at each side stashing is on at, beside any tiles, as in Glance, instead ' +
                'of parking them',
        });
        settings.bind('scatter-stashes', scatter, 'active', Gio.SettingsBindFlags.DEFAULT);
        shaking.add(scatter);
        page.add(shaking);

        // Where shrinking starts and shaking only matter with stashing on
        // somewhere; the smallest size also sets the Super+triple-click grid's
        // (see declutter.js), which stashes anyway.
        const sync = () => {
            const on = EDGES.some(([edge]) => settings.get_boolean(`stash-${edge}`));
            start.sensitive = shaking.sensitive = on;
        };
        for (const [edge] of EDGES)
            settings.connect(`changed::stash-${edge}`, sync);
        sync();
        return page;
    }

    // Credit to Glance, which inspired this extension.
    _aboutPage() {
        const page = new Adw.PreferencesPage({title: 'About', icon_name: 'help-about-symbolic'});
        const credit = new Adw.PreferencesGroup({
            title: 'Inspired by Glance',
            description: 'Messy Desk started as a GNOME version of Glance, created by Scott Jenson, ' +
                'and was called Glance for GNOME. It builds on his ideas and some of his code, and ' +
                'has since gone its own way.',
        });
        credit.add(this._linkRow('Glance for KDE Plasma, by Scott Jenson', 'https://github.com/scottjenson/Glance'));
        page.add(credit);

        const port = new Adw.PreferencesGroup({
            title: 'This extension',
            description: 'MIT License. Copyright (c) 2026 Scott Jenson (Glance) and Nikos Tourvas ' +
                '(Messy Desk).',
        });
        port.add(this._linkRow('Messy Desk', this.metadata.url));
        page.add(port);
        return page;
    }

    _linkRow(title, uri) {
        const row = new Adw.ActionRow({title, subtitle: uri, activatable: true});
        row.add_suffix(new Gtk.Image({icon_name: 'adw-external-link-symbolic'}));
        row.connect('activated', () => new Gtk.UriLauncher({uri}).launch(row.get_root(), null, null));
        return row;
    }
}
