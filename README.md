# dsh-raccoon-connect-diy

在 DeepSeek Harness 中使用商汤小浣熊模型，支持单账号每日自动签到。由 [eagle-nyp](https://github.com/eagle-nyp) 维护，基于 [nk6tnyvw2z-pixel 的原连接器](https://github.com/nk6tnyvw2z-pixel/dsh-raccoon-connect) 0.1.2 修改。非商汤官方插件。

## 安装和迁移

请使用 0.1.5 或更新版本。GitHub 的 v0.1.4 标签缺少运行文件，请勿安装该标签。

1. 使用 DeepSeek Harness 0.3.0-rc.4 或符合插件版本要求的更新版本。已装原版时，先停用并移除原连接器，**不要点退出登录**。两版共用 `raccoon` 模型供应商，不要同时启用。
2. 在「插件 → 添加插件」使用 GitHub 仓库地址 `https://github.com/eagle-nyp/dsh-raccoon-connect-diy`。也可以克隆后从本地目录安装，源文件可直接加载，无需构建。
3. 在「设置 → 小浣熊配置 → 小浣熊连接器 DIY → 账号」确认登录和签到状态。首次使用扫码登录；在「模型」页选择可用模型。聊天会消耗小浣熊积分。若有其他连接器共用「插件设置」，小浣熊会单独显示在其下方。

## 每日自动签到

默认开启，可在账号页关闭。Harness 启动、登录以及北京时间跨天后检查当天积分流水；已领则跳过，未领时尝试领取。电脑关机或 Harness 未运行时不会执行，下一次启动只检查当天。签到不会发起聊天请求。

手动和自动共用防重检查。如果已提交但未确认到账，当天仅复查，不重复提交。最终以小浣熊积分流水为准。服务受限、登录失效时请在账号页检查。请勿给同一账号重复启用其他签到任务。

## 兼容与维护

- 复用原版 DSH 凭据键 `dsh-raccoon-connect/account` 和原状态目录 `.dsh-raccoon-connect/state/`。新版不需要复制凭据。退出登录会清除共享登录；单纯卸载不会清除。详见 [隐私说明](PRIVACY.md)。
- 本仓库只维护代码，不要提交本机配置、登录数据或积分流水。运行 `npm test` 可离线验证签到与插件标识。
- 保留原版 [MIT 许可](LICENSE) 及内置二维码库的版权声明。问题请提交至 [DIY 仓库](https://github.com/eagle-nyp/dsh-raccoon-connect-diy/issues)。
