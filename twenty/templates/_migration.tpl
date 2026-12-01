{{- define "twenty.migrateStorage" -}}
set -eu
dest=/new-data
source=/old-data
marker="$dest/.migration_from_appcache_done"
stage="$dest/.twenty-appcache-migration"

# Both the server and worker mount this directory. The kernel releases
# the lock when an interrupted init container exits.
exec 9< "$dest"
flock -x 9
[ ! -f "$marker" ] || exit 0
[ ! -L "$stage" ] || exit 1
if [ ! -d "$stage" ]; then
  existing=$(ls -A "$dest")
  if [ -n "$existing" ]; then
    printf '%s\n' 'Preserved existing appData' > "$marker"
    exit 0
  fi
  mkdir "$stage"
fi
if [ ! -e "$stage/owner" ]; then
  [ -z "$(ls -A "$stage")" ] || exit 1
  printf '%s\n' twenty-storage-v1 > "$stage/owner"
fi
[ "$(cat "$stage/owner")" = twenty-storage-v1 ] || exit 1
if [ ! -f "$stage/copied" ]; then
  # Only discarded copies live here. The source is mounted read-only.
  rm -rf "$stage/files"
  mkdir "$stage/files"
  cp -R "$source/." "$stage/files/"
  for reserved in .migration_from_appcache_done .twenty-appcache-migration; do
    [ ! -e "$stage/files/$reserved" ] && [ ! -L "$stage/files/$reserved" ] || exit 1
  done
  touch "$stage/copied"
fi
for entry in "$stage/files"/* "$stage/files"/.[!.]* "$stage/files"/..?*; do
  [ -e "$entry" ] || [ -L "$entry" ] || continue
  name=${entry##*/}
  [ ! -e "$dest/$name" ] && [ ! -L "$dest/$name" ] || exit 1
  mv "$entry" "$dest/$name"
done
mv "$stage/copied" "$marker"
rm "$stage/owner"
rmdir "$stage/files" "$stage"
{{- end -}}
