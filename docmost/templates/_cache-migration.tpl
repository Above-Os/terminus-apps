{{- define "docmost.migrateAppCache" -}}
set -eu
source=/old-data
dest=/new-data
marker="$dest/.migration_from_appcache{{ .suffix }}_done"
pending="$dest/.migration_from_appcache{{ .suffix }}_pending"
exists() { [ -e "$1" ] || [ -L "$1" ]; }
fail() { echo "[migrate] $*" >&2; exit 1; }
# Independent volumes below this directory have their own data lifecycle.
independent() {
  case "$1" in
    {{ .independent }}) return 0 ;;
  esac
  return 1
}
prepared() { [ "$1" = "{{ .prepared }}" ] && [ -n "$1" ]; }
[ ! -f "$marker" ] || exit 0
if ! exists "$pending"; then
  ls -A "$dest" >/dev/null
  for path in "$dest"/* "$dest"/.[!.]* "$dest"/..?*; do
    exists "$path" || continue
    name=${path##*/}
    independent "$name" && continue
    if prepared "$name" && [ -d "$path" ] && [ ! -L "$path" ]; then
      list=$(ls -A "$path" && printf .)
      [ "$list" != "." ] || continue
    fi
    echo "[migrate] retaining existing appData"
    touch "$marker"
    exit 0
  done
  mkdir -m 700 "$pending"
fi
[ -d "$pending" ] && [ ! -L "$pending" ] || fail "invalid migration directory"
if [ ! -d "$pending/ready" ]; then
  [ -x "$source" ] || fail "cannot traverse old Cache"
  ls -A "$source" >/dev/null
  if [ -d "$pending/copying" ]; then
    find "$pending/copying" -type d -exec chmod u+rwx {} \;
    rm -rf "$pending/copying"
  fi
  mkdir "$pending/copying"
  for path in "$source"/* "$source"/.[!.]* "$source"/..?*; do
    exists "$path" || continue
    name=${path##*/}
    independent "$name" && continue
    case "$name" in "${marker##*/}"|"${pending##*/}") fail "reserved migration name in Cache";; esac
    cp -RP "$path" "$pending/copying/"
  done
  mv "$pending/copying" "$pending/ready"
fi
publish() {
  target="$2/${1##*/}"
  if exists "$target"; then fail "refusing to overwrite appData"; fi
  mv "$1" "$target"
}
for path in "$pending/ready"/* "$pending/ready"/.[!.]* "$pending/ready"/..?*; do
  exists "$path" || continue
  name=${path##*/}
  if prepared "$name" && exists "$dest/$name"; then
    [ -d "$path" ] && [ ! -L "$path" ] && [ -d "$dest/$name" ] && [ ! -L "$dest/$name" ] || fail "invalid prepared directory"
    chmod u+rwx "$path"
    for child in "$path"/* "$path"/.[!.]* "$path"/..?*; do
      exists "$child" || continue
      publish "$child" "$dest/$name"
    done
    rmdir "$path"
  else
    publish "$path" "$dest"
  fi
done
touch "$marker"
rmdir "$pending/ready" "$pending"
{{- end -}}
