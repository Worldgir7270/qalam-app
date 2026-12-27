#!/bin/bash
# Сборка и установка Qalam. Запуск: bash install.sh
set -euo pipefail
cd "$(dirname "$0")"
TINYASR_COMMIT=27a9038d667b49350b529dfcadb45c210f98be75
DATA="$HOME/Library/Application Support/Qalam"
APP="$HOME/Applications/Qalam.app"
# Раньше программа называлась «Диктовка»: данные переезжают в новую папку (один раз)
OLD_DATA="$HOME/Library/Application Support/Diktovka"
if [ -d "$OLD_DATA" ] && [ ! -e "$DATA" ]; then mv "$OLD_DATA" "$DATA"; fi

echo "1/5 Проверяю инструменты разработчика Apple…"
if ! xcode-select -p >/dev/null 2>&1; then
  xcode-select --install || true
  echo "Появится окно установки инструментов Apple. Нажмите «Установить», дождитесь конца и запустите этот скрипт ещё раз."
  exit 1
fi

echo "2/5 Проверяю Rust…"
[ -f "$HOME/.cargo/env" ] && source "$HOME/.cargo/env"
# ключей в программе нет: обновления берутся из открытого репозитория
unset QALAM_UPDATE_TOKEN
if ! command -v cargo >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
  source "$HOME/.cargo/env"
fi

echo "3/5 Скачиваю движок tinyasr и языковые модели…"
if [ ! -d tinyasr/.git ]; then
  rm -rf tinyasr
  git clone --depth 1 https://github.com/dkaraush/tinyasr.git tinyasr
fi
git -C tinyasr fetch -q --depth 1 origin "$TINYASR_COMMIT" 2>/dev/null || true
git -C tinyasr checkout -q "$TINYASR_COMMIT"
mkdir -p "$DATA"
gunzip -c tinyasr/models/uz.tzf.gz > "$DATA/uz.tzf"
gunzip -c tinyasr/models/silero_vad.onnx.gz > "$DATA/vad.onnx"
gunzip -c tinyasr/models/en-ru-uk.tzf.gz > "$DATA/ru.tzf"   # русский и английский; проверяет предложения, записанные транслитом
gunzip -c tinyasr/models/ar.tzf.gz > "$DATA/ar.tzf"       # арабский

echo "4/5 Собираю приложение (первый раз 3–5 минут)…"
cargo build --release

echo "5/5 Устанавливаю в $APP…"
pkill -x qalam 2>/dev/null || true
pkill -x diktovka 2>/dev/null || true
sleep 1
# старая программа под именем Diktovka.app уходит в Корзину (оттуда её можно вернуть)
OLD_APP="$HOME/Applications/Diktovka.app"
if [ -d "$OLD_APP" ]; then mv "$OLD_APP" "$HOME/.Trash/Diktovka-$(date +%Y%m%d-%H%M%S).app"; fi
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
cp target/release/qalam "$APP/Contents/MacOS/qalam"
cp Info.plist "$APP/Contents/Info.plist"
# Иконка Qalam: из картинки 1024×1024 собирается AppIcon.icns
mkdir -p "$APP/Contents/Resources"
if [ -f assets/AppIcon-1024.png ]; then
  T=$(mktemp -d); I="$T/AppIcon.iconset"; mkdir -p "$I"
  for s in 16 32 128 256 512; do
    sips -z $s $s assets/AppIcon-1024.png --out "$I/icon_${s}x${s}.png" >/dev/null
    sips -z $((s*2)) $((s*2)) assets/AppIcon-1024.png --out "$I/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$I" -o "$APP/Contents/Resources/AppIcon.icns" || echo "Иконку собрать не удалось, приложение будет со стандартной."
  rm -rf "$T"
fi
# Звуки Qalam
if [ -d assets/sounds ]; then
  mkdir -p "$APP/Contents/Resources/Sounds"
  cp assets/sounds/*.wav "$APP/Contents/Resources/Sounds/"
fi
# Постоянная локальная подпись: тогда macOS не сбрасывает разрешения после каждой пересборки.
CERT="Diktovka Local Signing"
if ! security find-certificate -c "$CERT" >/dev/null 2>&1; then
  T=$(mktemp -d)
  cat > "$T/cfg" <<CFG
[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=$CERT
[ext]
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
basicConstraints=critical,CA:false
CFG
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -config "$T/cfg" -keyout "$T/k.pem" -out "$T/c.pem" 2>/dev/null
  openssl pkcs12 -export -inkey "$T/k.pem" -in "$T/c.pem" -out "$T/id.p12" -passout pass:diktovka -name "$CERT" 2>/dev/null \
    || openssl pkcs12 -export -legacy -inkey "$T/k.pem" -in "$T/c.pem" -out "$T/id.p12" -passout pass:diktovka -name "$CERT"
  security import "$T/id.p12" -k "$HOME/Library/Keychains/login.keychain-db" -P diktovka -T /usr/bin/codesign >/dev/null || true
  rm -rf "$T"
fi
if ! codesign --force --sign "$CERT" --identifier com.diktovka.app "$APP" 2>/dev/null; then
  echo "Постоянная подпись не получилась, ставлю временную (после пересборки разрешения придётся выдать заново)."
  codesign --force --sign - --identifier com.diktovka.app "$APP"
fi
open "$APP"
echo "Готово. Справа вверху в строке меню появится карандаш Qalam."
