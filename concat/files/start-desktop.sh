#!/bin/bash
set -eu
export HOME=/config DISPLAY=:1 XDG_RUNTIME_DIR=/tmp/desktop
mkdir -p "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
cd "$XDG_RUNTIME_DIR"
Xvfb :1 -screen 0 1280x720x24 -nolisten tcp &
for i in {1..100}; do xdpyinfo >/dev/null 2>&1 && break; sleep .1; done
xdpyinfo >/dev/null
export PULSE_RUNTIME_PATH="$XDG_RUNTIME_DIR/pulse"
unset PULSE_SERVER
export SELKIES_COMMAND_ENABLED=false SELKIES_GAMEPAD_ENABLED=false
pulseaudio -n --daemonize=no --exit-idle-time=-1 -L module-native-protocol-unix &
for i in {1..50}; do pactl info >/dev/null 2>&1 && break; sleep .1; done
pactl load-module module-null-sink sink_name=output
pactl load-module module-null-sink sink_name=input
pactl set-default-sink output
openbox &
selkies --addr=127.0.0.1 --mode=websockets &
cat > nginx.conf <<'NGINX'
pid /tmp/desktop/nginx.pid;
error_log stderr;
events {}
http {
  include /etc/nginx/mime.types;
  access_log off;
  client_body_temp_path /tmp/desktop/body;
  proxy_temp_path /tmp/desktop/proxy;
  fastcgi_temp_path /tmp/desktop/fastcgi;
  uwsgi_temp_path /tmp/desktop/uwsgi;
  scgi_temp_path /tmp/desktop/scgi;
  server {
    listen 3000;
    root /usr/share/selkies/selkies-dashboard;
    location /websocket {
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection "upgrade";
      proxy_read_timeout 3600s;
      proxy_pass http://127.0.0.1:8081;
    }
  }
}
NGINX
nginx -p "$PWD" -c "$PWD/nginx.conf" -g 'daemon off;' &
/usr/local/bin/start-concat &
wait -n
exit 1
