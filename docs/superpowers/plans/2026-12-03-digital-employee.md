# 财小智「你的小智」前端样例计划

## 产品入口

在现有 Agent 工作区左侧品牌下增加“你的小智”。入口参考 Dot 的小尺寸彩色圆形标记，沿用小智的猫耳、蓝白面屏和双眼。保留原首页和新建会话。HIKLINK 来源、消息详情及回传使用用户提供的 HikLink 应用图标。

## 日常协作

- 主对话可交办工作、接收进展、进入已有事项。每个事项以同一身份、原消息和产物贯穿后续对话。
- 差标私聊先问目的地，再按现有合成制度回答上海住宿标准。超标准问题带依据回到本人核对。
- 项目群连续咨询住宿报销材料和交通费发生日期。制度版本和原条款可以查看。
- 员工从群消息手动转交审批完成后何时到账的咨询，核对后模拟回传原消息。
- 领导从研发管理群交办 11 月差旅分析。员工可在原事项补充住宿人数、人均费用口径，查看更新后的报告并回传。
- 出差前通过智能提单准备申请；另一笔已结束的行程由小智主动整理报销草稿。填写、补正、核对和模拟提交均在右侧抽屉办理。

## 管理和数据

“管理小智”提供职责与计划、记忆偏好及授权与回复方式。常规咨询支持按样例授权自动回复；有例外或需判断的内容先私下核对。已有自动化并入职责与计划，保留计划记录访问路径。所有新增业务使用浏览器本地样例数据，示例制度和模拟回执如实标识。

## 验收

从首页和彩色入口进入主对话，检查消息来源、两轮追问、本人核对、原消息回传、重复转交、报告更新、两个表单的校验及模拟回执。检验刷新续办、已有导航、键盘和窄屏，运行前端类型检查、构建与相关用例。

## 本地预览与复核

在本分支根目录安装锁定依赖后，可启动仅含前端的预览：

```sh
pnpm --filter @caixiaozhi/web exec vite --config vite.agent.config.ts --port 5325
```

打开 [你的小智](http://127.0.0.1:5325/agent.html#employee)。浏览器保存本地示例。保留的首页会话、真实定时任务页面使用原有 Agno 服务。

```sh
pnpm check:demo:agent
pnpm build:demo:agent
pnpm exec vitest run tests/unit/agent-*.spec.ts tests/unit/digital-employee-finance.spec.ts tests/unit/employee-hik-threads.spec.ts tests/unit/business-conversation-report.spec.ts
node scripts/test-digital-employee-browser.cjs
```

浏览器检查使用本机 Chrome 和独立的临时浏览器上下文。可通过 `AGENT_DEMO_URL` 指定其他预览地址。
