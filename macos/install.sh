#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
bundle_id=io.github.architawr.bb-finder-open
apps="$HOME/Applications"
destination="$apps/Open in BB.app"
mkdir -p "$apps"
if [[ -e "$destination" && "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$destination/Contents/Info.plist")" != "$bundle_id" ]]; then
  echo "A different app already occupies $destination." >&2
  exit 1
fi
stage=$(mktemp -d "$apps/.finder-open.XXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/Open in BB.app"
osacompile -o "$app" handler.applescript
install -m 755 open-document "$app/Contents/Resources/open-document"
install -m 644 deliver.mjs channel.mjs "$app/Contents/Resources/"
plist="$app/Contents/Info.plist"
/usr/bin/plutil -replace CFBundleIdentifier -string "$bundle_id" "$plist"
/usr/bin/plutil -replace CFBundleName -string "Open in BB" "$plist"
/usr/bin/plutil -replace LSUIElement -bool true "$plist"
/usr/bin/plutil -replace CFBundleDocumentTypes -json '[{"CFBundleTypeName":"Markdown","CFBundleTypeRole":"Viewer","LSHandlerRank":"Alternate","LSItemContentTypes":["net.daringfireball.markdown"],"CFBundleTypeExtensions":["md","markdown"]}]' "$plist"
/usr/bin/plutil -replace UTImportedTypeDeclarations -json '[{"UTTypeIdentifier":"net.daringfireball.markdown","UTTypeConformsTo":["public.plain-text"],"UTTypeDescription":"Markdown","UTTypeTagSpecification":{"public.filename-extension":["md","markdown"],"public.mime-type":"text/markdown"}}]' "$plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
if [[ -e "$destination" ]]; then mv "$destination" "$stage/previous.app"; fi
if ! mv "$app" "$destination"; then
  [[ ! -e "$stage/previous.app" ]] || mv "$stage/previous.app" "$destination"
  exit 1
fi
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$destination"
echo "Installed $destination"
