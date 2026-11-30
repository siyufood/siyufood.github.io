#!/usr/bin/env node
/**
 * 思雨食品 ERP · AI 网关
 * ------------------------------------------------------------
 * 一个独立的 Node 服务，给 jshERP 提供四件事：
 *   1) 智能问答助手  POST /api/chat         （问库存、销量、欠款、库存预警、系统怎么用）
 *   2) 自然语言开单  POST /api/order/parse  （"给张三开 20 箱豆干 35 元" → 单据草稿）
 *   3) 经营分析日报  GET  /api/report/daily （当日销量/毛利/滞销/预警 + 人话总结）
 *   4) 发票单据 OCR  POST /api/ocr/invoice  （拍照识别发票号/抬头/金额/税额）
 *
 * 设计原则：
 *   - 不碰主后端代码，不改 jar，只读数据库；写操作一律返回草稿交给人确认。
 *   - SQL 全部参数化，只允许 SELECT，禁止拼接用户输入。
 *   - 没配火山方舟 Key 时自动降级为「本地规则问答」，功能不中断。
 *
 * 启动：node server.js   端口默认 9997（由 Caddy 的 /ai/* 转发进来）
 */
'use strict'

const http = require('http')
const fs = require('fs')
const path = require('path')
const mysql = require('mysql2/promise')

// ---------------- 配置 ----------------
const CFG_FILE = path.join(__dirname, 'config.json')
let cfg = {
  port: 9997,
  ark: {
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    apiKey: '',
    chatModel: '',
    visionModel: ''
  },
  db: {
    host: '127.0.0.1',
    port: 3307,
    user: 'root',
    password: '123456',
    database: 'jsh_erp',
    tenantId: 63
  },
  company: '石门思雨食品有限公司'
}
try {
  if (fs.existsSync(CFG_FILE)) {
    const raw = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'))
    cfg = { ...cfg, ...raw, ark: { ...cfg.ark, ...(raw.ark || {}) }, db: { ...cfg.db, ...(raw.db || {}) } }
  }
} catch (e) {
  console.error('[ai] config.json 解析失败，使用默认配置:', e.message)
}
if (process.env.AI_PORT) cfg.port = Number(process.env.AI_PORT)
if (process.env.ARK_API_KEY) cfg.ark.apiKey = process.env.ARK_API_KEY
if (process.env.ARK_CHAT_MODEL) cfg.ark.chatModel = process.env.ARK_CHAT_MODEL
if (process.env.ARK_VISION_MODEL) cfg.ark.visionModel = process.env.ARK_VISION_MODEL

const AI_READY = !!(cfg.ark.apiKey && cfg.ark.chatModel)

// ---------------- 数据库 ----------------
let pool = null
function getPool () {
  if (!pool) {
    pool = mysql.createPool({
      host: cfg.db.host,
      port: cfg.db.port,
      user: cfg.db.user,
      password: cfg.db.password,
      database: cfg.db.database,
      waitForConnections: true,
      connectionLimit: 4,
      charset: 'utf8mb4',
      dateStrings: true
    })
  }
  return pool
}

async function q (sql, params = []) {
  const [rows] = await getPool().query(sql, params)
  return rows
}

const TENANT = () => cfg.db.tenantId
const num = v => (v === null || v === undefined ? 0 : Number(v))

