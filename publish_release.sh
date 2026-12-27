#!/bin/bash
# Новая версия Qalam: bash publish_release.sh 0.7.1 "Что нового"
# Меняет номер версии (Cargo.toml и Info.plist), собирает dist/Qalam.dmg и показывает, что выложить.
# Сам ничего на GitHub не выкладывает.
set -euo pipefail
cd "$(dirname "$0")"
V="${1:?Укажите номер версии, например 0.7.1}"
NOTES="${2:-}"
REPO=$(grep -o 'REPO: &str = "[^"]*"' src/updater.rs | cut -d'"' -f2)
sed -i '' "s/^version = \".*\"/version = \"$V\"/" Cargo.toml
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $V" Info.plist
bash make_dmg.sh
echo
echo "Готово: dist/Qalam.dmg (версия $V)."
echo "Как выложить (вручную, на github.com):"
echo "  1. Откройте https://github.com/$REPO/releases/new"
echo "  2. В поле «Choose a tag» впишите v$V и нажмите «Create new tag»"
echo "  3. Заголовок: Qalam $V. В описание — что нового${NOTES:+: $NOTES}"
echo "  4. Перетащите файл $(pwd)/dist/Qalam.dmg в поле «Attach binaries»"
echo "  5. Нажмите «Publish release»"
