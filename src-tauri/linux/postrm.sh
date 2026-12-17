#!/bin/sh
case "$1" in
  remove|purge|0)
    for home in /home/* /root; do
      entry="$home/.config/autostart/BlackShard.desktop"
      if [ -f "$entry" ] && grep -q '^Exec=/usr/bin/blackshard ' "$entry"; then
        rm -f "$entry" "$home/.local/share/com.blackshard.desktop/.autostart-registered"
      fi
    done
    ;;
esac
exit 0
