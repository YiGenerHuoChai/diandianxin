# 大学生 AI 使用 · 自动报告平台（ai-report）

> 演示内测版 v0.1，已部署在 <https://airesearch.diandianxin.cn/>（备用 <https://ai.diandianxin.cn/>）。
> 当前仍使用 **占位示例问卷 `0.1-demo`**；个人报告已接入 DeepSeek（本地 mock 模式仅用于测试）。
> 这是用于展示流程的临时演示版，**不是正式施测工具**；正式施测前必须换成真实问卷、真实编码规则并完成隐私合规。

## 现在能做什么

- 匿名填写 21 题问卷 → 按固定编码表计分 → 生成只属于本人的四维报告（`/report#<token>`）
- 报告访问凭证只保存在提交者的浏览器 localStorage，以及服务器端的 SHA-256 哈希里
- 研究者台（`/admin`，需要 `ADMIN_KEY`）：匿名汇总、题目分布、最近提交、JSON 导出 / 导入
- 总体发现页（`/insights`）目前是占位页（正式样本与真实问卷到位后再更新）
- 演示版每天最多接受 30 份网页提交（`MAX_WEB_SUBMISSIONS_PER_DAY`），全站 `noindex, nofollow`
- 个人报告用**绿 / 赭黄 / 砖红**三级语义色（资源维度越高越绿，依赖风险越低越绿）标识状态，
  含四维雷达的等级着色、每维 0–100 三段色带与位置刻度、等级标签与「等级速览」计数；频率题也有 4 段小刻度
- 个人报告支持浏览器「保存 / 打印为 PDF」；A4 打印为**白底墨字**（包括「三个小行动」区），无整块深色背景
- 同一份报告的页面不含姓名、学号、手机号；年级 / 专业为可选、只进汇总，不进模型提示词

## 本地预览

当前预览地址：<http://127.0.0.1:8787/>（由 `wrangler dev` 提供）

```bash
cd ai-report
npm install
# .dev.vars 需有 ADMIN_KEY=<随机值>；只验证流程可加 LLM_MOCK=1，真实调用放 DEEPSEEK_API_KEY
# 本机沙箱里 TEMP/TMP 要指向项目内目录，否则 workerd 会因 miniflare-email-store 无权限报错
export TEMP="$PWD/.wrangler/tmp" TMP="$PWD/.wrangler/tmp"
npx wrangler d1 migrations apply ai-report-db --local
npx wrangler dev --ip 127.0.0.1 --port 8787
npm test
```

- `.dev.vars` 与 `.wrangler/` 已在 `.gitignore`；密钥与本地测试库不应该提交。
- `ADMIN_KEY` 的本地副本在仓库外：`D:/DeepSeek/工作区/大学生AI使用报告平台/_private/admin_key.txt`
- `.dev.vars` 里 `LLM_MOCK=1` 时不会调用 DeepSeek；真实调用需要 `DEEPSEEK_API_KEY`（本地放到 `.dev.vars`，云端用 `wrangler secret put`），并去掉 `LLM_MOCK`。

## 线上演示版（2026-12-18 已部署）

- 主入口：<https://airesearch.diandianxin.cn/>；备用：<https://ai.diandianxin.cn/>
- Cloudflare Worker `ai-report`，D1 数据库 `ai-report-db`（SQLite，`0001_init.sql` 已应用，线上表初始为 0 条）。
- `ADMIN_KEY`、`DEEPSEEK_API_KEY` 用 `wrangler secret put` 存在 Worker secret 中；`CLOUDFLARE_API_TOKEN` 在仓库外的 `_private/cloudflare_api_token.txt`。
- 重新部署：`npx wrangler deploy`（需 `CLOUDFLARE_API_TOKEN` 与 `CLOUDFLARE_ACCOUNT_ID`）。`ai-report.202411061026.workers.dev` 在本机 DNS 解析异常，不对外提供，请使用自定义域；以 `airesearch.diandianxin.cn` 为准。
- 线上验收用测试答卷已在 D1 中删除，当前研究者台为 0 条。演示版仍每日限 30 份网页提交，全站 noindex。

## 目录

| 路径 | 用途 |
|---|---|
| `src/questionnaire.js` | 占位问卷（21 题、四个维度，每个维度 4 题，每个维度 1 道反向计分） |
| `src/scoring.js` | 校验、计分（0–100 相对刻度）、只含分数与标签的 facts |
| `src/prompts.js` | 固定系统提示词 + JSON 输出结构；`PROMPT_VERSION=personal-2026-12-18.v2`（结论先行） |
| `src/reporting.js` | DeepSeek 调用、JSON 提取、结构校验、mock 报告 |
| `src/aggregate.js` | 群体描述统计（不展示任何个人答案） |
| `src/worker.js` | API、静态资源、管理员鉴权、导入 / 导出 |
| `public/` | 无框架前端：首页、问卷、报告、研究者台、总体发现占位页 |
| `migrations/0001_init.sql` | D1 的 `submissions` 表（`aggregate_reports` 备用） |
| `tests/ai-report.test.mjs` | Node 内置测试：问卷结构、校验、计分、提示词去标识、mock 报告、汇总 |

## API（均同源）

- `GET /api/health`、`GET /api/questionnaire`
- `POST /api/submissions` → `{ id, token, reportUrl }`；`POST /api/report/generate`（body `{token}`）→ `202 generating`；`POST /api/report/get`（body `{token}`）
- `POST /api/admin/session`（body `{key}` 验证口令）→ 后续 `POST /api/admin/overview|aggregate|export|import` 需带 `Authorization: Bearer <ADMIN_KEY>`

导入格式：导出的 JSON 数组，或 `[{ "external_id": "...", "created_at": "...", "answers": { "b1": 3, ... } }]`。仅接受当前问卷版本；每次最多 5000 行（6 MB）；相同 `external_id` 忽略不重复；导入行只进入汇总，不生成个人报告，不会生成访问令牌。

## 正式施测前还差什么

1. 用真实的施测问卷替换 `src/questionnaire.js`（题号、选项、维度、反向题、计分规则要按真实编码表重建）。
2. 导入已有真实数据前，确认知情同意和数据合规；本地当前只有演示和测试数据，线上演示库已清空为 0 条。
3. 真实 DeepSeek 调用已用小样验证通过；提交正式问卷后需重新验证提示词与结构校验。
4. 正式发布前请用户确认演示版看起来没问题，再决定是否去掉「演示内测」标识、开放正式入口；正式版需评估提交频控与滥用风险。

## 变更记录

- **2026-12-18 · 报告可视化与打印修订（预览反馈）**：
  - 修复打印 PDF 时「接下来，三个小行动」整区被强制黑底浅字的问题；现在打印统一为白底墨字，仅保留细分隔线。
  - 参考用户提供的成熟报告，只借鉴其「用颜色区分风险等级、图表承担主要解释」的思路，不复制其素材或版式；
    新增三级语义色、分段色带、等级 pill、雷达等级着色与频率小刻度。
  - 个人报告提示词升为 v2：`dimension_notes` 第一句先给状态判断，`summary` 先给整体结果；
    mock 报告同步更新，仍只用于本地流程演示（`model=local-mock`）。
