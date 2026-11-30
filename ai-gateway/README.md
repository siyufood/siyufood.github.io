# 思雨 ERP · AI 网关

给 jshERP 加的四块 AI 能力，独立进程、独立端口，**不改主后端 jar**。

| 能力 | 接口 | 说明 |
| --- | --- | --- |
| 智能问答 | `POST /api/chat` | 问库存、今天/本月销量、谁欠款最多、哪些货快没了、系统怎么用 |
| 自然语言开单 | `POST /api/order/parse` | 「给张三开 20 箱豆干 35 元」→ 单据草稿（不自动入库） |
| 经营日报 | `GET /api/report/daily?date=YYYY-MM-DD` | 当日销售额/单数/销量、热销 TOP、库存预警、应收 TOP |
| 发票 OCR | `POST /api/ocr/invoice` | `{imageBase64}` → 发票号、抬头、日期、价税合计、税额、明细 |

前端入口：页面右下角「AI」浮窗（`jshERP-web/public/ai-widget.js`，原生 JS，不依赖 Vue），登录页不显示。

## 部署

```bash
cd ai-gateway
cp config.example.json config.json     # 填 Key 与数据库
npm install                            # 只依赖 mysql2
node server.js                         # 监听 127.0.0.1:9997
```

`deploy/local/start-erp.ps1` 已内置：开机/一键启动时自动拉起 9997，并做 `/health` 探活；
启动失败只告警，不影响 ERP 主流程。

Caddy 里对应的一条：

```
handle /ai/* {
    reverse_proxy 127.0.0.1:9997
}
```

对外只需暴露 9999 一个端口：`http://<内网IP>:9999/ai/health`。

## 配置火山方舟

在 `config.json` 里填：

```json
"ark": {
  "baseUrl": "https://ark.cn-beijing.volces.com/api/v3",
  "apiKey": "你的方舟 API Key",
  "chatModel": "你的推理接入点 ID（ep-xxxxxxxx）",
  "visionModel": "视觉模型接入点 ID（发票识别用，可不填）"
}
```

- 填了 `apiKey` + `chatModel`：走大模型 + 函数调用（工具里只有 `stock / sales / topProducts / receivables / lowStock` 五个只读查询）。
- 没填或调用失败：自动降级为**本地规则问答**，库存/销量/欠款/预警照样能答。
- 发票 OCR 必须有 `visionModel`，否则接口返回「未配置视觉模型」。

## 安全约定

- 只读：所有 SQL 都是 `SELECT` + 参数化，禁止拼接用户输入。
- 开单只出草稿，写库仍走 ERP 自己的单据提交（有审核流）。
- `config.json` 已被 `.gitignore` 排除，Key 不进仓库。
