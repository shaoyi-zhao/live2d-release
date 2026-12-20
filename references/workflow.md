# Live2D 制作与版本发布手册

**版本 1.1 · 适用单张高清角色立绘、已有分层工程及 PSD2Live 原生 VTS 导出。**

制作路径为原画 → 透明母版 → Nano Banana 3 拆件与补绘 → 图层配准 → PSD2Live → 网页验收 → VTS 候选包 → 实机确认。改版从受影响的最早环节开始。美术和网格通常需要逐角色判断。

| 你要做什么 | 从哪里起步 | 交付结果 |
|---|---|---|
| 第一次做角色 | 1–5，再到 7 | 分层、工程、Demo、首版 ZIP |
| 审片或复现用户截图 | 5，需修改再按 6 回到缺陷源头 | 失败姿势、同机位复测和逐项结论 |
| 改眼皮、发型、换装或物理 | 6 判断输入，再回 3–5 | 新工程和回归对比 |
| 用现有参数加表情或动作 | 6–7 | 新的原生 VTS 包 |
| 接手 SparkZ | 先读当前交接记录，旧布局见 8 | 保留已验收版本的新候选版 |

## 1 · 安装与工作目录

把 Skill ZIP 解压，将整个 live2d-release 文件夹放到 ~/.codex/skills/ 或项目的 .agents/skills/，新开 Codex 聊天并用 $live2d-release 调用。安装时若已有同名版本，先核对差异。附带脚本使用 Python 3.10+，图片步骤需要 Pillow。发布脚本只用标准库。

