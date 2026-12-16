# 好友互联

适用于 2–5 人的独立双向会话。主进程使用 TypeScript、Node HTTP、Ed25519 和 sql.js，渲染进程只经受限的 Electron IPC 操作本机节点。身份、名片、重试与自动处理均不需要云服务、账号、发现服务、远程模型或中继。

## 1. SQLite 表结构

[完整建表 SQL 和事务封装](../src/main/social/store.ts) 随节点初始化执行。桌面好友库为当前资料目录里的 `social.sqlite`。Windows 默认目录是 `%LOCALAPPDATA%\时屿数据\data`，可在[存储管理](usage.md#存储管理)核对实际位置。开发时 `PA_SHARED_DIR` 可指定共享根目录，`PA_USER_DATA` 直接指定资料目录并优先于位置配置。原有日历仍由 `ScheduleService` 管理。

| 表 | 主键 | 数据与用途 |
| --- | --- | --- |
| identity | id 固定为 1 | Ed25519 公钥、受保护的私钥、昵称、监听地址、启用状态和专注截止时间 |
| friends | pubkey | 名片资料、信任标志、对端专注状态和版本 |
| contact_settings / contact_avatars | peer | 本机备注、标签、置顶、静音、已读位置、好友签名档和本地头像 |
| my_status | id 固定为 1 | 离开标记及向好友展示的个性签名 |
| messages | 自增 seq | 唯一 msg_id、会话对端、方向、类型、完整签名信封、过期与通知状态 |
| outbox | seq 引用 messages | 收件人、紧急标记、尝试次数及下次重试时间。重试复用原始信封 |
| invitations | msg_id | 冲突标志和 pending、accepted、declined 状态 |
| knowledge / skills | msg_id | 自动归档的完整胶囊、主人明确导入的配置 |
| checklist | peer、list_id、item_id | 版本、标题、勾选与删除标记 |
| pomodoros | peer、session_id | 开始、结束、参与状态与完成打卡 |
| meetups | msg_id | 过期时间、正在过去状态 |

一个文件由一个进程持有。每次提交后把 SQLite 镜像写入同目录临时文件，刷新并替换成功后才返回回执。写入失败会恢复磁盘上的版本。该方案适合小规模低频会话，整库导出开销随历史增长。桌面端通过 Electron safeStorage 保护私钥，需要保护私钥而系统密钥服务不可用时，好友互联会初始化失败。联调脚本只在临时目录中使用测试密钥。聊天正文、日历和知识内容在本地未加密。撤销好友会取消未发消息并停止信任，保留历史。碰头卡 TTL 控制展示及投递，数据库中仍保留历史记录。

## 2. 协议 Schema

[严格 Zod Schema 与推导出的 TypeScript 类型](../src/shared/social.ts) 是收发双方共用的协议。所有业务信封和控制信封都带 `msg_id`、`sender_pubkey`、`recipient_pubkey`、`timestamp`、`type`、`payload`、`signature`。ID 使用 UUID，时间使用 Unix 毫秒，时间窗口左闭右开，番茄时长使用秒。信封及嵌套对象拒绝未知字段。请求体上限为 128 KiB。

| type | payload 与处理 |
| --- | --- |
| chat | text、可选 reply_to 和 urgent。引用限定同一会话。可选 file 包含 name 和 Base64 编码的 data，界面限制 80 KB |
| reaction | target_id、emoji |
| schedule_invite | title、start、end、可选 location 和 note。与日历按分钟对齐 |
| schedule_reply | invite_id、status。只由本机确认动作生成 |
| availability_query | start、end，最多 7 天 |
| availability_response | query_id、windows，每项仅含 start、end。先合并忙碌区间再求补集，最多返回前 512 个窗口 |
| focus_status | status 为 focus、dnd 或 available，until 最长 24 小时，解除时为 0 |
| knowledge_capsule | title、summary、points、可选 code、tags、source |
| pomodoro_sync | action 为 start、join、end，共用 session_id、started_at、duration_sec，结束附 checkin |
| skill_config | kind 为 prompt、filter 或 parser，分别携带模板、过滤条件与动作、语言与脚本 |
| checklist_sync | list_id、item_id、updated_at，upsert 包含 text 与 checked，delete 保留删除标记 |
| meetup_card | create 包含 location、可选 note、expires_at，最长 24 小时。on_way 引用 card_id |
| ping / ack | 投递探测使用空对象。状态探测带 presence 标记，签名回执可附带状态、签名档、正在输入标记与最后已读消息 ID。for_signature 绑定被确认数据包 |

公钥是 Ed25519 原始公钥的无填充 Base64URL。签名输入为 UTF-8 编码的域前缀和去掉 signature 的规范 JSON。包前缀为 `pa-social/1/packet` 加换行，名片使用 `pa-social/1/card` 加换行。对象递归按键名排序，数组保持顺序，字符串沿用 JSON.stringify 转义，数字为整数。签名同样使用无填充 Base64URL。名片是签名后的 nickname、pubkey、address、signature 对象整体编码为 Base64URL。

## 3. 核心实现与接入

- [身份与名片](../src/main/social/identity.ts) 在本地生成密钥。名片自签能验证字段完整性，真实身份需双方当面或通过可信渠道核对公钥。
- [传输接口](../src/main/social/transport.ts) 定义 start、send、stop。HTTP 仅在指定地址接收 `POST /api/v1/social/inbox`，只允许回环、私网或 100.64.0.0/10 地址，端口 1024–65535。替换 Iroh 或 WebRTC 时注入 Transport，并为新地址格式扩展名片校验。
- [节点](../src/main/social/node.ts) 验证收件人、白名单和签名。重复消息只重发签名回执，ID 相同但内容不同会拒收。首次接收把信封、状态更新和自动回复置于同一事务。
- [调度器](../src/main/social/dispatcher.ts) 处理日程、空闲查询及协作状态。邀请抵达时检查冲突，确认时再检查，有新增冲突时要求再次确认。主人批准后通过现有日历服务写入事件和提醒。若在日历提交和回信之间意外退出，下次启动利用导入来源中的邀请 ID 补齐回复。清单按更新时间、发送人公钥、消息 ID 的字典序确定胜者，删除标记阻挡旧更新。
- [发件箱 Worker](../src/main/social/worker.ts) 按好友独立串行投递，有待发项时先发签名探测，探测和投递都验证签名回执。超时 3.5 秒，重试间隔从 1 秒递增至最多 15 秒。专注期间只允许紧急文字及专注控制消息越过暂存项。过期卡片及对应引用不补发。
- [好友页面](../src/renderer/pages/FriendsPage.tsx) 在三种主题下都可通过主导航的“好友”或 Ctrl+6 打开。开启连接后，即使没有待发消息，每位好友也会约每 3 秒收到一次签名状态探测。绿点表示在线，黄色表示忙碌，灰色表示离开或离线。连续 9 秒没有有效状态回执时显示离线。双方都需更新到支持状态探测的版本。
- 聊天标题栏和右侧资料卡都可查看历史记录，每页 40 条，支持按关键词搜索和加载更早记录。与好友互通个性签名、正在输入和已读状态。点击资料卡大头像可设置本地照片。备注、标签、置顶、免打扰和头像均在本机存储。共同文件与媒体栏可查看附件、知识胶囊及技能配置。
- [好友互联设置](../src/renderer/components/settings/SocialSettings.tsx) 仅管理昵称、本机地址与连接开关。监听默认关闭，[桌面运行时](../src/main/social/runtime.ts) 在本机保存开启状态。要修改昵称或地址，请先关闭连接。
- 在好友列表顶部点击加号交换名片，在聊天输入框旁点击加号发送卡片或紧急消息。要移除好友，请在好友资料底部点击“移除好友”并确认。未送达的消息将被取消。
- 本地模型可通过 `SocialOptions.onMessage` 接收已验证、已提交的消息。通知钩子按至多一次调用，失败不会回滚消息。内置逻辑不调用远程模型。用 `node.search('关键词')` 在隔离知识库检索完整胶囊，用 `node.importedSkills()` 读取主人已导入配置。未信任的知识、模板和脚本不得自动作为系统指令执行。

### 两台设备

1. 在 **好友** 页面点击左上角自己的头像，或打开 **更多 → 好友互联**。两端分别填写自己的固定地址，如 `http://192.168.1.20:47821` 和 `http://192.168.1.21:47821`。也可使用已有虚拟局域网的固定 IP。回环地址只能用于本机。
2. 开启连接，在好友列表顶部点击加号。双方核对公钥并分别粘贴对方名片。更换 IP 后重新交换名片，同一公钥会更新地址。
3. 选择好友后即可发送。关闭连接期间提交的普通消息仍留在本地，下次开启后自动投递。好友可查询空闲区间，连续查询可能推断忙碌规律。
4. Ed25519 提供签名认证，HTTP 正文可被链路上其他观察者读取。仅在可信网络或加密虚拟局域网中使用。当前实现使用固定 IP，未实现 mDNS、跨公网打洞、原生移动端适配或消息端到端加密。

## 4. 双节点联调

在已安装项目依赖的仓库根目录运行以下命令。全新检出先执行 `npm ci`。

```sh
npm run social:demo
```

[联调脚本](../scripts/social-demo.ts) 创建两个独立临时库和两个动态回环端口，互换名片后关闭 Bob。Alice 发日程与知识胶囊，再重启验证密钥和队列恢复。Bob 上线后自动接收并归档，脚本断言未确认前日历为空，再模拟主人接受和 👍 反馈，检查双方发件箱后清理临时目录。

```sh
npm test -- tests/integration/social.spec.ts
npm run typecheck
npm run build
npm run e2e -- tests/e2e/social.spec.ts
```

[集成测试](../tests/integration/social.spec.ts) 使用可控时钟和可模拟丢失回执的传输层。[桌面测试](../tests/e2e/social.spec.ts) 启动两个隔离 Electron 实例，从界面验证互加好友、聊天和表情回复。
