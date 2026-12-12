# f08c8176 功能合并记录

- 来源：`f08c8176c01ffe6f3341fe7098e2ccfc320b95d3`。
- 桌面基线：`d45ed9cdf34856c99189f9ea1c626de2da514caf`（main）。
- 位置：`C:\Users\shfgh\Desktop\personal-assistant-main`。
- 逐文件比较 Git 跟踪文件共 610 个：相同 409 个、内容不同 150 个、桌面缺失 22 个、桌面后续新增 29 个。比较时忽略 CRLF/LF 差异。
- 全量对比结果见 [逐文件清单](merge-f08c8176-files.csv)。运行数据、密钥、模型与依赖目录不属于 Git 版本文件。

## 合并功能

- 首页布局：板块排序、默认板块、紧凑时钟、输入框停靠；兼容经典和像素主题。
- 随想：富文本编辑、保存、删除、时间显示和 HTML 清理。
- 待办：添加、编辑、完成、删除、截止时间倒计时与排序。
- AI 焦点导图：读取近 14 天对话和随想，本地/远程 AI 生成，节点拖动、编辑、删除、追问和重置。
- 首页周日程：恢复嵌入时间轴及创建日程入口，并恢复 WeekTimeline 的可选高度参数。
- 数据清理：在新版 DataSettings 中补回随想、导图与位置清理，同时清理新增的待办数据。

## 指定提交涉及的 25 个文件

| 文件 | 合并方式 |
| --- | --- |
| `src/main/ai/provider-resolver.ts` | 仅合入导图功能增量，保留新版代码 |
| `src/main/ipc/handlers.ts` | 仅合入导图功能增量，保留新版代码 |
| `src/main/providers/llm-provider.ts` | 仅合入导图功能增量，保留新版代码 |
| `src/main/providers/types.ts` | 仅合入导图功能增量，保留新版代码 |
| `src/preload/index.ts` | 仅合入导图功能增量，保留新版代码 |
| `src/renderer/components/home/AssignmentTodos.tsx` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/FocusCloud.tsx` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/FocusGraphView.tsx` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/FocusNodeEditor.tsx` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/HomeCapture.tsx` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/HomeLayoutEditor.tsx` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/ThoughtsPanel.tsx` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/assignment-todos.css` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/focus-graph-storage.ts` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/home-layout.ts` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/thoughts.css` | 恢复指定版本的功能实现 |
| `src/renderer/components/home/thoughts.ts` | 恢复指定版本的功能实现 |
| `src/renderer/pages/HomePage.tsx` | 恢复指定版本的功能实现 |
| `src/renderer/pages/SettingsPage.tsx` | 保留新版页面；对应功能迁入 DataSettings.tsx |
| `src/renderer/styles/focus-cloud.css` | 恢复指定版本的功能实现 |
| `src/renderer/styles/home-layout.css` | 恢复指定版本的功能实现 |
| `src/renderer/styles/pixel16.css` | 恢复首页样式；保留新版对话侧栏及其他样式 |
| `src/shared/focus-graph.ts` | 恢复指定版本的功能实现 |
| `src/shared/focus-words.ts` | 恢复指定版本的功能实现 |
| `src/shared/ipc-contracts.ts` | 仅合入导图功能增量，保留新版代码 |

## 验证

- `npm run typecheck`：通过（main、renderer、mobile）。
- `npm test -- --reporter=dot`：116 个测试文件、819 项测试全部通过。
- `npm run build`：通过。
- 新增首页交互和导图 IPC 回归测试，覆盖布局保存、随想安全格式、待办编辑、经典/像素主题导图生成与编辑、失败保留数据、输入校验和时间过滤。
- AI 生成使用模拟服务验证；未调用用户的真实 AI 服务。
