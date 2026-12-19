# Paradox Haze — Token Observatory

基于 [Evanyuan666/tokscale](https://github.com/Evanyuan666/tokscale) 的个人 AI 用量仪表盘。只在本机运行，使用 Tokscale 读取真实记录。界面不需要登录、数据库、外部字体或图表服务。

## Windows 添加到桌面

安装 [Node.js 20 或更高版本](https://nodejs.org/)，将压缩包完整解压到固定位置，双击 **Add-to-Desktop.cmd**。首次安装需要联网下载 Tokscale。完成后，双击桌面的紫色星环图标即可打开本机仪表盘。重复运行会复用当前安装的快捷方式。请保留解压文件夹，移动目录前先删除旧快捷方式，再从新目录重新添加。此操作不设置登录启动。

## 启动

需要 Node.js 20 或更高版本。Windows 下双击本目录的 `Start.cmd`，首次运行会按需通过 npm 安装锁定版本的 Tokscale CLI，并打开默认浏览器。保持终端开启，按 Ctrl+C 停止。

也可以从仓库根目录运行以下命令。若已下载独立包，在解压目录中跳过第一行。

```sh
cd observatory
npm ci --ignore-scripts
npm start
```

访问 [http://127.0.0.1:4317](http://127.0.0.1:4317)。可用环境变量 `PORT` 改端口。默认优先调用仓库内 `target/release/tokscale`（Windows 为 `tokscale.exe`），其次使用本目录安装的 `@tokscale/cli@4.26.1`。可用环境变量 `TOKSCALE_BIN` 明确指定兼容的原生二进制文件绝对路径。已有二进制文件时可直接运行 `node server.mjs`。不需要改变仓库根目录的 Bun 依赖。

## Windows 登录启动

若已在当前用户的启动目录中部署 Paradox Haze 快捷方式，登录后服务会最小化运行。请保持安装目录和 Node.js 的位置不变。双击 Start.cmd 可打开已运行的服务。关闭名为 Paradox Haze 的终端会结束当前服务。要取消登录启动，在 Windows 启动应用中禁用 Paradox Haze，或从用户启动目录移除对应快捷方式。独立压缩包不会自动写入系统启动目录。

## 人民币费用

概览显示四个周期的人民币费用。展开“全部模型与计价依据”可按模型查看金额、费用占比、Token 数、每百万 Token 的实际混合均价和计价来源。均价包含缓存命中，用已计价的人民币金额除以对应 Token 数后乘以一百万。占比按已计价费用计算。

- 优先使用 Tokscale 返回的费用，保留平台回报（含明确为零的金额）、自定义价格、目录估价和混合来源。混合金额无法再拆分。没有可信报价时，仅对内置表中匹配的模型按基础单价估算。输入、输出（含独立推理）、缓存读取和缓存写入分别计算，不重复累计。
- 内置单价取自 2026-12-19 的 Tokscale 公开目录快照（LiteLLM、OpenRouter）。参考 [OpenAI 价格](https://developers.openai.com/api/docs/pricing) 与 [DeepSeek 价格](https://api-docs.deepseek.com/quick_start/pricing/)。模型别名、长上下文、推理档位、峰谷时段等可能使目录与实际账单存在差异。未估算订阅月费、税费、折扣或赠送额度。
- 无日期用量仅计入累计 Token。缺价和缺少必要费率的记录未计入费用，不视为免费。工作目录汇总与每日明细重叠，避免重复收费，CSV 的 workspace 行不分摊费用。CSV 的 cost_cny、cost_source、unpriced_tokens、usd_cny、fx_date 分别为人民币金额、价格来源、未计价 Token、汇率和汇率日期。JSON 同时保留 CLI 的美元原值及人民币分类小计。
- 运行期间首次扫描及此后每 24 小时尝试用 Tokscale 的 pricing refresh 获取公开目录，并用[欧洲央行参考汇率](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml)同日的 CNY/EUR 与 USD/EUR 计算美元兑人民币汇率。全部历史用量按同一汇率折算，日期显示在面板上。更新失败使用缓存或内置参考值，一小时后重试。设置环境变量 PARADOX_OFFLINE=1 可禁用联网更新。价格和汇率请求不包含个人用量、项目路径或对话内容。

## 使用

- 打开页面或点右上角刷新即可重新扫描。页面可见时每分钟自动刷新，后台标签页与弹窗打开期间暂停。没有记录时显示空状态。扫描失败时会保留上一次成功的结果并提示错误。
- 概览采用 Tokscale 的 `scanner.bucketTimezone`，未设置时使用本机时区。本周从周一开始，本月从 1 日开始。小折线依次展示近 7、28、90、180 天的走势，最后一张按周归并。
- 趋势可切换日、周、月和查询跨度，首尾按所选日期截断。热力图按年度切换 2D 和 3D，颜色和柱高按当年日用量相对峰值的平方根缩放。悬停、触摸或用方向键查看精确数值，手机可横向滚动。
- 平台以 Tokscale 客户端为准，模型按模型 ID 合并。时间筛选仅改变平台与模型。工作目录按 CLI 的 workspaceKey 分组，展示累计值，原因是 graph 不含逐日工作目录。仅展示末级名称，同名目录加序号区分，序号仅在当前扫描内有效。未提供目录的记录归入“未归类”。
- 在 Token Challenge 右上角设置正整数目标和周期。预设每月 100,000,000 Token，仅作为可编辑目标。设置保存在当前浏览器和端口的 localStorage。完成率可超过 100%，进度条在完成时填满。
- 导出包含本次扫描的完整结果。JSON 的 days、projects 和 totals 分别是每日明细、累计目录统计与概览。CSV 带 UTF-8 BOM，用 section 区分 summary、daily、undated 和 workspace。各部分存在重叠，请在单一统计口径内求和。分享前请检查客户端、模型和目录名称。

## 代码分析与实现

1. 原仓库的 crates/tokscale-core 负责扫描本地客户端与缓存、解析为 UnifiedMessage、去重并聚合。crates/tokscale-cli 在 main.rs 中把报表转成 JSON，packages/cli 提供原生程序启动入口。独立的 reports.mjs 串行调用以下命令，沿用上游采集逻辑。未改动原 CLI、核心与发布流程。
2. 原有 Next.js 的 /local 页面由 DataInput 和 GraphContainer 加载导出文件，TokenGraph2D 与 TokenGraph3D 负责展示。原页面保持原样。这里用独立的浏览器模块和 SVG 实现同类交互。server.mjs 只向回环地址提供白名单内的静态资源与报表，public/stats.mjs 处理日历分组与 CSV，public/charts.mjs 绘图。
3. 运行 `npm test` 测试边界和接口。可用下面的 monthly 命令逐月核对趋势，用 models 的 `--since YYYY-MM-DD --until YYYY-MM-DD` 核对选定日期。测试夹具只存在于 test 目录，服务不提供该目录。

```sh
tokscale graph --offline --no-spinner
tokscale models --json --group-by workspace,model --offline --no-spinner
tokscale monthly --json --offline --no-spinner
```

每日总量直接使用 graph 的 totals.tokens。明细遵循 TokenBreakdown::total，将 input、output、cacheRead、cacheWrite、reasoning 相加，cacheWrite1h 已计入 cacheWrite。无日期余额仅加入累计和目录报表。若正在生成新会话，两次扫描可能存在时间差，总数不符时会提示。超出 JavaScript 安全整数范围的数据会报错。

## 数据与许可

扫描使用 `--offline`，不会主动同步云端历史或提交用量。Tokscale 仍可按其默认行为写入本地配置与缓存，支持 `TOKSCALE_CONFIG_DIR`。原始会话和完整目录键不发送到页面。缺失、本地无法解析或尚未同步的记录无法计入，采集与定价提示见启动终端。本地服务不提供多用户认证，请勿转发到公网。

Tokscale CLI 与核心 © 2025 Junho Yeo，沿用仓库 [MIT 许可证](./LICENSE)。独立仪表盘采用 MIT。原 [Web 应用](https://github.com/Evanyuan666/tokscale/tree/main/packages/frontend) 的 AGPL-3.0-only、内容数据许可与原署名保持不变。此独立包不含原 Web 应用代码或数据集。
