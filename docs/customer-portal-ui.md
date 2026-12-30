# 顾客端 84 屏 1:1 复刻页面（`prototype/customer-h5`）

按 `F:\明月之梦\明月台球-顾客端与管理员端.pdf` 的 84 屏原型逐屏还原的顾客端页面：**原图底图 + 文字坐标重绘 + 透明热区**，全部状态由真实后端接口驱动（与 `docs/customer-portal.md` 的 Java 后端同一套接口口径；工作区 `server/` 内有零依赖 Node 等价实现用于本机直接运行）。

## 1. 运行与验证

```bash
cd prototype/customer-h5
npm start          # http://127.0.0.1:8787/  （1:1 复刻页面；/console 为旧联调台）
npm test           # 31 项后端/算法测试（node --test）
npm run demo       # 黄金路径接口演示
```

页面底部是演示工具条（不属于原型画面）：切换 4 个演示账号（1234 小林 / 5678 阿远 / 9012 老陈 / 5566 大刘）、拨钟 +1/+10 分、模拟验券、占台演示、重置演示数据。

时长相关的演示都按**服务端时钟**推进，建议每次演示前先点「重置演示数据」：重置后 01/02/05/07/11 使用中、08 暂停预约、04/09/10 已被他人预约、03/06 与平面图顶部、03 号台正上方的**麻将桌（MJ）**空闲可预约（共 3 张可订），小林未授权手机号且有 3 张历史票根。

## 2. 复刻方法（PDF → 屏幕模板）

1. **文本层**：用 PyMuPDF 读取每页 `get_text('dict')` 的 spans（390×844 设计坐标，PDF 文本层含康熙部首异体字，先归一化）；按基线把同字号的 span 合并成行；斜排文字按字符链求角度 `rot`。
2. **可见性判定**：原页里被弹层/遮罩压暗的文字按「与角点背景对比度」过滤（如授权弹层上被压暗的预约信息文案）。
3. **取色**：由 921×1993 高清渲染图逐行采样（`dist >= p96*0.85` 像素的中位色）；对误采样成背景色的行再用原文与底图差异重取。
4. **墨迹实测**：在渲染图上量每行真实墨迹框，修正 PDF 文本层的 x 偏移（如「预约记录」「联系门店」等）。
5. **擦除 + 底图**：逐行在渲染图上用粗到细的扩散修补（`fill_region`）擦掉文字，得到干净底图 `assets/bg/<name>.jpg`；个别区域（规则弹层勾选行、票根斜排字、我的页卡片、授权按钮、须知残影等）另做重建/抹平。
6. **布局**：每行输出 `{t, x, y, s, rot, color}`（设计坐标 390×844，`rot` 为顺时针角度），存 `assets/layout/<name>.json`。
7. **前端**：`<img>` 铺底 + 每行绝对定位文字（`font-size = s`，`top = y - 1`，`rotate(-rot)`）+ 透明 `.hit` 热区；每次进入屏幕根据后端数据选模板并替换文案。

模板生成脚本不随仓库交付（依赖原始 PDF）；构建出的模板（底图 + 布局）已随本目录提交。R6 轮新增/重建的资产：

