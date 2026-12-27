#!/bin/bash
# Сборка установщика Qalam.dmg (модели внутри приложения). Запуск: bash make_dmg.sh
set -euo pipefail
cd "$(dirname "$0")"
[ -f "$HOME/.cargo/env" ] && source "$HOME/.cargo/env"
# ключей в программе нет: обновления берутся из открытого репозитория
unset QALAM_UPDATE_TOKEN
[ -d tinyasr/models ] || { echo "Сначала запустите install.sh (скачает движок и модели)."; exit 1; }

echo "1/5 Собираю программу для Apple (M1…) и для Intel…"
rustup target add aarch64-apple-darwin x86_64-apple-darwin >/dev/null 2>&1 || true
cargo build --release --target aarch64-apple-darwin
cargo build --release --target x86_64-apple-darwin

echo "2/5 Собираю Qalam.app…"
OUT=dist; APP="$OUT/stage/Qalam.app"
rm -rf "$OUT/stage"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/models" "$APP/Contents/Resources/Sounds"
# одно «универсальное» приложение: работает и на чипах Apple, и на Intel
lipo -create target/aarch64-apple-darwin/release/qalam target/x86_64-apple-darwin/release/qalam \
  -output "$APP/Contents/MacOS/qalam"
cp Info.plist "$APP/Contents/Info.plist"
T=$(mktemp -d); I="$T/AppIcon.iconset"; mkdir -p "$I"
for s in 16 32 128 256 512; do
  sips -z $s $s assets/AppIcon-1024.png --out "$I/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) assets/AppIcon-1024.png --out "$I/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$I" -o "$APP/Contents/Resources/AppIcon.icns"; rm -rf "$T"
[ -d assets/sounds ] || python3 tools/make_sounds.py assets/sounds
cp assets/sounds/*.wav "$APP/Contents/Resources/Sounds/"

echo "3/5 Кладу модели внутрь…"
M="$APP/Contents/Resources/models"
gunzip -c tinyasr/models/uz.tzf.gz > "$M/uz.tzf"
gunzip -c tinyasr/models/en-ru-uk.tzf.gz > "$M/ru.tzf"
gunzip -c tinyasr/models/silero_vad.onnx.gz > "$M/vad.onnx"

echo "4/5 Подписываю…"
if ! codesign --force --sign "Diktovka Local Signing" --identifier com.diktovka.app "$APP" 2>/dev/null; then
  # без постоянной подписи кнопка обновлений у получателя никогда не сможет поставить следующую версию
  echo "ОШИБКА: подписи «Diktovka Local Signing» нет в связке ключей. Сначала запустите install.sh на этом Mac." >&2
  exit 1
fi

echo "5/5 Делаю Qalam.dmg…"
ln -s /Applications "$OUT/stage/Applications"
rm -f "$OUT/Qalam.dmg"
hdiutil create -volname "Qalam" -srcfolder "$OUT/stage" -ov -format UDZO "$OUT/Qalam.dmg" >/dev/null
cp "$OUT/Qalam.dmg" "$HOME/Desktop/Qalam.dmg"
echo "Готово: $HOME/Desktop/Qalam.dmg ($(du -h "$OUT/Qalam.dmg" | cut -f1))"
