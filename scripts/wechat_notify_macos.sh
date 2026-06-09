#!/usr/bin/env bash
set -euo pipefail

CONTACT="${1:-文件传输助手}"
MESSAGE="${2:-}"

if [ -z "$MESSAGE" ]; then
  echo "usage: $0 [contact] message" >&2
  exit 2
fi

osascript <<OSA
set targetContact to "$CONTACT"
set msgText to "$MESSAGE"
set oldClipboard to the clipboard

tell application "WeChat" to activate
delay 0.8

tell application "System Events"
  tell process "WeChat"
    keystroke "f" using command down
    delay 0.5
    set the clipboard to targetContact
    keystroke "v" using command down
    delay 0.8
    key code 36
    delay 1.1
    set the clipboard to msgText
    keystroke "v" using command down
    delay 0.4
    key code 36
  end tell
end tell

delay 0.8
set the clipboard to oldClipboard
OSA
