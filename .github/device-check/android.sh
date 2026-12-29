cd "$(dirname "$0")"
APP=com.jgwwilliams.SnowTrails
shot() { adb exec-out screencap -p > "/tmp/$1.png"; convert "/tmp/$1.png" -resize x1100 -quality 70 "/tmp/$1.jpg"; bash print.sh "$1" "/tmp/$1.jpg"; }
flow() { sed "s/^appId:.*/appId: $APP/" "$1.yaml" > "/tmp/$1.yaml"; maestro test --no-ansi "/tmp/$1.yaml" || { echo "FLOW FAILED $1"; shot "failed-$1"; return 1; }; }
notes() { echo "NOTES $1"; adb shell dumpsys notification --noredact | awk -v a="$APP" '/NotificationRecord\(/{p=index($0,a)} p' | grep -E "NotificationRecord\(|flags=|android.title=|android.text=|shortCriticalText|template|FgService|promoted" | cut -c1-240 | head -14; }
awake() { adb shell input keyevent 224; }
adb install -r "$1"
adb shell locksettings set-disabled false
adb shell settings put secure lock_screen_lock_after_timeout 0
adb shell settings put global stay_on_while_plugged_in 0
adb shell settings put secure lock_screen_show_notifications 1
adb shell settings put secure lock_screen_allow_private_notifications 1
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION; do adb shell pm grant $APP android.permission.$p; done
(while read -r p; do adb emu geo fix "${p#*,}" "${p%,*}" >/dev/null; sleep 1; done < walk.txt) &
adb shell monkey -p $APP -c android.intent.category.LAUNCHER 1 >/dev/null
flow start || exit 1
notes at-start; sleep 3; notes after-3s; sleep 12; notes after-15s; sleep 30; shot app
adb shell input keyevent 3; sleep 2; shot home
adb shell cmd statusbar expand-notifications; sleep 2; shot shade; adb shell cmd statusbar collapse
adb shell input keyevent 223; sleep 8; awake; sleep 3; shot lock-recording; notes locked
sleep 30; awake; sleep 1; shot lock-recording-later; notes locked-later
adb shell wm dismiss-keyguard; adb shell monkey -p $APP -c android.intent.category.LAUNCHER 1 >/dev/null; sleep 3; notes reopened
flow pause; sleep 2; notes paused
adb shell input keyevent 223; sleep 8; awake; sleep 3; shot lock-paused
adb shell wm dismiss-keyguard; adb shell monkey -p $APP -c android.intent.category.LAUNCHER 1 >/dev/null; sleep 3
flow delete; sleep 2; notes deleted
adb shell input keyevent 223; sleep 8; awake; sleep 3; shot lock-after-delete
adb logcat -d | grep -E "AndroidRuntime|RecordingNotification|ReactNativeJS" | cut -c1-240 | tail -30
kill %1 2>/dev/null; true
