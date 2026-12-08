// A window that opens a menu and a dialog of its own, for
// dev/tests/preview-popups.js: its left half is a button that opens a modal
// dialog (transient for it, like Zotero's "New Subcollection"), its right
// half opens a context menu where it is right-clicked (like Chrome's and
// Thunderbird's). 800x600, titled "Popups".
// Run: dev/open.sh gjs -m dev/tests/popup-app.js (X11=1 for an X11 one)
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: 'io.github.nikostourvas.MessyDeskPopups'});
app.connect('activate', () => {
    const window = new Gtk.ApplicationWindow({application: app, title: 'Popups',
        default_width: 800, default_height: 600});
    const box = new Gtk.Box({homogeneous: true});
    const open = new Gtk.Button({label: 'Dialog'});
    open.connect('clicked', () => {
        const dialog = new Gtk.Window({title: 'New Subcollection', transient_for: window, modal: true,
            default_width: 360, default_height: 160});
        const close = new Gtk.Button({label: 'Close', margin_top: 40, margin_bottom: 40,
            margin_start: 40, margin_end: 40});
        close.connect('clicked', () => dialog.close());
        dialog.set_child(close);
        dialog.present();
    });
    box.append(open);

    const area = new Gtk.Label({label: 'Right-click for a menu'});
    const menu = new Gio.Menu();
    for (const label of ['First', 'Second', 'Third', 'Fourth', 'Fifth'])
        menu.append(label, 'app.noop');
    app.add_action(new Gio.SimpleAction({name: 'noop'}));
    const popover = Gtk.PopoverMenu.new_from_model(menu);
    popover.set_parent(area);
    popover.set_has_arrow(false);
    const click = new Gtk.GestureClick({button: 3});
    click.connect('pressed', (gesture, n, x, y) => {
        const rect = new Gdk.Rectangle({x, y, width: 1, height: 1});
        popover.set_pointing_to(rect);
        popover.popup();
    });
    area.add_controller(click);
    box.append(area);

    window.set_child(box);
    window.present();
});
app.run([]);
