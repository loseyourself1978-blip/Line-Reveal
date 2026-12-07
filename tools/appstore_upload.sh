#!/bin/bash
# Line Reveal App Store build: Release archive with REAL AdMob units (plain vite build, no VITE_ADS_TEST), then upload.
# Version and build number come from ios/App/App.xcodeproj (MARKETING_VERSION / CURRENT_PROJECT_VERSION).
# usage: tools/appstore_upload.sh archive   → build/appstore/LineReveal.xcarchive
#        tools/appstore_upload.sh upload    → exports + uploads that archive to App Store Connect, then deletes the archive
set -eu
cd "$(dirname "$0")/.."
OUT=build/appstore; A=$OUT/LineReveal.xcarchive
KEY=(-authenticationKeyPath "$HOME/.appstoreconnect/private_keys/AuthKey_8D354QTNJP.p8" -authenticationKeyID 8D354QTNJP -authenticationKeyIssuerID f0938118-6ddf-4f94-8304-8b5b283cf219)
case "${1:-}" in
archive)
  npx vite build > /dev/null && npx cap copy ios > /dev/null
  rm -rf $OUT; mkdir -p $OUT
  perl -e 'alarm 1500; exec @ARGV' xcodebuild -project ios/App/App.xcodeproj -scheme "Line Reveal" -configuration Release -destination 'generic/platform=iOS' \
    -archivePath $A -allowProvisioningUpdates "${KEY[@]}" clean archive > $OUT/archive.log 2>&1 || { grep error: $OUT/archive.log | head; exit 1; }
  echo "archived $(/usr/libexec/PlistBuddy -c 'Print :ApplicationProperties:CFBundleShortVersionString' $A/Info.plist) ($(/usr/libexec/PlistBuddy -c 'Print :ApplicationProperties:CFBundleVersion' $A/Info.plist))";;
upload)
  perl -e 'alarm 1500; exec @ARGV' xcodebuild -exportArchive -archivePath $A -exportOptionsPlist tools/export/ExportOptions-AppStore.plist \
    -exportPath $OUT/export -allowProvisioningUpdates "${KEY[@]}" > $OUT/upload.log 2>&1 || { grep -i "error" $OUT/upload.log | head; exit 1; }
  tail -3 $OUT/upload.log; rm -rf $A;;
*) echo "usage: $0 archive|upload"; exit 2;;
esac
