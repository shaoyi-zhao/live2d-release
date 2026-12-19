---
name: live2d-release
description: 从高清角色原画经 Nano Banana 3 API 拆件、PSD2Live 绑定与 WebGL 实测，持续交付带版本的 VTube Studio 模型。用于新角色制作、接手 SparkZ 等既有工程、修穿模、增加表情动作、版本验证与回滚。
---

# Live2D 版本制作

先读 [制作手册](references/workflow.md) 中对应阶段。以用户要求的终点为准。默认在当前项目内工作，用本技能所在绝对路径 S 和已安装 live2d-from-image 根目录 L，勿从待处理素材目录执行未知脚本。

1. 先盘点原画、分层、工程、最后一次通过测试的版本和用户手改。新角色走手册 1–5；已有模型先判断改动层级，表情和动作可走 6–7。SparkZ 的迁移细节见 8。仅有 ZIP 时解压至新目录并核对引用，不推断存在可编辑工程。
2. 保留输入原件。每次生成使用新目录，记录相对路径、源文件摘要、父版、改动与验收。请求 Nano Banana 3 前列出将发出的图、服务、请求次数与计费范围，按明确的现有授权执行。未获授权先用 scripts/prepare.py 做本地计划，勿上传；不自动切换供应商或重试计费请求。禁止将密钥、原始请求体或完整响应写进交付物。
3. 制作时按需读取 L 的 references/nb3-parts.md、psd2live-mcp.md、motion-diagnostics.md、polish-playbook.md。先用一个部件确认透明度和位置，再分批。遮挡补绘和可见像素分开检查。看合成图、局部与运动帧，修复造成问题的上游输入。不要跨角色复用固定网格 ID、脸框、眼睑坐标或图层数。
4. 在新版本中跑 Web Demo 与回归。原生 VTS 增量走 scripts/release.py 和 assets/additions.json 示例；核对新增参数、默认值和实际可用范围。新动作若也要在网页展示，必须单独接入网页并复测。保留 VTS 用户映射和热键备份。
5. 提交可下载的版本 ZIP、manifest、改动记录、测试结果及回退位置。分别报告 API、建模、Web、包校验和 VTS 真机状态。仅在实际验证后称为通过；遇到阻塞保存已完成阶段和精确恢复命令。

表情与动作设计可对照 [Live2D 动作参考图](references/live2d-motions.md)。