// ---------------- 只读查询能力（给 LLM 当工具用，也供规则引擎直接调） ----------------
const TOOLS = {
  /** 查商品库存 */
  stock: async ({ keyword }) => {
    const kw = `%${String(keyword || '').trim()}%`
    const rows = await q(
      `SELECT m.name, m.standard, m.unit,
              IFNULL(SUM(s.current_number),0) AS qty,
              IFNULL(AVG(s.current_unit_price),0) AS price
         FROM jsh_material m
         LEFT JOIN jsh_material_current_stock s ON s.material_id = m.id AND s.delete_flag = '0'
        WHERE m.delete_flag = '0' AND m.tenant_id = ?
          AND (m.name LIKE ? OR m.mnemonic LIKE ? OR m.model LIKE ?)
        GROUP BY m.id
        ORDER BY qty DESC
        LIMIT 20`,
      [TENANT(), kw, kw, kw]
    )
    return rows.map(r => ({ 商品: r.name, 规格: r.standard || '', 单位: r.unit || '', 库存: num(r.qty), 参考价: num(r.price) }))
  },

  /** 某时间段销售汇总 */
  sales: async ({ from, to }) => {
    const rows = await q(
      `SELECT COUNT(DISTINCT h.id) AS orders,
              IFNULL(SUM(i.all_price),0) AS amount,
              IFNULL(SUM(i.oper_number),0) AS qty
         FROM jsh_depot_head h
         JOIN jsh_depot_item i ON i.header_id = h.id
        WHERE h.type = '出库' AND h.sub_type = '销售' AND h.delete_flag = '0' AND h.tenant_id = ?
          AND h.oper_time >= ? AND h.oper_time < ?`,
      [TENANT(), from, to]
    )
    const r = rows[0] || {}
    return [{ 单据数: num(r.orders), 销售额: num(r.amount).toFixed(2), 销量: num(r.qty) }]
  },

  /** 销量排行 */
  topProducts: async ({ from, to, limit }) => {
    const rows = await q(
      `SELECT m.name, IFNULL(SUM(i.oper_number),0) AS qty, IFNULL(SUM(i.all_price),0) AS amount
         FROM jsh_depot_head h
         JOIN jsh_depot_item i ON i.header_id = h.id
         JOIN jsh_material m ON m.id = i.material_id
        WHERE h.type = '出库' AND h.sub_type = '销售' AND h.delete_flag = '0' AND h.tenant_id = ?
          AND h.oper_time >= ? AND h.oper_time < ?
        GROUP BY m.id ORDER BY amount DESC LIMIT ?`,
      [TENANT(), from, to, Math.min(Number(limit) || 10, 50)]
    )
    return rows.map(r => ({ 商品: r.name, 销量: num(r.qty), 销售额: num(r.amount).toFixed(2) }))
  },

  /** 客户应收排行 */
  receivables: async ({ limit }) => {
    const rows = await q(
      `SELECT supplier AS 客户, IFNULL(all_need_get,0) AS 应收, IFNULL(all_need_pay,0) AS 应付
         FROM jsh_supplier
        WHERE delete_flag = '0' AND tenant_id = ? AND type = '客户'
        ORDER BY all_need_get DESC LIMIT ?`,
      [TENANT(), Math.min(Number(limit) || 10, 50)]
    )
    return rows.map(r => ({ 客户: r.客户, 应收: num(r.应收).toFixed(2), 应付: num(r.应付).toFixed(2) }))
  },

  /** 库存预警 */
  lowStock: async ({ threshold }) => {
    const th = Number(threshold) || 10
    const rows = await q(
      `SELECT m.name, m.unit, IFNULL(SUM(s.current_number),0) AS qty
         FROM jsh_material m
         JOIN jsh_material_current_stock s ON s.material_id = m.id AND s.delete_flag = '0'
        WHERE m.delete_flag = '0' AND m.tenant_id = ?
        GROUP BY m.id HAVING qty <= ?
        ORDER BY qty ASC LIMIT 30`,
      [TENANT(), th]
    )
    return rows.map(r => ({ 商品: r.name, 单位: r.unit || '', 库存: num(r.qty) }))
  }
}

// 工具描述（给大模型挑）
const TOOL_SPEC = [
  {
    type: 'function',
    function: {
      name: 'stock',
      description: '查询商品当前库存数量与参考价，keyword 传商品名关键字',
      parameters: { type: 'object', properties: { keyword: { type: 'string' } }, required: ['keyword'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'sales',
      description: '查询某时间段的销售单数、销售额、销量。from/to 为 YYYY-MM-DD 格式，左闭右开',
      parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'topProducts',
      description: '查询某时间段销售额最高的商品排行',
      parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'number' } }, required: ['from', 'to'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'receivables',
      description: '查询客户应收/应付金额排行，用于回答谁欠款最多',
      parameters: { type: 'object', properties: { limit: { type: 'number' } } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'lowStock',
      description: '查询库存低于阈值的商品，用于库存预警',
      parameters: { type: 'object', properties: { threshold: { type: 'number' } } }
    }
  }
]

// ---------------- 日期工具 ----------------
function ymd (d) {
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
function todayRange () {
  const now = new Date()
  const t = ymd(now)
  const tom = new Date(now.getTime() + 86400000)
  return [t, ymd(tom)]
}
function monthRange () {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth(), 1)
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  return [ymd(first), ymd(next)]
}

// ---------------- 火山方舟调用 ----------------
async function arkChat (messages, tools) {
  const body = { model: cfg.ark.chatModel, messages, temperature: 0.3 }
  if (tools && tools.length) body.tools = tools
  const res = await fetch(`${cfg.ark.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.ark.apiKey}` },
    body: JSON.stringify(body)
  })
  const txt = await res.text()
  if (!res.ok) throw new Error(`方舟返回 ${res.status}: ${txt.slice(0, 300)}`)
  return JSON.parse(txt)
}

