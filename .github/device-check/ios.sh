cd "$(dirname "$0")"
APP=com.jgwwilliams.snowtrails
shot() { xcrun simctl io booted screenshot "/tmp/$1.png" >/dev/null 2>&1; sips -Z 1500 -s format jpeg -s formatOptions 70 "/tmp/$1.png" --out "/tmp/$1.jpg" >/dev/null; bash print.sh "$1" "/tmp/$1.jpg"; }
flow() { maestro test --no-ansi "$1.yaml" || { echo "FLOW FAILED $1"; shot "failed-$1"; return 1; }; }
xcrun simctl privacy booted grant location-always $APP
xcrun simctl location booted start --speed=6 --interval=1 $(cat walk.txt)
xcrun simctl launch booted $APP
flow start || exit 1
sleep 45; shot app
flow home; sleep 3; shot island
flow hold-island; sleep 1; shot island-expanded
flow home
flow lock; sleep 2; shot lock-dimmed
flow lock; sleep 4; shot lock-recording
sleep 30; shot lock-recording-later
xcrun simctl launch booted $APP; sleep 3
flow home; xcrun simctl launch booted $APP; sleep 3
flow pause
flow lock; sleep 2; flow lock; sleep 4; shot lock-paused
flow home; xcrun simctl launch booted $APP; sleep 3
flow delete
flow lock; sleep 2; flow lock; sleep 4; shot lock-after-delete
xcrun simctl spawn booted log show --last 6m --style compact --predicate 'process CONTAINS "SnowTrails" OR process CONTAINS "ExpoWidgets"' 2>/dev/null | grep -iE "activit|widget|error|fault" | grep -viE "nw_|tcp|boringssl|xctest|automationmode|AppLifecycle|FrontBoard|locationd" | cut -c1-260 | tail -60