- `assets/bg/map_none|map_03|map_06|map_mj.jpg`：选台页恢复与其它页一致的 **921×1993（设计 390×844）**。原平面图整体纵向压缩约 10%，腾出上方一条与吧台同高的横带，在**03 号台正上方**（与吧台平行）放**一张**俯视麻将桌插画（金边 + 绿绒面 + 牌墙 + 骰子，宽 56×高 46）；横带地面由原图真实地面逐列镜像补出（竖板缝连续），不显示「麻将区」牌匾；`map_mj` 用于「我的有效预约不是 03/06」时的横幅态（含麻将桌）。
- **品牌更名（R8）**：原型 PNG/PDF 里烘焙进图片的「明月台球」全部替换为「明日之星」——选台底图霓虹招牌（4 张 `map_*.jpg`，抹掉原字后以同尺寸重排并加暖光晕）、我的页门店卡片文字与缩略图内小招牌；文字层的 15 个布局 JSON、`index.html/console.html` 标题、后端 `POLICY.STORE_NAME`（`/customer/home` 的 `store.name`）同步改名。PDF 源文件名仍为《明月台球-顾客端与管理员端.pdf》。
- **我的页（R8）**：`my_empty.jpg` / `my_active.jpg` 重排为四行菜单（预约记录 / 预约须知 / 联系门店 / **地图指引**，第 4 行新增与其它行同风格的定位 pin 线性图标），门店卡片整体下移 36px；热区同步更新。
- `assets/bg/guide.jpg`（新建，`guide.json`）：由 `contact.jpg` 抹去红球与残影后的空白底图，作为「地图指引」页底图；页面主体（示意地图 SVG、路线动画、门店信息卡、导航按钮）由前端 `#extra` 渲染。
- `assets/bg/detail_mj_*.jpg`（4 套）：麻将桌详情（可预约 / 已占用 / 已预约 / 暂停预约），台面插画为麻将牌。
- `assets/bg/home_empty.jpg` / `home_active.jpg`：白球、球杆、底部旧标签栏已从底图抹除（多项式曲面拟合 + 毛毡颗粒移植 + 羽化，无接缝）；底部标签栏改由 `assets/icons/tab_*.png` + CSS 药丸重绘；白球改由 `assets/sprites/ball_white*.png` 精灵绘制（`sprites/home_fx.json` 存圆心/半径/球杆几何）。
- `assets/bg/my_ticket_plate.jpg` / `ticket_tocome_plate.jpg`：撕票动效用的「已去票」底板。
- 选台页每张台子（含 04/05 横向窄卡与麻将桌）在状态下方新增台型小字（星牌斯诺克 / 脸谱斯诺克 / 金腿斯诺克 / 银腿斯诺克 / 普台·中式八球 / 麻将）。

## 3. 模板 ↔ 原型屏

