// A window that opens fullscreen, for fullscreen-workspace.js.
// Run: dev/open.sh gjs -m "$PWD/dev/tests/fullscreen-app.js"
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

Gtk.init();
const loop = new GLib.MainLoop(null, false);
const window = new Gtk.Window({title: 'Starts fullscreen', default_width: 400, default_height: 300});
window.set_child(new Gtk.Label({label: 'Opened fullscreen'}));
window.connect('close-request', () => {
    loop.quit();
    return false;
});
window.fullscreen();
window.present();
loop.run();
