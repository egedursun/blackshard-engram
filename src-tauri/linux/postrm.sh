#!/bin/sh
case "$1" in
  remove|purge|0)
    for entry in /home/*/.config/autostart/BlackShard.desktop /root/.config/autostart/BlackShard.desktop; do
      [ -f "$entry" ] || continue
      grep -q '^Exec=/usr/bin/blackshard ' "$entry" && rm -f "$entry"
    done
    ;;
esac
exit 0
