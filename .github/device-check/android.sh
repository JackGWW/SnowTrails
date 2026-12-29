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
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION; do adb shell pm grant $APP android.permission.$p; done
(while read -r p; do adb emu geo fix "${p#*,}" "${p%,*}" >/dev/null; sleep 1; done < walk.txt) &
adb shell monkey -p $APP -c android.intent.category.LAUNCHER 1 >/dev/null
flow start || exit 1
sleep 15
relock() { adb shell input keyevent 223; sleep 8; awake; sleep 5; shot "$1"; adb shell wm dismiss-keyguard; sleep 2; }
config() { echo "NOTES settings $1"; adb shell settings list secure | grep -iE "lock_screen|lockscreen|notification" | sed 's/^/android.t /'; }
adb shell input keyevent 3; sleep 2; notes recording; config default
relock a-default
adb shell cmd statusbar expand-notifications; sleep 3; adb shell cmd statusbar collapse; sleep 1
relock b-after-opening-panel
adb shell cmd notification post -S bigtext -t "Shell test" shelltest "Default importance" >/dev/null; sleep 2
relock c-with-another-notification
adb shell settings put secure lock_screen_show_notifications 1
adb shell settings put secure lock_screen_allow_private_notifications 1; sleep 1
relock d-notifications-on
adb shell settings put secure lock_screen_show_silent_notifications 1; sleep 1
relock e-silent-on
adb shell settings put secure lock_screen_show_only_unseen_notifications 0; sleep 1
relock f-seen-on
config end
adb shell dumpsys notification --noredact | grep -A60 "NotificationRecord.*$APP" | grep -iE "importance|visib|silent|intercept|hidden|promot" | sed 's/^/android.t /' | head -20
