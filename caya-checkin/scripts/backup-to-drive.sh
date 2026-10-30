#!/usr/bin/env bash
# Pulls CAYA Check-In's database off the phone and files it in Google Drive.
#
# The app itself has no network permission and never will — that is the whole
# design. So the copy is made from this PC over USB whenever the phone is
# plugged in. Nothing is sent anywhere by the app; the file simply lands in a
# Drive-synced folder on this machine.
#
# Exits quietly with 0 when no device is attached, so a scheduled run on a day
# the phone is not connected is a no-op rather than a failure.

set -uo pipefail

ADB="/c/Users/march/AppData/Local/Android/Sdk/platform-tools/adb.exe"
PKG="org.caya.checkin"
IDB="app_webview/Default/IndexedDB/https_localhost_0.indexeddb.leveldb"
DEST="/g/My Drive/CAYA Backups"
KEEP=30

log() { printf '%s  %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }

if [ ! -d "/g/My Drive" ]; then
  log "Google Drive is not mounted at G:. Nothing written."
  exit 0
fi

DEVICE=$("$ADB" devices 2>/dev/null | awk 'NR>1 && $2=="device" {print $1; exit}')
if [ -z "$DEVICE" ]; then
  log "No phone connected. Nothing to back up."
  exit 0
fi

if ! "$ADB" -s "$DEVICE" shell pm list packages 2>/dev/null | grep -q "$PKG"; then
  log "CAYA is not installed on $DEVICE."
  exit 0
fi

STAMP=$(date '+%Y-%m-%d_%H%M')
OUT="$DEST/caya-$STAMP"
mkdir -p "$OUT"

# run-as works because this is a debug build; it is how we read app-private data
# without root.
FILES=$("$ADB" -s "$DEVICE" shell run-as "$PKG" ls "$IDB" 2>/dev/null | tr -d '\r')
if [ -z "$FILES" ]; then
  log "Could not read the app's database. Is USB debugging still authorised?"
  rmdir "$OUT" 2>/dev/null
  exit 1
fi

COUNT=0
for f in $FILES; do
  if "$ADB" -s "$DEVICE" shell "run-as $PKG cat '$IDB/$f'" > "$OUT/$f" 2>/dev/null; then
    COUNT=$((COUNT + 1))
  fi
done

BYTES=$(du -sk "$OUT" 2>/dev/null | cut -f1)
if [ "$COUNT" -eq 0 ] || [ "${BYTES:-0}" -lt 1 ]; then
  log "Backup looked empty; removing it rather than leaving a useless folder."
  rm -rf "$OUT"
  exit 1
fi
log "Backed up $COUNT files (${BYTES}KB) to $OUT"

# Keep the most recent KEEP snapshots and drop the rest.
mapfile -t OLD < <(ls -1d "$DEST"/caya-* 2>/dev/null | sort | head -n -"$KEEP")
for d in "${OLD[@]:-}"; do
  [ -n "$d" ] && rm -rf "$d" && log "Removed old snapshot $(basename "$d")"
done

exit 0
