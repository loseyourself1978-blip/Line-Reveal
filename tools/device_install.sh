#!/bin/bash
# Test build for hj's iPhone over Wi-Fi: Debug, Google TEST ads (VITE_ADS_TEST=1), install and launch.
# Never use this for the App Store archive (that is tools/appstore_upload.sh, real ads).
set -eu
cd "$(dirname "$0")/.."
D=${DEVICE:-00008150-000638E01A82401C}
VITE_ADS_TEST=1 npx vite build > /dev/null && npx cap copy ios > /dev/null
rm -rf build/device; mkdir -p build
perl -e 'alarm 900; exec @ARGV' xcodebuild -project ios/App/App.xcodeproj -scheme "Line Reveal" -configuration Debug -destination 'generic/platform=iOS' \
  -derivedDataPath build/device -allowProvisioningUpdates build > build/device.log 2>&1 || { grep error: build/device.log | head; exit 1; }
A="build/device/Build/Products/Debug-iphoneos/Line Reveal.app"
perl -e 'alarm 300; exec @ARGV' xcrun devicectl device install app --device $D "$A" > build/device_install.log 2>&1 || { tail -5 build/device_install.log; exit 1; }
perl -e 'alarm 60; exec @ARGV' xcrun devicectl device process launch --terminate-existing --device $D com.linereveal.game | tail -1
perl -e 'alarm 60; exec @ARGV' xcrun devicectl device info apps --device $D --bundle-id com.linereveal.game --json-output build/device_app.json > /dev/null
python3 -c "import json; a=json.load(open('build/device_app.json'))['result']['apps'][0]; print('on device:', a['version'], 'build', a['bundleVersion'])"
# put the web part back to real ads so nothing else picks up the test build
npx vite build > /dev/null && npx cap copy ios > /dev/null