async function arkVision (prompt, imageBase64) {
  if (!cfg.ark.visionModel) throw new Error('未配置视觉模型（ark.visionModel）')
  const res = await fetch(`${cfg.ark.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.ark.apiKey}` },
    body: JSON.stringify({
      model: cfg.ark.visionModel,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } }
        ]
      }],
      temperature: 0
    })
  })
  const txt = await res.text()
  if (!res.ok) throw new Error(`方舟视觉返回 ${res.status}: ${txt.slice(0, 300)}`)
  return JSON.parse(txt)
}

// ---------------- 规则引擎（无 Key 兜底） ----------------
function rowsToText (rows, title) {
  if (!rows || !rows.length) return `${title}：暂无数据。`
  const keys = Object.keys(rows[0])
  const head = `| ${keys.join(' | ')} |`
  const sep = `| ${keys.map(() => '---').join(' | ')} |`
  const body = rows.slice(0, 20).map(r => `| ${keys.map(k => r[k]).join(' | ')} |`).join('\n')
  return `${title}（${rows.length} 条）：\n\n${head}\n${sep}\n${body}`
}

async function ruleAnswer (text) {
  const t = String(text || '')
  const has = (...ws) => ws.some(w => t.includes(w))

  // 库存预警
  if (has('预警', '低于', '快没', '不足', '补货')) {
    const rows = await TOOLS.lowStock({ threshold: 10 })
    return { reply: rowsToText(rows, '库存预警（≤10）'), rows }
  }
  // 欠款 / 应收
  if (has('欠款', '应收', '谁欠', '应付', '账款')) {
    const rows = await TOOLS.receivables({ limit: 10 })
    return { reply: rowsToText(rows, '客户应收应付排行'), rows }
  }
  // 销量排行
  if (has('排行', '卖得最好', '畅销', '销量榜', '卖最多')) {
    const [f, to] = monthRange()
    const rows = await TOOLS.topProducts({ from: f, to, limit: 10 })
    return { reply: rowsToText(rows, `本月（${f} 起）商品销售排行`), rows }
  }
  // 销售 / 营业额
  if (has('销售', '营业额', '卖了多少', '营收', '业绩', '做了多少')) {
    const [f, to] = has('月') ? monthRange() : todayRange()
    const rows = await TOOLS.sales({ from: f, to })
    const label = has('月') ? '本月' : '今日'
    const r = rows[0] || {}
    return { reply: `${label}销售：${r.销售额 || '0.00'} 元，共 ${r.单据数 || 0} 单，销量 ${r.销量 || 0}。`, rows }
  }
  // 库存（默认兜底：把整句当商品名）
  if (has('库存', '还有多少', '剩多少', '有多少', '查一下')) {
    let kw = t.replace(/库存|还有多少|剩多少|有多少|查一下|查询|帮我|请问|吗|？|\?|个|箱|件/g, '').trim()
    if (!kw) {
      const rows = await TOOLS.lowStock({ threshold: 10 })
      return { reply: rowsToText(rows, '库存（按数量升序前 30）'), rows }
    }
    const rows = await TOOLS.stock({ keyword: kw })
    return { reply: rowsToText(rows, `「${kw}」库存`), rows }
  }
  // 系统怎么用
  if (has('怎么', '如何', '在哪', '入口', '开单', '报损', '请购')) {
    return {
      reply: [
        '常用入口：',
        '- 采购：采购管理 → 请购单 / 采购订单 / 采购入库',
        '- 销售：销售管理 → 销售订单 / 销售出库 / 销售退货',
        '- 库存：仓库管理 → 其他出入库 / 调拨 / 盘点',
        '- 财务：财务管理 → 收付款单 / 其他收入支出',
        '- 插件：插件中心 → 生产管理 / 总账 / 发票 / 三联打印',
        '',
        '配好火山方舟 Key 后，我可以直接帮你查数、生成单据草稿。'
      ].join('\n')
    }
  }
  return {
    reply: '我还答不上这个问题。可以问我：某商品还有多少库存、今天/本月卖了多少、谁欠款最多、哪些货快没了。\n\n（配置火山方舟 API Key 后可支持任意问法。）'
  }
}

