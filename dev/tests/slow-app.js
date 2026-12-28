// A window that opens maximized and takes its time to redraw at a new size
// (400 ms, as an app still starting up does), for dev/tests/drag-maximized.js.
// Titled "Slow".
// Run: dev/open.sh gjs -m dev/tests/slow-app.js
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: 'io.github.nikostourvas.MessyDeskSlow'});
app.connect('activate', () => {
    const window = new Gtk.ApplicationWindow({application: app, title: 'Slow',
        default_width: 900, default_height: 600});
    window.maximize();
    window.connect('notify::maximized', () => GLib.usleep(400000));
    window.present();
});
app.run([]);
