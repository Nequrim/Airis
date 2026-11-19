#!/bin/sh
# AIRIS: uinput für den Fernzugriff sofort nutzbar machen (Regel aus 70-airis-uinput.rules)
modprobe uinput 2>/dev/null || true
udevadm control --reload-rules 2>/dev/null || true
udevadm trigger --name-match=uinput 2>/dev/null || true
exit 0
