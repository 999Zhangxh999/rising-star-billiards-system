#!/bin/sh
set -eu
umask 077
cd /backups
dump() {
    name="store-$(date +%Y%m%d-%H%M%S)-$1.sql"
    mysqldump -h mysql -u rising_star --ssl-mode=REQUIRED --no-tablespaces --set-gtid-purged=OFF \
        --single-transaction --quick --default-character-set=utf8mb4 rising_star > "$name.partial"
    test -s "$name.partial"
    mv "$name.partial" "$name"
    sha256sum "$name" > "$name.sha256"
    echo "Saved $name"
}
if [ "${1:-}" = "before-upgrade" ]; then
    dump before-upgrade
    exit 0
fi
while :; do
    if mysql -h mysql -u rising_star --ssl-mode=REQUIRED rising_star -N -e 'SELECT COUNT(*) FROM store_config' | grep -qx 1; then
        if ! find . -name 'store-*-daily.sql.sha256' -mmin -1440 | grep -q .; then
            dump daily
            find . -type f '(' -name 'store-*-daily.sql' -o -name 'store-*-daily.sql.sha256' ')' -mtime +30 -delete
        fi
    fi
    sleep 900
done
