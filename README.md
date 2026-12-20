# live2d-release

从高清立绘到 VTube Studio 模型的 Codex Skill，支持 Nano Banana 3 拆件、PSD2Live 绑定、网页验收与版本化打包。

[中文制作与版本发布手册](references/workflow.md) · [自主审片与修复循环](references/visual-review.md) · [Skill 入口](SKILL.md) · [表情与动作示例](assets/additions.json)

将仓库放在 ~/.codex/skills/live2d-release，重新打开 Codex 聊天，调用 $live2d-release。完整建模需要 [live2d-from-image](https://github.com/shino369/live2d-from-image) 和 PSD2Live。已有导出包的增量发布仅需要 Python 3.10+。

API 拆件需要具备图像输出权限的服务与本地密钥。发布前请按手册检查网页和 VTS 实机表现。
