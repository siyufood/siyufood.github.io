# 思雨食品ERP 安卓客户端

原生 WebView 壳，直接加载 <https://siyufood.github.io/>，与网页端共用同一套后端、账号和数据。
不依赖任何第三方库，也不需要 Gradle / Android Studio。

| 项 | 值 |
| --- | --- |
| 包名 | `com.siyufood.erp` |
| 显示名 | 思雨食品ERP |
| minSdk / targetSdk | 23 / 34 |
| 体积 | 约 100 KB |
| 来源页 | `https://siyufood.github.io/` |

## 功能

- 全屏 WebView，无浏览器地址栏；系统返回键映射为网页返回
- 站内链接（`siyufood.github.io`）留在 App 内，站外链接跳系统浏览器
- 支持 H5 文件上传（系统文件选择器）、拍照授权、下载转系统打开
- 断网时显示「网络未连接 · 重新加载」页，不再白屏
- 开启 DOM Storage / 第三方 Cookie，保证后端登录态与接口正常

## 打包

需要 JDK 17、Android SDK（`build-tools;34.0.0` + `platforms;android-34`），以及签名密钥：

```bash
JAVA_HOME=/path/to/jdk-17 \
ANDROID_SDK=/path/to/android-sdk \
KEYSTORE=./siyuerp-release.keystore KEYSTORE_PASS=*** KEY_ALIAS=siyuerp KEY_PASS=*** \
./build.sh 1.0.1 2
```

产物：`dist/SiyuERP-v1.0.1.apk`。

## 注意

- **签名密钥必须长期保存**。同一包名的升级安装必须使用同一把密钥，密钥丢失只能卸载重装。
- 已发布的安装包放在站点 `jshERP-web/public/download/`，下载页为 `/download.html`。
- 改版本号时记得同步 `AndroidManifest.xml` 中的 `versionCode` / `versionName` 与下载页文件名。
- 苹果 iOS 不支持侧载 APK，iPhone 用 Safari「添加到主屏幕」即为 App 形态（见站点 `/install.html`）。
