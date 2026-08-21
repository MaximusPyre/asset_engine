#!/usr/bin/env bash
# Build web assets are expected to exist (run via npm run android:install).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# Capacitor 8 CLI requires Node >= 22.
if command -v nvm >/dev/null 2>&1; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  # shellcheck disable=SC1090
  . "$NVM_DIR/nvm.sh"
  nvm use 22 >/dev/null 2>&1 || nvm use node >/dev/null 2>&1 || true
fi

npx cap sync android
cd android

# Gradle needs a valid JDK. Some shells ship JAVA_HOME=/opt/jdk-21 which may not exist.
if [[ -z "${JAVA_HOME:-}" || ! -d "$JAVA_HOME" || ! -x "$JAVA_HOME/bin/java" ]]; then
  if [[ -d /usr/lib/jvm/java-21-openjdk-amd64 ]]; then
    export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
  elif command -v java >/dev/null 2>&1; then
    export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")"
  fi
fi

if ! ./gradlew installDebug; then
  echo ""
  echo "Install failed — if you see INSTALL_FAILED_UPDATE_INCOMPATIBLE, uninstall the"
  echo "Play Store build first: adb uninstall com.manticore.assetengine"
  exit 1
fi

adb shell am start -n com.manticore.assetengine/.MainActivity >/dev/null 2>&1 || true
echo "Installed and launched on device."
