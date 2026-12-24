#!/bin/sh
case "$1" in
  remove|purge|0)
    for home in /home/* /root; do
      entry="$home/.config/autostart/Engram World.desktop"
      if [ -f "$entry" ] && grep -q '^Exec=/usr/bin/engram-world ' "$entry"; then
        rm -f "$entry" "$home/.local/share/engram-world/.autostart-registered" "$home/.local/share/engram-world/.autostart-failed"
      fi
    done
    ;;
esac
exit 0
