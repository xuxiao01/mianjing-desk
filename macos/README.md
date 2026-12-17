# X² 菜单栏快捷入口

需要 macOS 13 或更新版本。使用带 Swift 6 的 Xcode Command Line Tools 在当前 Mac 上构建。

在前端仓库根目录运行：

```sh
xcrun swift test --package-path macos --disable-xctest
bash macos/build-app.sh
open "macos/.build/X² 快捷入口.app"
```

点击系统菜单栏的 X² 图标，即可在默认浏览器打开正式站的[题库](https://xuxiaoapi.online/mianjing/questions)或[做题本](https://xuxiaoapi.online/mianjing/notebooks)。在面板中按 Tab 或 Shift+Tab 选择，按 Enter 打开，按 Esc 或点击外部收起。

打开 App 后，可以在正式站侧栏「设置」显示或隐藏菜单栏图标。浏览器可能要求确认打开小工具，macOS 会记住图标的可见性。也可以在终端运行 `open 'mianjing-launcher://show'` 恢复图标。

## 菜单栏计时

首次从 Mac 菜单点击「登录 X²」，在默认浏览器登录并允许授权。授权凭据保存在钥匙串，30 天后到期。可在菜单中退出账号，也可在网页「设置」撤销授权。

菜单栏显示正向计时的已用时间或番茄倒计时的剩余时间。开始、暂停和继续直接同步同一账号，关闭浏览器仍可操作。结束、分配时长和确认记录从菜单打开网页版完成。

本地联调时，将 Vite 启动在 `127.0.0.1:5178`，代理到隔离的后端，再运行：

```sh
open -n "macos/.build/X² 快捷入口.app" --args --local
```

生产版默认访问 HTTPS 正式站，本地账号和钥匙串凭据独立。

访问正式站需要联网。登录状态和游客做题本数据跟随默认浏览器的资料及站点地址。

从面板点「退出」即可结束 App。若想登录 Mac 后自动显示菜单栏图标，可以将 App 移到「应用程序」，在「系统设置 → 通用 → 登录项与扩展」中添加它。开发前端需要单独启动。