| 模板 | PDF 页 | 页面/状态 |
| --- | --- | --- |
| `home_empty` | 1、84 | 首页（无有效预约） |
| `home_active` | 9、10 | 首页（有预约：剩余倒计时、查看预约券、今日 N 组） |
| `map_none` | 24、75 | 选台预约（无保留台；12 张台（01–11 + 麻将桌）的台号/状态/台型由 `/customer/map` 实时生成；设计高 844） |
| `map_03` / `map_06` / `map_mj` | 7 / 8 / — | 选台预约（顶部「已为你保留 XX」+ 剩余时间横幅；`map_mj` 为保留台不是 03/06 时的通用横幅底图） |
| `detail_snooker_avail` | 63 | 球台详情 · 斯诺克 · 可预约（现场预约面板 ¥20/立即预约） |
| `detail_snooker_plain` | 61 | 球台详情 · 星牌斯诺克 · 已占用 |
| `detail_snooker_reserved` | 64 | 球台详情 · 已预约（预约人微信名） |
| `detail_snooker_paused` | 70 | 球台详情 · 暂停预约 |
| `detail_cn8_avail` | 63 底 + 面板 | 球台详情 · 中式八球 · 可预约 |
| `detail_cn8_plain` | 60 | 球台详情 · 中式八球 · 已占用（球号来自底图原图） |
| `detail_cn8_reserved` | 72 | 球台详情 · 普台 · 中式八球 · 已预约 |
| `detail_mj_avail` / `_plain` / `_reserved` / `_paused` | — | 麻将桌详情（可预约 / 已占用 / 已预约·预约人 / 暂停预约），与球台共用同一套预约、押金、票根验券流程 |
| `rule_sheet` / `rule_sheet_06` | 5 / 6 | 预约规则确认弹层（03 / 06 号台） |
| `booking_info` | 22 | 预约信息（微信手机号未授权） |
| `booking_info_filled` | 27 | 预约信息（已授权，显示尾号） |
| `auth_sheet` | 25 | 授权微信手机号弹层 |
| `pay` | 57 | 支付演示（¥20.00、模拟支付成功、取消支付、占台演示） |
| `pay_result_fail` | 78 | 预约结果 · 该球台已被占用 |
| `my_ticket`（`pay_success` 同底） | 31 | 我的预约票面（整张奖券，待到店） |
| `ticket_tocome` | 26 | 预约票根 · 撕开验券联（`到店请向吧台报手机尾号` 6° 斜排 + 8629 大字距） |
| `ticket_checked` | 24 | 预约票根 · 已验券（已验券印章、押金已原路退回） |
| `ticket_refunding` | 28 | 预约票根 · 押金原路退回中（退款模式 REFUNDING） |
| `ticket_cancelled` | 23 | 我的预约 · 已取消（已取消章 + ¥20 已原路退回/原路退回中） |
| `ticket_timeout` | 51 | 我的预约 · 已超时（已超时章 + ¥20 已扣除 + 申请押金申诉） |
| `my_active` | 12 | 我的（有预约：卡片、查看预约券、倒计时） |
| `my_empty` | 14 | 我的（暂无预约） |
| `myres_none` | 15 | 我的预约（空） |
| `myres_empty` | 21 | 我的预约票面底层（备用） |
| `tickets_list` | 52 | 我的票根列表（4 卡：纸票锯齿边 + 印章由前端按数据生成） |
| `tickets_list_active` | 81 | 我的票根列表（首卡待到店，备用模板） |
| `appeal_choose` | 53 | 押金申诉 · 选择问题 |
| `appeal_done` | 50 | 押金申诉 · 申诉已提交 |
| `notice` | 83 | 预约须知 01–04 |
| `contact` | 74 | 联系门店（R8 起显示门店地址与电话） |
| `guide` | — | 地图指引（`my_empty`/`my_active` 第 4 行或门店卡片进入；纯前端示意地图 + 三路地图导航） |
| `blocked` | 11 | 当前预约拦截（已有一笔有效预约，去点其它空闲台时进入） |
| `tip_occupied` | 59 | 球台状态 · 这张球台已被占用 |
| `tip_paused` | 56 | 暂停预约 · 本台暂不接受预约 |
| `cancel_confirm` | 2 | 确认取消 03 号台预约？弹层（球台释放 + 押金原路退回） |
| `cancel_result` | 4 | 取消结果 · 预约已取消 |

## 4. 前端路由与状态机（`public/app.js`）

