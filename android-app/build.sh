#!/usr/bin/env bash
# 思雨ERP 安卓客户端打包脚本（不依赖 Gradle，只用 JDK + Android SDK 命令行工具）
#
# 依赖：
#   - JDK 17
#   - Android SDK：build-tools;34.0.0、platforms;android-34
#   - 签名密钥（自行保管，丢失后无法覆盖安装升级）
#
# 用法：
#   JAVA_HOME=/path/to/jdk-17 \
#   ANDROID_SDK=/path/to/android-sdk \
#   KEYSTORE=/path/to/siyuerp-release.keystore \
#   KEYSTORE_PASS=你的密码 KEY_ALIAS=siyuerp KEY_PASS=你的密码 \
#   ./build.sh 1.0.0 1
#
# 产物：dist/SiyuERP-v<版本>.apk
set -euo pipefail

VERSION_NAME="${1:-1.0.0}"
VERSION_CODE="${2:-1}"

: "${JAVA_HOME:?请设置 JAVA_HOME（JDK 17）}"
: "${ANDROID_SDK:?请设置 ANDROID_SDK（Android SDK 根目录）}"
: "${KEYSTORE:?请设置 KEYSTORE（签名文件路径）}"
: "${KEYSTORE_PASS:?请设置 KEYSTORE_PASS}"
: "${KEY_ALIAS:=siyuerp}"
: "${KEY_PASS:=$KEYSTORE_PASS}"

BT="$ANDROID_SDK/build-tools/34.0.0"
AJ="$ANDROID_SDK/platforms/android-34/android.jar"

cd "$(dirname "$0")"
export PATH="$JAVA_HOME/bin:$PATH"
rm -rf build dist
mkdir -p build/gen build/classes build/dex dist

echo "[1/6] 编译资源"
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/app-unsigned.apk -I "$AJ" \
  --manifest AndroidManifest.xml --java build/gen \
  --min-sdk-version 23 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  build/res.zip

echo "[2/6] 编译 Java"
find src -name '*.java' > build/sources.txt
javac -nowarn -source 8 -target 8 -encoding UTF-8 \
  -classpath "$AJ" -d build/classes @build/sources.txt build/gen/com/siyufood/erp/R.java

echo "[3/6] 转 dex"
"$BT/d8" --release --min-api 23 --lib "$AJ" --output build/dex \
  $(find build/classes -name '*.class')

echo "[4/6] 打包"
cp build/app-unsigned.apk build/work.apk
( cd build/dex && zip -q -X ../work.apk classes.dex )
"$BT/zipalign" -f -p 4 build/work.apk build/aligned.apk

echo "[5/6] 签名"
"$BT/apksigner" sign \
  --ks "$KEYSTORE" --ks-pass "pass:$KEYSTORE_PASS" \
  --ks-key-alias "$KEY_ALIAS" --key-pass "pass:$KEY_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true \
  --out "dist/SiyuERP-v$VERSION_NAME.apk" build/aligned.apk

echo "[6/6] 校验"
"$BT/apksigner" verify "dist/SiyuERP-v$VERSION_NAME.apk"
ls -lh "dist/SiyuERP-v$VERSION_NAME.apk"
echo "完成：dist/SiyuERP-v$VERSION_NAME.apk"
