# 隐私与权限声明

- 适用插件：`dsh-raccoon-connect-diy`
- 适用版本：`0.1.3`（基于原版 0.1.2）
- 更新日期：2026-12-22
- DIY 维护者：`eagle-nyp`；原作者：`nk6tnyvw2z-pixel`
- 联系与问题反馈：<https://github.com/eagle-nyp/dsh-raccoon-connect-diy/issues>

本声明说明插件在 DeepSeek Harness（DSH）中读取哪些数据、向哪里发送数据，以及使用哪些 DSH 宿主能力。插件不收集遥测，不接入第三方统计，也不读取与本插件无关的文件。

## 1. 插件做什么

插件把商汤小浣熊（`https://xiaohuanxiong.com`）账号的 Token 积分接入 DSH，作为名为 `raccoon`（显示名“小浣熊”）的 LLM 供应商。它会完成扫码登录、保存登录凭据、读取账号与积分、读取并筛选模型目录，以及把 DSH 的对话请求转发到小浣熊的聊天接口。

## 2. 读取和保存的数据

### 2.1 登录凭据

- 数据：小浣熊返回的 `accessToken`、`refreshToken` 及过期时间。
- 目的：调用账号、积分、模型目录和聊天接口；在过期前自动刷新会话。
- 保存位置：DSH 凭据库，记录键为 `credentialKey('dsh-raccoon-connect', 'account')`。插件不把 token 写入自己的状态文件。
- 删除方式：在设置卡片点“退出登录”会删除该凭据记录；仅禁用或卸载插件不会自动删除，需要在 DSH 凭据库中手动移除。

### 2.2 账号信息与积分

- 数据：昵称、头像地址、积分余额与积分构成。
- 目的：在设置卡片中展示账号状态；领取上游提供的登录奖励。
- 保存方式：仅保存在进程内存的账号缓存中，不写入磁盘。
- 自动签到默认开启：使用原登录向小浣熊查询当日积分流水和领取状态，并按需领取登录奖励。只在原状态目录的 `daily.json` 记录开关、日期、签到结果、当日奖励数及是否已尝试领取；不保存原始流水或凭据。可在账号页关闭自动签到。

### 2.3 模型目录与启用设置

- 数据：上游返回的模型 ID、名称、倍率、上下文长度、输入模态、思考档位等能力信息；用户选择的模型启用/停用状态。
- 目的：注册可选模型、在模型选择器中展示，并把能力信息交给 DSH。
- 保存位置：`<profile>/.dsh-raccoon-connect/state/catalog.json` 与 `settings.json`。可用环境变量 `DSH_RACCOON_DATA_DIR` 覆盖插件数据目录。

### 2.4 对话内容与附件

- 数据：用户发送的消息、系统提示词、历史消息、工具调用参数与结果，以及当前模型接受的图片附件。
- 目的：转发到小浣熊聊天接口以生成回复。
- 路径：DSH → 本机回环 shim（`127.0.0.1` 随机端口）→ `https://xiaohuanxiong.com/api/web/llm/v2/chat/completions`。
- 保存方式：插件自身不把对话正文写入磁盘，只在请求处理期间保存在内存中。上游对小浣熊服务端数据的处理适用其自身隐私政策。

## 3. 网络访问

插件只访问以下目的地：

| 目的地 | 用途 |
| --- | --- |
| `https://xiaohuanxiong.com` | 扫码登录、刷新 token、读取用户信息/积分/模型目录、领取登录奖励、发起聊天 |
| `127.0.0.1` 上的本地端口 | 插件自带的本地 OpenAI-compatible shim，供 pi-ai 在进程内转发请求 |

上游接口路径：

- `POST /api/iam/v1/auth/mp/qrcode`
- `POST /api/iam/v1/auth/mp/qrcode/login`
- `PUT /api/iam/v1/auth/mp/qrcode`
- `POST /api/web/auth/v1/iam/confirm`
- `POST /api/web/auth/v1/refresh`
- `GET /api/web/auth/v1/user_info`
- `GET /api/web/points/v1/balance`
- `GET /api/web/points/v2/bills`
- `GET /api/web/office/v3/setting_info`
- `GET /api/web/llm/v2/model_catalog`
- `POST /api/web/llm/v2/chat/completions`
- `POST /api/web/desktop/v1/login/points/grant`

插件不向上述目的地之外的服务器发送数据。

## 4. 使用的 DSH 能力与接口

插件不安装系统级服务、不申请操作系统权限，只使用 DSH 提供的以下能力：

| 名称 | 类型 | 用途 |
| --- | --- | --- |
| `llm` | 宿主服务 | 注册 `raccoon` provider、适配器与可配置供应商 |
| `credentials` | 宿主服务 | 读写、刷新和删除 `dsh-raccoon-connect/account` 凭据记录 |
| `attachments` | 宿主服务（可选，`ctx.get('attachments')`） | 解析对话中的附件，供视觉模型使用 |
| `webServer` | 宿主服务 | 注册 `/plugins/dsh-raccoon-connect-diy/{status,login,models,auth}` 四条本机路由 |
| `slots` | 客户端能力 | 在 `settings.section` 与 `plugin-settings.item` 槽位注册设置卡片 |

安全约束：

- 设置卡片路由只接受回环地址请求；登录、模型、账号写操作还要求请求头 `x-dsh-raccoon-connect-diy-key` 携带进程内随机控制键。
- 本地 shim 只绑定 `127.0.0.1`，并要求进程内随机 Bearer token；不对外网暴露。
- 错误信息会抹除 token、邮箱等敏感内容。

## 5. 用户控制

- 退出登录：删除 DSH 凭据库中的账号记录。
- 停用/卸载插件：模型会从选择器消失，登录凭据仍保留在 DSH 凭据库中。
- 删除本地状态：停止 DSH 后删除 `<profile>/.dsh-raccoon-connect/` 目录。
- 如不再希望向小浣熊发送数据，请退出登录或停用插件。