// ---------------- 业务接口 ----------------
async function doChat ({ messages, text }) {
  const userText = text || (messages && messages.length ? messages[messages.length - 1].content : '')
  if (!AI_READY) {
    const r = await ruleAnswer(userText)
    return { reply: r.reply, rows: r.rows || null, engine: 'rule' }
  }
  const sys = `你是「${cfg.company}」ERP 系统的智能助手。回答要短、准、中文，金额带「元」。
能用工具查数据就一定查，不要编造数字。查不到就说没有该数据。
当前时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。`
  const msgs = [{ role: 'system', content: sys }]
  if (Array.isArray(messages)) msgs.push(...messages.slice(-8))
  else msgs.push({ role: 'user', content: userText })

  let resp = await arkChat(msgs, TOOL_SPEC)
  let msg = resp.choices[0].message
  let rows = null

  // 最多两轮工具调用
  for (let i = 0; i < 2 && msg.tool_calls && msg.tool_calls.length; i++) {
    msgs.push(msg)
    for (const call of msg.tool_calls) {
      let out
      try {
        const fn = TOOLS[call.function.name]
        const args = JSON.parse(call.function.arguments || '{}')
        out = fn ? await fn(args) : { error: '未知工具' }
        if (Array.isArray(out)) rows = out
      } catch (e) {
        out = { error: e.message }
      }
      msgs.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(out).slice(0, 6000) })
    }
    resp = await arkChat(msgs, TOOL_SPEC)
    msg = resp.choices[0].message
  }
  return { reply: msg.content || '（无内容）', rows, engine: 'ark' }
}

async function doOrderParse (text) {
  const fallback = () => {
    // 极简兜底：抓「数量+单位」「单价」「客户」
    const items = []
    const re = /([^\s，,。；;]{1,20}?)\s*(\d+(?:\.\d+)?)\s*(箱|件|包|袋|瓶|斤|kg|公斤|盒|个)/g
    let m
    while ((m = re.exec(text))) items.push({ name: m[1], qty: Number(m[2]), unit: m[3] })
    const price = /(\d+(?:\.\d+)?)\s*元/.exec(text)
    return {
      customer: '',
      items: items.map(i => ({ ...i, price: price ? Number(price[1]) : null })),
      remark: text
    }
  }
  let draft = fallback()
  if (AI_READY) {
    try {
      const resp = await arkChat([
        { role: 'system', content: '你是 ERP 开单解析器。只输出 JSON，不要解释。字段：customer(客户名,可为空)、items(数组,name 商品名、qty 数量、unit 单位、price 单价可为 null)、remark。' },
        { role: 'user', content: text }
      ])
      const c = resp.choices[0].message.content || ''
      const json = JSON.parse(c.slice(c.indexOf('{'), c.lastIndexOf('}') + 1))
      if (json && Array.isArray(json.items)) draft = json
    } catch (e) {
      // 用兜底结果
    }
  }
  // 补全商品匹配与库存
  const matched = []
  for (const it of draft.items || []) {
    try {
      const rows = await TOOLS.stock({ keyword: it.name })
      matched.push({ ...it, candidates: rows.slice(0, 5) })
    } catch (e) {
      matched.push({ ...it, candidates: [] })
    }
  }
  return { draft, matched }
}

