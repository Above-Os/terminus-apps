#!/bin/bash
# BusyBox crond switches users. Run the schedules offered by this chart
# under the same UID as Supervisor instead. Never execute an env value.
set -u
tick() {
    local minute=$1 hour=$2 weekday=$3
    if (( minute % 15 == 0 )); then
        supervisorctl signal HUP valheim-updater
    fi
    if (( minute == 5 )); then
        case "$BACKUPS_CRON" in
            '5 * * * *') supervisorctl signal HUP valheim-backup ;;
            '5 */6 * * *') (( hour % 6 == 0 )) && supervisorctl signal HUP valheim-backup ;;
            '5 0 * * *') (( hour == 0 )) && supervisorctl signal HUP valheim-backup ;;
        esac
    fi
    if [[ "$RESTART_CRON" == "$minute $hour * * *" ||
          "$RESTART_CRON" == "$minute $hour * * $weekday" ]]; then
        valheim-is-idle && supervisorctl restart valheim-server
    fi
}

while true; do
    sleep "$((60 - $(date +%s) % 60))"
    read -r minute hour weekday < <(date '+%-M %-H %u')
    tick "$minute" "$hour" "$weekday"
done
