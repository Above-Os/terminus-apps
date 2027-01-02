#!/bin/bash
set -eu
# Keep the same Unity save path as the image, with a writable, disposable HOME.
mkdir -p "$HOME/.config/unity3d/IronGate" /run/valheim
ln -sfn /config "$HOME/.config/unity3d/IronGate/Valheim"

# A partial permission failure must not silently replace an existing world.
for path in /config /opt/valheim /config/worlds{,_local} /config/backups \
            /config/{admin,banned,permitted}list.txt /opt/valheim/{dl,server}; do
    if [[ -e "$path" && ( ! -r "$path" || ! -w "$path" || ( -d "$path" && ! -x "$path" ) ) ]]; then
        echo "Valheim needs read/write access to $path as UID 1000" >&2
        exit 1
    fi
done
for dir in /config/worlds{,_local}; do
    for save in "$dir/$WORLD_NAME"{,.db,.fwl}; do
        [[ -e "$save" ]] || continue
        if ! blocked=$(find "$save" \( ! -readable -o ! -writable -o \( -type d ! -executable \) \) -print -quit) || [[ -n "$blocked" ]]; then
            echo "Check UID 1000 access to the existing world: ${blocked:-$save}" >&2
            exit 1
        fi
    done
done
exec /usr/bin/tini -- /usr/local/bin/supervisord -c /usr/local/etc/supervisord.conf