async function doDailyReport (dateStr) {
  const day = dateStr || ymd(new Date())
  const next = ymd(new Date(new Date(day).getTime() + 86400000))
  const [sales] = await TOOLS.sales({ from: day, to: next })
  const top = await TOOLS.topProducts({ from: day, to: next, limit: 5 })
  const warn = await TOOLS.lowStock({ threshold: 10 })
  const recv = await TOOLS.receivables({ limit: 5 })

  let text = [
    `【${cfg.company}】${day} 经营简报`,
    `销售：${sales.销售额} 元 / ${sales.单据数} 单 / 销量 ${sales.销量}`,
    top.length ? `热销：${top.slice(0, 3).map(t => `${t.商品}（${t.销售额}元）`).join('、')}` : '热销：今日暂无销售',
    warn.length ? `库存预警：${warn.slice(0, 5).map(w => `${w.商品}(${w.库存})`).join('、')}${warn.length > 5 ? ` 等 ${warn.length} 项` : ''}` : '库存预警：无',
    recv.length ? `应收 TOP：${recv.slice(0, 3).map(r => `${r.客户} ${r.应收}元`).join('、')}` : '应收：暂无客户'
  ].join('\n')

  if (AI_READY) {
    try {
      const resp = await arkChat([
        { role: 'system', content: '你是食品公司经营分析助理。基于给定数据写 120 字以内的中文经营简报，先讲结果再讲建议，不要说空话，不要编造数据。' },
        { role: 'user', content: JSON.stringify({ date: day, sales, top, warn, recv }) }
      ])
      const c = resp.choices[0].message.content
      if (c) text = c.trim()
    } catch (e) { /* 保留模板文本 */ }
  }
  return { date: day, text, data: { sales, top, warn, recv } }
}

const OCR_PROMPT = `你是发票识别器。请识别图片中的发票或送货单，只输出 JSON：
{"invoiceNo":"发票号码","title":"购买方名称","date":"YYYY-MM-DD","amount":价税合计数字,"tax":税额数字,"seller":"销售方","items":[{"name":"货物名称","qty":数量,"amount":金额}]}
识别不到的字段用空字符串或 0。不要输出任何解释文字。`

async function doOcr (imageBase64) {
  if (!AI_READY) throw new Error('未配置火山方舟 Key 与视觉模型，OCR 暂不可用')
  const resp = await arkVision(OCR_PROMPT, imageBase64)
  const c = resp.choices[0].message.content || ''
  const s = c.indexOf('{')
  const e = c.lastIndexOf('}')
  if (s < 0 || e < 0) throw new Error('模型未返回有效 JSON')
  return JSON.parse(c.slice(s, e + 1))
}

// ---------------- HTTP ----------------
function json (res, code, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Access-Token',
    'Cache-Control': 'no-store'
  })
  res.end(body)
}

function readBody (req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', c => {
      size += c.length
      if (size > limit) { reject(new Error('请求体过大')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => {
      const s = Buffer.concat(chunks).toString('utf8')
      if (!s) return resolve({})
      try { resolve(JSON.parse(s)) } catch (e) { reject(new Error('JSON 解析失败')) }
    })
    req.on('error', reject)
  })
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const p = url.pathname.replace(/^\/ai/, '') || '/'
  if (req.method === 'OPTIONS') return json(res, 204, {})

  try {
    if (p === '/health') {
      let db = false
      try { await q('SELECT 1'); db = true } catch (e) { db = false }
      return json(res, 200, { ok: true, ai: AI_READY, db, company: cfg.company, time: new Date().toISOString() })
    }
    if (p === '/api/chat' && req.method === 'POST') {
      const b = await readBody(req)
      return json(res, 200, await doChat(b))
    }
    if (p === '/api/order/parse' && req.method === 'POST') {
      const b = await readBody(req)
      if (!b.text) return json(res, 400, { error: '缺少 text' })
      return json(res, 200, await doOrderParse(b.text))
    }
    if (p === '/api/report/daily' && req.method === 'GET') {
      return json(res, 200, await doDailyReport(url.searchParams.get('date')))
    }
    if (p === '/api/ocr/invoice' && req.method === 'POST') {
      const b = await readBody(req)
      if (!b.imageBase64) return json(res, 400, { error: '缺少 imageBase64' })
      return json(res, 200, await doOcr(String(b.imageBase64).replace(/^data:image\/\w+;base64,/, '')))
    }
    return json(res, 404, { error: 'not found', path: p })
  } catch (e) {
    return json(res, 500, { error: e.message })
  }
})

server.listen(cfg.port, '127.0.0.1', () => {
  console.log(`[ai] 思雨 AI 网关已启动 http://127.0.0.1:${cfg.port}  engine=${AI_READY ? 'ark' : 'rule(未配置Key)'}`)
})