| 路由 | 进入条件 | 数据接口 |
| --- | --- | --- |
| `home` | 启动 / 返回首页 | `GET /customer/home`（无 active → `home_empty`，有 → `home_active`） |
| `map` | 首页「立即预约/查看球台」（先播 430ms 球杆击球动效） | `GET /customer/map`；`myActive.tableCode` 为 03/06 时用 `map_03`/`map_06`，其它台（含麻将桌）用 `map_mj`；台号、状态、台型实时生成 |
| `detail` | 点地图球台/麻将桌 | `GET /customer/tables/{code}`；`action=VIEW_ACTIVE` → `blocked`；`HELD+VIEW_TICKET` → 票面；`ballKind=MAHJONG` 用 `detail_mj_*` |
| `rule` | 详情/预约信息「立即预约/查看预约规则」 | `bookingRules`；勾选框可切换，未勾选时按钮提示 |
| `booking` | 规则确认后未授权手机号 | `GET /customer/me`；`booking_info` / `booking_info_filled`；微信名可编辑（`PATCH /customer/me`） |
| `authSheet` | 预约信息「授权手机号」 | `POST /customer/phone/authorize`（演示码 13800008629） |
| `pay` | `POST /customer/reservations` 建单后 | 模拟支付成功 `POST /dev/payments/{paymentNo}/simulate-success`；取消支付 `POST /customer/payments/{paymentNo}/cancel`；占台演示 = 现场开台后支付冲突 |
| `payFail` | 支付冲突（`status=PAY_CONFLICT`） | 票根视图 `conflictReason` → 映射标题 |
| `ticket` | 首页「查看预约券」/票根列表点卡 | `GET /customer/reservations/{id}`；按 `status` 选模板（WAIT_PAY→pay、PAY_CONFLICT→payFail、ACTIVE→`my_ticket`/`ticket_tocome`、FULFILLED→`ticket_checked`/`ticket_refunding`、CANCELLED、TIMED_OUT） |
| `cancelConfirm` / `cancelResult` | 票面「取消预约」→ 确认 | `POST /customer/reservations/{id}/cancel` |
| `mytab` | 底部「我的」 | `GET /customer/reservations/active` → `my_active` / `my_empty` |
| `myres` | 首页「我的预约」卡片 | `active` 为空 → `myres_none`，否则进票面 |
| `tickets` | 我的「预约记录」/票面「预约记录› / 全部票根›」 | `GET /customer/reservations?tab=ALL`，前端绘制纸票卡片 |
| `appealChoose` / `appealDone` | 超时票根「申请押金申诉」 | `POST /customer/reservations/{id}/appeals`（`OVERDUE_DISPUTE` / `REFUND_NOT_RECEIVED`） |
| `notice`/`contact`/`blocked`/`tip` | 各入口 | 静态模板 |
| `guide` | 我的「地图指引」行 / 门店卡片 | 静态模板 + 前端 `extra`：SVG 示意地图（定位点脉冲、路线流动虚线 + 移动标记）、门店信息卡、复制地址、高德/百度/腾讯地图深链（`uri.amap.com/marker`、`api.map.baidu.com/marker`、`apis.map.qq.com/uri/v1/marker`） |

**动态内容口径**

- 倒计时：只用 `remainingSeconds`（服务端时钟），前端每秒 `mm:ss` 递减，到 0 自动重新拉取当前屏。
- 票面字段：`ticketNo`（`MMDD-台号`）、`arriveBy`（`HH:mm`）、`phoneLast4`（大字距 8629）、`name`、`depositAmount`、`dateLabel`（已取消/超时票根的日期）、`fulfilledAtLabel`（验券时间）。
- 台型文案对齐 PDF：`JINTUI→金腿斯诺克`、`YINTUI→银腿斯诺克`、`PUTAI→普台 · 中式八球`、`XINGPAI_SNOKER→星牌斯诺克`、`LIANPU_SNOKER→脸谱斯诺克`；地图台面短文案按 `ballKind` 显示。
- 印章：`已验券`（绿）、`已取消`（灰）、`已超时`（红）、`退款中`（灰）、`已退款`（灰）；列表卡用 16px 小章，票面用 24px 大章（-9°）。
- 卡片：343×135 纸票（SVG 路径：顶部大圆角 + 底部锯齿撕边 + 虚线分隔 + 投影），由 `buildCard` 生成。

**交互动效（R6）**

- **首页击球**：点「立即预约 / 查看球台」或白球（空态/激活态均可）→ 球杆后拉、前推击中白球、白球带模糊飞出 + 击球点高光，总时长 430ms（≤0.5s），结束后进入选台页。
- **票根撕下**：`my_ticket`（我的预约）在虚线处按住从左往右（或从右往左）划过即沿锯齿撕开——上半票留在原位、下半票（含到店提示、尾号大字、验券联）随撕口下垂并向一侧甩出，被撕口切到的尾号数字同时裂成左右两半并反向错位；松手未撕完会回弹；轻点票面仍是切换到「预约票根·出示联」。`ticket_tocome` 按住票根拖动即整体随手指平移+倾斜，超过阈值甩出。撕下完成后自动调用 `POST /dev/staff/verify` 进入「已验券」票根页（印章 + 撕口锯齿）。调试条「模拟验券」在票根页可直接触发同一段动画。
- **倒计时**：首页/票面/选台的「剩余 mm:ss」仍按服务端 `remainingSeconds` 每秒递减。

**地图指引（R8，纯前端）**

