#!/bin/bash
# Installs (or updates) the extension in the real session from a fresh
# bundle (dev/pack.sh); GNOME loads it at the next login. The first time,
# it is also enabled, and the extension's name before the rename (Glance for
# GNOME), if installed, is uninstalled: that turns it off at once, so until
# the next login neither runs. Settings carry over (same settings path).
set -euo pipefail
dev=$(dirname "$(readlink -f "$0")")
uuid=$(sed -n 's/.*"uuid": *"\([^"]*\)".*/\1/p' "$dev/../extension/metadata.json")
old=glance-gnome@nikostourvas.github.io
"$dev/pack.sh" >/dev/null
gnome-extensions install --force "$dev/../dist/$uuid.shell-extension.zip"
if gnome-extensions info "$old" >/dev/null 2>&1; then
    gnome-extensions uninstall "$old"
    echo "uninstalled $old (renamed $uuid)"
fi
enabled=$(gsettings get org.gnome.shell enabled-extensions)
if [[ $enabled != *"'$uuid'"* ]]; then
    if [[ $enabled == *"[]" ]]; then
        enabled="['$uuid']"
    else
        enabled="${enabled%]}, '$uuid']"
    fi
    gsettings set org.gnome.shell enabled-extensions "$enabled"
    echo "enabled $uuid"
fi
echo "installed; log out and back in to load it"
