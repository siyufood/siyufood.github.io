# 思雨ERP Windows 桌面版

1.6 MB 的单文件启动器：用 Windows 自带 Edge 的「应用模式」打开
<https://siyufood.github.io/>，无地址栏、默认最大化，登录状态独立保存在
`%LOCALAPPDATA%\SiyuERP\browser`。

## 行为

1. 依次查找 Edge / Chrome；
2. `--app=<url> --user-data-dir=... --start-maximized` 启动；
3. 找不到浏览器则用系统默认浏览器打开；
4. 仍失败弹 Windows 消息框提示网址。

参数 `--fullscreen` 启动无标题栏全屏（Esc 退出）。

## 构建

```bash
./build.sh          # 在 Linux/macOS 上交叉编译出 Windows exe + zip
```

产物 `dist/SiyuERP-desktop-win64.zip`，发布到站点 `jshERP-web/public/download/`。

## 已知

- 未做商业代码签名，首次运行会有 SmartScreen「未知发布者」提示。
- 依赖 Edge/Chrome 的 `--app` 应用模式，不打包浏览器内核，因此体积只有 1.6 MB。
