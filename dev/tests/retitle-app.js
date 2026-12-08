// A window titled "Retitle", for dev/tests/tile-marks.js: its title changes
// (to "Retitle 1", "Retitle 2", ...) when its app's action `retitle` is
// activated over D-Bus (org.gtk.Actions on io.github.nikostourvas.MessyDeskRetitle),
// or 5 s after its button is clicked (time to look elsewhere).
// Run: dev/open.sh gjs -m dev/tests/retitle-app.js
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: 'io.github.nikostourvas.MessyDeskRetitle'});
let window = null;
let count = 0;
const retitle = new Gio.SimpleAction({name: 'retitle'});
retitle.connect('activate', () => window?.set_title(`Retitle ${++count}`));
app.add_action(retitle);
app.connect('activate', () => {
    window = new Gtk.ApplicationWindow({application: app, title: 'Retitle', default_width: 640, default_height: 480});
    const button = new Gtk.Button({label: 'Retitle in 5 s', halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER});
    button.connect('clicked', () => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
        retitle.activate(null);
        return GLib.SOURCE_REMOVE;
    }));
    window.set_child(button);
    window.present();
});
app.run([]);
