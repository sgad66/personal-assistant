# 不下载 Qwen、不配置 API 时，桌面助手能做什么

文字直接走本机规则。图片先由 PP-OCRv4 读字，录音先由 SenseVoiceSmall 转写，再由同一套规则理解。两种媒体都需要本机识别组件，文字不需要这套组件。

[Windows 安装包](../README.md#在-windows-上安装)包含嵌入式 Python、图片识别模型、FFmpeg、语音模型和词表。安装完成即可离线解析，不需要单独安装 Python、Qwen 或填写 API Key。若组件损坏，请退出应用后重新运行安装程序。两份语音资源合计约 240 MB，文件名、字节数及 SHA-256 见 [media-spec.json](../scripts/launcher/media-spec.json)。源码开发环境的准备方法见[开发指南](development.md#构建-windows-安装程序)。

## 可以直接试试

| 输入 | 本地处理 |
| --- | --- |
| “半个小时以后提醒我喝水”“明早七点一刻提醒我起床” | 计算实际时刻，提取事项。跨午夜会切换日期。 |
| “周五下午五点前提交实验报告” | 保存截止时间。查空档时，单个截止点不占用整段时间。 |
| “明天 15:30 到 16:00” | 先问具体事项，补充“去买菜”后保留原时段。 |
| “我下一件事还有多久”“明天下午哪些时间有空”“下周五答辩几点开始” | 查询已有日程。空档排除重叠和跨天安排，按本地时间显示。 |
| “明天有几节课”“我的目标进度怎么样” | 依据标题、教室等线索筛选课程，或列出最近跟进的目标和下一步。 |
| “每周三晚上七点提醒我跑步”“每周一到周五早上八点提醒我打卡”“每隔一小时二十分钟提醒我喝水” | 给出周期目标草案，核对后再启用。支持每天、单个星期几、周一到周五和 15 至 1440 分钟的整数间隔。工作日按星期计算，不处理节假日调休。 |
| “明天几点有课”“上午还有什么要做的”“明天八点的火车还没订” | 前两句查询日历，后一句属于未确认的行程描述。这些输入都不会新增日程。 |
| “距离元旦还有几天”“九十分钟是几小时”“200 的 15% 是多少”“120 打八五折是多少” | 按本机日期和固定换算关系计算。只接受有限的算式和单位，不执行用户代码。 |
| 上传课程表，输入或说“大学英语在哪个教室” | 单独处理提问和图片正文，只回答问题。也可以说“只把第二张图的大学英语加入日历”。指定的事项没找到时不添加。 |
| 上传通知、预约单或行程单 | 从可读文字中提取标题、时间、地点和要求。多条候选先选择，来源凭证可定位到原图文字。 |
| 发付款截图、已取消的通知、文件列表、逐小时天气或空白图 | 查看原文或给出识别提示，忽略这些样本中的非日程时间。发“取件码是多少”可以单独查字段。 |

**提醒时间**　普通日程沿用默认提前 10 分钟通知的规则。比如上午 10:00 说“半小时后提醒我喝水”，事项开始时间为 10:30，通知计划在 10:20。若离开始时间不足 10 分钟，保存时已经进入提醒时段。对话不能设置准点闹钟。倒计时可在“专注”页启动。

**使用边界**　语音、汉字以及表格布局均可能识别错。请核对日期、数字和来源，尤其是课程表、截止时间和同音词。规则解析不能可靠判断照片中的物体、人数、颜色或图表趋势，也不能凭本地模型提供实时天气、新闻、路况或任意知识问答。图片问答以能读到的文字为限。单独启用联网搜索等功能有各自的联网设置。

解析临时文件与对话附件有不同的保存周期。截图、录音和来源摘录可能保存在本机，说明见[隐私与来源](../README.md#隐私与来源)。

## 同一批样本的对照结果

| 检查 | 2196ed3 | 改进后 |
| --- | ---: | ---: |
| 文字基础场景 | 32 / 88 | 88 / 88 |
| 文字变体与边界 | 6 / 96 | 96 / 96 |
| 直接输入日常口语的文字 | 9 / 64 | 64 / 64 |
| 直接输入 OCR 文字检查图片处理规则 | 2 / 14 | 14 / 14 |
| 实际 PNG 文件与本地识别引擎 | 8 / 15 | 15 / 15 |
| 实际 WAV、WebM 文件与本地识别引擎 | 13 / 22 | 22 / 22 |

前三行合计，文字检查由 47 / 248 提高到 248 / 248。这些是**针对已知问题和易错输入的回归检查**。部分问题在探索中发现，再固定成用例。通过数字不能推算真实用户的准确率，也不表示每个字都转写正确。空白、静音、噪声、拒绝写入等负例按能否安全处理判定。

例如，同一段语音“半个小时以后提醒我喝水”在两个版本都能转写出原话。旧版没取到提醒时刻，新版按 10:00 的参考时间得到 10:30。另一个例子是“明早七点一刻”，引擎写成“明早7点1刻”，新版按 07:15 处理。付款回执显示金额，文件列表和逐小时天气不会被当成课表。

两版的媒体检查均未触发测试入口拦截的外部服务调用。最终复测时，图片和音频的单条解析耗时中位数均约为 6.8 秒，包含启动识别进程以及预期失败的样本。期间也有编译和测试任务运行，数字仅用于估计本机等待时间。

## 测试方法

2026 年 12 月 15 日，北京时间。在 Windows 上，将 `2196ed3` 的相关源码导出到独立测试目录。两版使用相同的断言、输入文件以及本地引擎。文字和媒体解析的参考时刻固定为 2026 年 12 月 14 日周一 10:00，桌面联调使用系统时钟与独立的临时资料。

- 248 项文字检查分为[基础场景](../tests/unit/offline-daily.spec.ts)、[日常变体](../tests/unit/offline-variants.spec.ts)和[口语问法](../tests/unit/offline-spoken.spec.ts)。检查标题、日期、起止时间、重复周期、只读意图、无关事项排除和无效输入。部分用例同时检查多个要求。
- [图文规则](../tests/unit/offline-image.spec.ts) 直接输入 OCR 文本，单独检查过滤、字段提取、多图选择和来源原文。它与实际 PNG 识别分开计数。
- [媒体检查](../tests/offline/check-media.ts) 由应用的默认空配置解析真实 PNG、WAV 和 WebM 文件。核对三个通道都在本机、成功记录的来源、文字位置和业务字段，或预期的空图与语音失败代码。测试中的外部服务工厂和 `fetch` 遇到调用即报错。此计数只覆盖该解析测试入口。
- 语音由 Windows 普通话合成器生成，含变速、低音量 WebM、混合白噪声、纯白噪声和静音。截图使用系统字体生成，含浅色、深色、小字、长图、通知和多栏课表。未使用真人麦克风、用户图片或个人日历。没有覆盖方言、多人抢话、强混响、复杂手写或拍照透视。
- [对话集成](../tests/integration/offline-conversation.spec.ts) 的 35 项检查覆盖确认、补充信息、日程与通知时间、目标草稿和实际写入。部分故障和多图输入使用测试替身。[桌面联调](../tests/e2e/offline-media.spec.ts) 替换麦克风输入流，仍通过录音按钮、MediaRecorder、音频转换、IPC、本地识别和实际入库路径。
- 另将起床、取快递、开会、交报告和还书五段录音按顺序拼成约 31 秒的 WAV，跨过单段识别长度。旧版把起床时间识别为 07:01。新版拆出五件事，日期、时刻、两个地点和报告截止点都正确。该加测复用了已有语音，未计入上表。
- 新版的 4 条桌面媒体流程和 2 条对话窗口流程均通过。正常组核对语音随图提问、显示转写、提醒记录和截图来源。缺少语音模型时提示修复，缺少整套媒体环境时文字仍可用，失败的附件及随附文字没有生成日程。

## 在 Windows PowerShell 复现

先按[开发指南](development.md)准备依赖。以下命令在仓库根目录、新开的 PowerShell 窗口中执行。若共享目录已自定义，请把 `$env:PA_SHARED_DIR` 指向包含 `.media-env` 和 `models` 的目录。媒体样本生成需要 Windows 桌面普通话语音包和微软雅黑。

```powershell
npm test -- offline ai-failure-text
$env:PA_SHARED_DIR = Join-Path ([Environment]::GetFolderPath('Desktop')) '个人助理共享'
$lab = Join-Path $env:TEMP ('pa-offline-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $lab
$env:PA_USER_DATA = Join-Path $lab 'data'
$env:PA_OFFLINE_FIXTURES = Join-Path $lab 'inputs'
$null = New-Item -ItemType Directory -Path $env:PA_OFFLINE_FIXTURES

node -e "console.log(require('./scripts/launcher/lib/repair.cjs').probeMediaEnv(process.env.PA_SHARED_DIR))"
$python = Join-Path $env:PA_SHARED_DIR '.media-env/python.exe'
& $python -I -B -X utf8 -m unittest discover -s tests/python -p 'test_media*.py'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/offline/fixtures.ps1 $env:PA_OFFLINE_FIXTURES
& .\node_modules\.bin\vite-node.cmd --config vitest.config.ts tests/offline/check-media.ts $env:PA_OFFLINE_FIXTURES
# 单独复测跨段长录音
& .\node_modules\.bin\vite-node.cmd --config vitest.config.ts tests/offline/check-media.ts $env:PA_OFFLINE_FIXTURES agenda.wav

npm run build
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
npm run e2e -- tests/e2e/offline-media.spec.ts --trace=off
```

检查器可以在目录参数后追加文件名来复测部分样本，例如 `table.png water.wav noise.wav`。联调会创建空白的资料目录和模型目录。正常组仅复制两份语音资源，语音模型缺失组保留本地识别环境并让新建的模型目录保持为空，整套组件缺失组也不加载识别环境。若项目根目录有备用 `.media-env`，会跳过整套缺失组。未指定上述环境变量时，普通端到端测试会跳过依赖本机媒体环境的场景。