- `我的` 页第 4 行「地图指引」与底部门店卡片（电话按钮除外）均可进入 `guide` 页；顶部返回、底部「返回我的」回 `我的`。
- 示意地图为内联 SVG（街区/公园/湖面/体育中心/道路与路名），含「我的位置」蓝点脉冲、绿色短虚线路线（`stroke-dashoffset` 流动）与沿路线移动的小圆点、门店气泡「明日之星台球厅 / 距你 1.2 km · 约 5 分钟」。
- 导航为前端深链（`target="_blank"`）：高德 `uri.amap.com/marker`、百度 `api.map.baidu.com/marker`、腾讯 `apis.map.qq.com/uri/v1/marker`。门店名「明日之星台球厅」、地址「高新区星湖街 88 号 3 层（体育中心站 B 口步行 300 米）」、电话 `028-8888 0000`、GCJ-02 示意坐标（104.065920, 30.572260）、1.2 km / 驾车 5 分钟 / 步行 16 分钟均为前端常量（`STORE`），无后端依赖。
- 「复制地址」写入剪贴板（`navigator.clipboard`，失败回退 `execCommand`）并 toast 提示；电话按钮为 `tel:` 链接；`联系门店` 页文案同步为地址 + 电话。

## 5. 与 PDF 的已知差异（刻意或客观限制）

1. **字体**：浏览器用系统字体（微软雅黑/苹方）匹配原设计字体，字号/行宽按 PDF 文本层实测校正，字形细节无法逐像素一致。
2. **动态数据取代示例值**：时间（19:38→当前时间、20:03→`arriveBy`）、今日 N 组（`queueCount`）、票号（`MMDD-台号`）、日期（`12 月 28 日`→真实业务日）、用户名/尾号、退款模式等均取后端实时值；示例截图里若需要 PDF 同款值，可把系统时间/演示数据调整到对应日期。
3. **模板选择只覆盖 PDF 提供的画面**：PDF 只为 03/06 号台画了「已为你保留」横幅，其它台（含麻将桌）预约后复用 `map_mj` 横幅底图，文案（`已为你保留 XX` / 底部 `台名 · 台型`）按实时数据替换。
4. **票根列表**：卡片是前端按数据生成的（PDF 的 4 张示例卡对应小林的 3 张历史票根 + 当天记录）。
5. **流程差异**：PDF 中「预约信息」页与「支付演示」为原型演示（不会真实扣款）；本实现按后端真实状态机流转（支付成功 30 分钟保留、待支付 15 分钟失效、超时扣押、申诉等全部真实生效）。
6. **页面滚动/手势**：原型为静态屏，长列表不滚动（票根最多显示 4 张卡），未提供下拉刷新。
7. **麻将桌**：为满足「与其它台无区别」，预约信息/票根/票根列表卡片上的台面缩略图沿用所有台统一的红色台球插画，仅台名（麻将桌）、台型（麻将）、票号尾码（`MMDD-MJ`）区分；详情页使用麻将牌插画面板。规则弹层底图里「球台释放」为通用文案。
8. **地图指引/门店信息（R8）**：地图为前端绘制的示意地图（非真实地图 SDK），门店地址、电话、坐标、距离/时长均为演示常量，接入真实门店时替换 `app.js` 的 `STORE` 即可；导航按钮跳出当前页打开对应地图服务。

## 6. 同步到团队仓库

工作区根目录的 `一键同步到仓库.cmd`（或 `node sync-to-repo.mjs`）会：

1. 切到仓库副本 `rising-star-billiards-system` 的分支 `feat/customer-portal`；
2. 把本目录（`server/`，排除 `var/` 数据库）复制为仓库的 `prototype/customer-h5/`，并写入本文件到 `docs/customer-portal-ui.md`；
3. 提交并推送到 `origin/feat/customer-portal`（`--no-push` 只提交；`--dry-run` 只演练）。

后台 Java 后端（`backend/` 的 `com.billiard.manage.customer` 包、`V5__customer_portal.sql`、`V6__putai_demo.sql`）已在该分支中，无需重复同步。
