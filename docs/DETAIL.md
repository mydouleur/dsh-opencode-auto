# OpenCode Go 模型同步

定时把 console 模型列表中**你已 enable 的 OpenCode Go 模型**同步到 `opencode-go` 模型路由：在 console 的 Go 页签 enable 的模型自动出现在模型选择器，disable 的自动消失。

## 功能

- 每 60 分钟（可配置）从 `https://opencode.ai/console/api/v1/models` 拉取你的个性化模型列表，取其中 `opencode-go` 一节（即 console Go 页签下 enable 的模型），只同步 chat 类型。
- 同步结果写入 pi-ai 的 `opencode-go` 路由配置（保留你已有的 key 引用与其他设置，只更新模型列表），chat 走 console 文档的 Go 端点 `https://opencode.ai/inference/go/openai/v1`。
- 设置页卡片展示：当前模型列表、上次同步时间、数据来源（实时/缓存）、套餐用量（滚动窗口/每周/每月）。
- 区域限制模型带「区域限制」徽标；本次新出现的模型带「新增」徽标。

## 使用

1. 在凭据页把有效的 OpenCode key（需 Models › Read 权限）存入 `OPENCODE_GO_API_KEY`——console 模型列表是认证接口，**必须有效 key**。
2. 安装后插件自动开始同步；在 设置 → OpenCode Go 查看同步状态与模型列表，可点「立即刷新」手动同步。
3. key 缺失或失效时：插件保留上一次成功的模型列表，并在卡片上显示错误（missing-credential / unauthorized），不会回退到公开全量目录。
4. 套餐用量使用同一凭据；key 有效时自动显示。

## 限制

- 只同步 chat 类型模型；decision / embedding 类型不进模型选择器。
- 你在 console Go 页签一个都不 enable 时，插件保留旧列表并提示（防止误清空）。
- 区域限制模型能否对话取决于你的 OpenCode 账号隐私区域设置（Global 可用全部）。
- 用量接口为未公开文档接口，字段可能变化；解析失败时仅影响用量展示，不影响模型同步。
