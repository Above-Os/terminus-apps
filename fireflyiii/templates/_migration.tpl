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
# A completed copy can predate a rollback. Check any already published
# entries against Cache before rebuilding just the unpublished part.
conflict() {
  echo "[storage] Cache and Data differ. Both copies retained; check the files before retrying." >&2
  exit 1
}
check_published() {
  for entry in "$1"/* "$1"/.[!.]* "$1"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    [ "$entry" != "$stage" ] || continue
    [ ! -L "$entry" ] || conflict
    if [ "$entry" = "$dest/upload" ]; then
      check_published "$entry" /old-data/upload
    else
      [ ! -L "$2/${entry##*/}" ] && [ -e "$2/${entry##*/}" ] || conflict
      diff -r "$entry" "$2/${entry##*/}" >/dev/null || conflict
    fi
  done
}
check_published "$dest" /old-data
[ ! -L "$stage/files" ] || conflict
if [ -f "$stage/copied" ]; then
  [ -n "$(ls -A /old-data)" ] || [ -z "$(ls -A "$stage/files")" ] || conflict
  rm "$stage/copied"
fi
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
promote() {
  from=$1
  to=$2
  for entry in "$from"/* "$from"/.[!.]* "$from"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    name=${entry##*/}
    [ ! -L "$to/$name" ] || conflict
    if [ -e "$to/$name" ]; then
      diff -r "$entry" "$to/$name" >/dev/null || conflict
      rm -rf "$entry"
      continue
    fi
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
