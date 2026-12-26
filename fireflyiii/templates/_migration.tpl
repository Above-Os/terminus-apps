{{- define "fireflyiii.migrateStorage" -}}
set -eu
dest=/new-data
marker="$dest/.migration_from_appcache_done"
stage="$dest/.firefly-storage-migration"
exec 9< "$dest"
flock -x 9
chmod g+rwx "$dest/upload"
[ ! -f "$marker" ] || exit 0

# Olares prepares the upload subPath even when the app has no data yet.
if [ ! -d "$stage" ]; then
  for entry in "$dest"/* "$dest"/.[!.]* "$dest"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    if [ "$entry" != "$dest/upload" ] || [ -n "$(ls -A "$dest/upload")" ]; then
      printf '%s\n' 'Preserved existing appData' > "$marker"
      exit 0
    fi
  done
  mkdir "$stage"
fi
[ ! -L "$stage" ] || exit 1
if [ ! -f "$stage/owner" ]; then
  [ -z "$(ls -A "$stage")" ] || exit 1
  printf '%s\n' firefly-storage-v1 > "$stage/owner"
fi
[ "$(cat "$stage/owner")" = firefly-storage-v1 ] || exit 1
if [ ! -f "$stage/copied" ]; then
  rm -rf "$stage/files"
  mkdir "$stage/files"
  cp -R /old-data/. "$stage/files/"
  for name in .firefly-storage-migration .migration_from_appcache_done; do
    [ ! -e "$stage/files/$name" ] && [ ! -L "$stage/files/$name" ] || exit 1
  done
  if [ -e "$stage/files/upload" ] || [ -L "$stage/files/upload" ]; then
    [ -d "$stage/files/upload" ] && [ ! -L "$stage/files/upload" ] || exit 1
    # Fresh copies belong to the non-root migrator. PHP shares its group.
    chmod -R g+rwX "$stage/files/upload"
  fi
  touch "$stage/copied"
fi
promote() {
  from=$1
  to=$2
  for entry in "$from"/* "$from"/.[!.]* "$from"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    name=${entry##*/}
    [ ! -e "$to/$name" ] && [ ! -L "$to/$name" ] || exit 1
    mv "$entry" "$to/$name"
  done
}
if [ -d "$stage/files/upload" ]; then
  promote "$stage/files/upload" "$dest/upload"
  rmdir "$stage/files/upload"
fi
promote "$stage/files" "$dest"
mv "$stage/copied" "$marker"
rm "$stage/owner"
rmdir "$stage/files" "$stage"
{{- end -}}