完整建模依赖 [live2d-from-image](https://github.com/shino369/live2d-from-image) 和 [PSD2Live](https://github.com/tsunehimatoi/psd2live/releases)。按本机实装版本确认接口。编写本手册依据上游 0.4.0，Node 24+、pnpm 12.14+、uv 0.9.17+、Python 3.12。SparkZ 原工程使用 PSD2Live 3.15.0。Mac 上先确认应用能正常启动。新设备可用 pnpm dlx skills add shino369/live2d-from-image --skill live2d-from-image 安装上游。

以下示例用 zsh，先进入可信的角色项目根目录。替换路径和版本，所有路径变量使用绝对路径。同一终端逐段执行。S 是本技能，L 是上游技能。

~~~sh
S="$HOME/.codex/skills/live2d-release"
L="$HOME/.agents/skills/live2d-from-image"
P="$PWD"
APP="/Applications/PSD2Live.app"
VER=3.15.0
NAME=Avatar
R="$P/builds/v001"
mkdir -p "$P/source" "$P/art" "$P/config" "$R" "$P/releases"
pnpm --dir "$L" install --frozen-lockfile
pnpm --dir "$L" exec playwright install chromium
uv venv --python 3.12 "$P/.venv-art"
uv pip install --python "$P/.venv-art/bin/python" pillow
source "$P/.venv-art/bin/activate"
~~~

按项目保留 source 原件、art 美术批次、config 生成配置、builds 每版工程与 QA、releases 每版 ZIP 和校验单、STATUS.md 当前稳定版与待办。首次安装可用上游 references/studio.md 的 fixture 测试 PSD2Live 与 Web，排除素材因素。目录已用过就换新版本号。首次运行工具可能下载依赖。

## 2 · 原画与 Nano Banana 3 API

原始高清图归档在 source。优先正脸、眼眉可辨、轮廓有留白。去掉背景、投影和白边，保留头发尖端、绳子和半透明边缘，在明暗底上各看一次。导出 source/master.png，RGBA、单套造型。记录尺寸、人物左右和脸框。必要时等比加边到 3:4 等支持比例，记下偏移。透明度极值检查无法识别所有伪透明图。

~~~sh
A="$P/art/look01"
python "$S/scripts/prepare.py" "$P/source/master.png" "$A"
~~~

本地生成母版副本、SHA-256 和 14 份单部件 JSON 草稿。按实际形象删去没有的部件，复制草稿改 layers[0].id 和 description 来拆耳机、帽子、袖子、挂件、呆毛等。保持小写英文 ID 唯一。**草稿数量不是请求预算。** 简单且无遮挡的部件优先本地抠取。先用 face.json 试一件，要求额头和脸颊完整、五官干净、原线宽与画布不漂移。每次选择以下一个接口。

### A · 上游直连 Gemini

检查 L/scripts/studio.py 中 gemini() 的模型名、服务端点、API 版本与账户支持。0.4.0 使用 Interactions 和 gemini-nano-banana-3。由本机安全地提供 GEMINI_API_KEY。确认具体原画、上传目的地、计费和请求上限后执行。

~~~sh
pnpm --dir "$L" studio nb3 "$A/face.json" "$R/face-01" --gemini
~~~

### B · 支持 generateContent 的中转服务

随附的 scripts/nb3_adapter.py 兼容上游 --adapter，接受一次单层拆件或一次蒙版补绘。先在供应商控制台核对分组、图像输入输出、透明 PNG、实际模型 ID 与报价。下面 URL 是格式示例，替换 example.invalid。若服务要求 Google 请求头则设 NB3_AUTH=google。用本地密钥管理器注入 NB3_KEY，或在本人终端隐藏输入。不要在聊天或项目里粘贴密钥。

~~~sh
export NB3_URL='https://example.invalid/v1beta/models/gemini-nano-banana-3:generateContent'
export NB3_AUTH=bearer
read -rs 'NB3_KEY?API key: '
export NB3_KEY
chmod +x "$S/scripts/nb3_adapter.py"
pnpm --dir "$L" studio nb3 "$A/face.json" "$R/face-01" --adapter "$S/scripts/nb3_adapter.py"
unset NB3_KEY
~~~

适配器读取候选项 inlineData，单张 PNG 必须有透明及可见像素，宽高比相对误差最多 1%，原始结果保存为 .raw，工作层恢复到母版尺寸。服务只支持文本、返回白底图或多张拼图时停止并检查。503 model_not_found 先检查渠道；超时或 5xx 先核对用量。切换供应商前确认目的地。接口和可用模型随服务商变动，订阅与 API 计费分别核实。

### 逐件验收与补绘

看 face-01/part_face.png。完成一件记录一次文件、模型、请求状态和结果。其余草稿按已批准的批次逐个运行，每次换独立输出目录，成功件直接复用。双眼成对提取后按角色左右分离。眼白补满虹膜后面，虹膜补足上缘，眼皮和眉毛分开。闭嘴线与张嘴口腔独立，张嘴素材可再取牙齿或舌头。头发补根、脖子延至下巴内部、衣服补至挂件下方。遮挡不全时在 A 下准备同尺寸的 neck.png 与不透明灰度 mask.png，白区允许修改，黑区锁定。示例 repair.json 如下。

~~~json
{"reference":"source.png","layers":[{"id":"neck","file":"neck.png","repair":{"mask":"mask.png","description":"Extend neck under jaw and collar. Preserve visible lines."}}]}
~~~

使用同一路径替换任务文件与输出目录。该补绘会发送部件、蒙版和参考图。已有返回图时在 repair 中指定 file 可离线重放。每次只重做失败部分。

## 3 · 配准、还原与分层验收

将各批通过的 part_*.png 用唯一名字复制到 R/approved/。只放要参与配准的图层，参考图放在映射文件旁。读取上游 references/nb3-parts.md。

~~~sh
pnpm --dir "$L" l2d nb3-sheet "$R/approved" -o "$R/map"
cp "$A/source.png" "$R/map/source.png"
cp "$R/map/parts_map.template.json" "$R/map/parts_map.json"
~~~

检查 contact_sheet.png 后编辑 parts_map.json。填 looks.default.source 为 source.png，按后到前排序，逐个填写 input、id、tags、group。注意区分 API 的 layers 任务、配准的 parts 映射和建模的 layout。眼白条目示例：

~~~json
{"input":"part_white.png","id":"white","group":"head/face","tags":["eye","white"],"split":"lr"}
~~~

lr 依据脸部中线切分，画面左对应角色右。跨中线刘海手动分块。对于张口、闭眼等与原画不一致的备用形态，按上游格式设 reproject 和 check 为 false，并在默认姿势检查可见性。两处稳定锚点校正比例和位移。保存完整映射。

~~~sh
pnpm --dir "$L" l2d nb3-import "$R/approved" --map "$R/map/parts_map.json" -o "$R/layers"
~~~

核对 import_report.json、qa/、layout.json 和 parts/。查看合成与原图叠加、眼角和发际线放大图，隐藏前景检查缺口。可见区域优先投回原画像素，补画只留在隐藏区。关键层错位先修蒙版或配准。检查前后层顺序、眼球裁剪和双唇闭合线。静态闭嘴参考层与运行时双唇分开，复查微张时有无重影和跳变。

## 4 · 绑定与导出

首次把 assets/post_rig.json 复制到项目 config/。按角色修改，表情定义参考上游 references/psd2live-mcp.md 和本项目 build.py。已有手改工程先复制 .psd2live，保留人工调整分支。自动重建从 layout 开始。

~~~sh
cp -n "$S/assets/post_rig.json" "$P/config/post_rig.json"
pnpm --dir "$L" l2d run-p2l --layout "$R/layers/layout.json" --out "$R/rig" --name "$NAME" --p2l-dir "$APP" --app-version "$VER" --post-rig "$P/config/post_rig.json"
~~~

可按需加 --face-rect '左,上,宽,高'（替换为实际整数）、--expressions、--extra-poses、--sabun-poses。检查 rig/export_report.json 中导出损失、物理输出匹配、MOC3 和 VTS 验证结果。保留 .psd2live、export_moc3、export_web 和 export_vtube-studio。对不同角色重新测量网格、旋转中心和参数范围，优先修脸、眼、嘴，再加头发与饰品物理。

## 5 · 网页 Demo 与回归

按[自主审片与修复循环](visual-review.md)做每轮实测。先固定出错动作和镜头，再改工程。以下命令检查网页能否加载及操作，运行成功后仍需打开截图与录像检查画面。

~~~sh
node "$L/scripts/verify_web.mjs" --dir "$R/rig/export_web" --json > "$R/web-result.json"
python -m http.server 8765 --bind 127.0.0.1 --directory "$R/rig/export_web"
~~~

浏览器打开 http://127.0.0.1:8765/ ，结束按 Ctrl+C。可用已安装 Chrome，给验证命令加 --channel chrome。预览时保留整个 export_web，含运行库、WASM 和模型数据。验证器自动起停自己的服务。查看 ok、errors、实际列出的表情和开关；空列表需逐项确认覆盖范围。手动开启面捕前确认网页已配置对应功能。

已有真实渲染脚本时优先复用。标准 PSD2Live 网页导出可用 [replay.mjs](../scripts/replay.mjs) 补拍同机位眼口、斜转和急停序列。按上游 references/studio.md 用 pnpm studio qa 复核 mesh、driver 和基准图。原生增量应加载修改后的候选包另测。每次修改都要更新受影响的证据。

## 6 · 改版路线

| 需求 | 修改入口 | 复测范围 |
|---|---|---|
| 面捕太敏感、按键 | VTS 参数、平滑和快捷键 | 备份实际使用的 .vtube.json，校准 |
| 改色或衣服图案 | 分层源码、对应 parts PNG | 导出后比对颜色、边缘、遮挡 |
| 加新衣服、睁眼漏白、吊坠穿模 | 相关图层、layout、变形器、遮罩和物理配方 | 从 3 或 4 开始，跑 5 |
| 新表情或动作只依赖已有参数 | 现有参数上的 .exp3.json 或 .motion3.json | 走下方原生增量，测试触发和复位 |
| 需要新参数或网页也同步 | 在生成脚本中创建参数、关键形态、动作和网页控制 | 重建后分别检验 Web 与 VTS |

原生增量示例见 assets/additions.json，包含浅笑和 1.2 秒轻歪头。先复制到 config，检查 .cdi3.json 的参数 ID，再在模型工程或滑杆确认取值范围。Add 叠加、Multiply 缩放、Overwrite 覆盖；动作 Segments 使用时间和参数值，示例中 0 表示后续直线段。确认首尾能回归，动画与面捕不争抢控制。自定义文件需使用独立 ID 和名称。要更新同一补丁，编辑累计清单并从干净导出重打包；要删除则移除条目。原生增量只进入 VTS，Web 端的表情或按钮需要单独实现。

## 7 · 版本发布、安装与回退

~~~sh
SRC="$R/rig/export_vtube-studio"
python "$S/scripts/release.py" "$SRC" "$P/releases" "$NAME" v001 --note '首次导出'
cp -n "$S/assets/additions.json" "$P/config/additions.json"
python "$S/scripts/release.py" "$SRC" "$P/releases" "$NAME" v002 --parent v001 --note '新增浅笑及轻歪头' --add "$P/config/additions.json"
~~~

脚本针对单模型 PSD2Live 导出。它检查引用、文件头、增量参数 ID 与 ZIP 完整性，生成单层角色文件夹、版本化 ZIP、manifest.json 与 SHA-256。它按引用收集资产，外部插件和用户自定义文件另行备份。原生增量写入模型索引和 VTS 热键，触发键留空。新版本号不可重复。无需固定 13 个热键或 34 层。

交付前对照[审片记录](visual-review.md)中的版本和文件摘要。确认新旧对比、原生实测包和最终 ZIP 没有混版。打包脚本只做包校验。若补加表情、动作或替换了模型资产，回到第 5 节复测对应内容。

1. 在 VTS 的模型菜单打开 Live2DModels 目录。先备份当前角色整个文件夹到目录外，包括个人校准、表情和快捷键。解压候选包，放到 Live2DModels/角色名/，该层应直接看到 .model3.json。相同 ModelID 的版本轮换测试，避免同时放入。
2. 加载模型，校准相机，检查左右眨眼、歪头、口型、麦克风和物理。给新增表情与动作绑定快捷键。对照迁移同名映射及快捷键，保留新版新增引用。失败则移出候选目录，放回整份备份。
3. 在 STATUS.md 写明当前稳定版、候选版、父版、变更、原画哈希、工具版本、API 用量、配方快照路径、Web 结果、真机结果、未解决项和回滚位置。通过实机后再更新稳定版。跨电脑传输带上原件、配置、完整图层、生成脚本、工程及验收记录。密钥留在本机。

[官方模型导入说明](https://github.com/DenchiSoft/VTubeStudio/wiki/Loading-your-own-Models) · [VTS 入门](https://github.com/DenchiSoft/VTubeStudio/wiki/Getting-Started)

## 8 · SparkZ 旧版目录接手示例

先找项目与角色的 HANDOFF.md、STATUS.md、任务锁和最近验收记录。下面的版本号只适用于与示例一致的历史目录，已有新版本时从当前工程继续。

将 SparkZ-2K 与 SparkZ-Live2D 放在同一级，在这个父目录设置 P。以 14-lids 为基准，另存新版本。build.py 实际读取 SparkZ-2K/live/layout.json、live/parts/ 与 rest/layout.json、rest/parts/smile.png。改 PSD 后同步导出这些图层。配方从 build.py 生成，14-lids/recipe.py 是当时快照。眼皮修正看 seat_eyelids，鬓发穿耳机看 checked_recipe，表情看 expressions，挂件看 swings。旧 manifest 含另一台电脑绝对路径，按目录名与哈希定位。

仅追加原生动作时，在两个项目的共同父目录运行以下命令，按实际位置调整 S。备好 Python 3.10+ 即可。

~~~sh
P="$PWD"
S="$HOME/.codex/skills/live2d-release"
SRC="$P/SparkZ-Live2D/14-lids/rig/export_vtube-studio"
mkdir -p "$P/config"
cp -n "$S/assets/additions.json" "$P/config/additions.json"
python3 "$S/scripts/release.py" "$SRC" "$P/releases" SparkZ v015 --parent 14-lids --note '浅笑与轻歪头' --add "$P/config/additions.json"
~~~

原工程 package.py 固定断言 13 个热键，增量发布改用本技能 release.py。重建前适配 build.py 的 Skill、PSD2Live、Node 路径和 Python 依赖，保留校验，在新目录如 15-physics 执行；检查 eyes/checks.json、motion 与导出报告。

## 9 · 可直接发给 Codex 的任务模板

**新角色**　使用 $live2d-release，从 source/master.png 新建 Avatar v001。先离线准备任务，列出需要上传的原图、服务与预计调用次数。按已授权额度拆件，先试脸底，随后配准、建模、跑 Web Demo，给我原生 VTS 包和待实测项。

**角色改版**　使用 $live2d-release，读取 STATUS.md 和最近通过的模型。复现我提供的转头眨眼问题。自己看实际渲染的近景、半身和急停录像，找出原因。在新版本里修复、导出、同轨复测，有异常就继续改。完整回归通过后给我对比证据和候选包。

**增加动作**　使用 $live2d-release，从最近的干净导出加载累计增量，新增一次轻点头和一个无语表情。优先复用现有参数，列出每个热键及冲突情况。核对旧表情、动作、映射的差异并发布候选版本。

**验证边界**　SparkZ 14-lids 的现有 Web、原生包和本地增量示例可独立测试。新角色的 API 渠道、拆件质量、PSD2Live 新建模和真机效果须在对应环境实测。模板不包含人物原画、第三方程序或密钥。

表情与动作设计参考见 [Live2D 动作参考图](live2d-motions.md)。
