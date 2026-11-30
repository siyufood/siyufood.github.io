/*!
 * 思雨食品 ERP · AI 助手浮窗
 * 纯原生 JS，不依赖 Vue，构建/不构建都能用。
 * 后端：同源 /ai/*（Caddy 转发到 127.0.0.1:9997 的 ai-gateway）
 */
(function () {
  'use strict'
  if (window.__SY_AI_LOADED__) return
  window.__SY_AI_LOADED__ = true
  // 登录页不显示
  var path = location.pathname || ''
  if (/\/user\/login|\/user\/register|\/404/.test(path)) return

  // 接口地址：优先跟随 config.js 的 apiBase（Pages/隧道场景），否则走同源 /ai
  var API_BASE = (window.ERP_CONFIG && window.ERP_CONFIG.apiBase) || ''
  var BASE = window.SY_AI_BASE || (
    API_BASE
      ? API_BASE.replace(/\/jshERP-boot\/?$/, '') + '/ai'
      : location.origin + '/ai'
  )
  var state = {
    open: false,
    busy: false,
    messages: [],
    mode: 'chat'
  }

  var css = ''
    + '.syai-btn{position:fixed;right:22px;bottom:84px;width:52px;height:52px;border-radius:50%;'
    + 'background:linear-gradient(135deg,#2f7df6,#5aa9ff);color:#fff;font-size:15px;font-weight:700;'
    + 'display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:9998;'
    + 'box-shadow:0 6px 20px rgba(47,125,246,.38);user-select:none;letter-spacing:1px}'
    + '.syai-btn:hover{transform:scale(1.06)}'
    + '.syai-panel{position:fixed;right:22px;bottom:146px;width:380px;height:560px;background:#fff;'
    + 'border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.18);z-index:9999;display:none;'
    + 'flex-direction:column;overflow:hidden;font-size:13px}'
    + '.syai-panel.open{display:flex}'
    + '.syai-hd{height:46px;background:linear-gradient(135deg,#2f7df6,#5aa9ff);color:#fff;'
    + 'display:flex;align-items:center;padding:0 14px;font-weight:600;flex:0 0 auto}'
    + '.syai-hd .syai-dot{width:7px;height:7px;border-radius:50%;background:#7dffb0;margin-left:8px}'
    + '.syai-hd .syai-x{margin-left:auto;cursor:pointer;font-size:18px;line-height:1;opacity:.9}'
    + '.syai-body{flex:1 1 auto;overflow-y:auto;padding:12px;background:#f6f8fb}'
    + '.syai-msg{margin-bottom:10px;display:flex}'
    + '.syai-msg.me{justify-content:flex-end}'
    + '.syai-bub{max-width:86%;padding:9px 12px;border-radius:10px;background:#fff;'
    + 'white-space:pre-wrap;word-break:break-word;line-height:1.6;box-shadow:0 1px 3px rgba(0,0,0,.06)}'
    + '.syai-msg.me .syai-bub{background:#2f7df6;color:#fff}'
    + '.syai-bub table{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}'
    + '.syai-bub th,.syai-bub td{border:1px solid #e6ebf2;padding:3px 5px;text-align:left}'
    + '.syai-bub th{background:#f2f6fc}'
    + '.syai-chips{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;background:#fff;'
    + 'border-top:1px solid #eef1f6;flex:0 0 auto}'
    + '.syai-chip{font-size:12px;padding:4px 9px;border:1px solid #d7e2f3;border-radius:12px;'
    + 'color:#2f7df6;cursor:pointer;background:#fff}'
    + '.syai-chip:hover{background:#eef5ff}'
    + '.syai-ft{display:flex;padding:8px;border-top:1px solid #eef1f6;background:#fff;flex:0 0 auto;gap:6px}'
    + '.syai-inp{flex:1;border:1px solid #dde5f0;border-radius:8px;padding:8px 10px;outline:none;font-size:13px}'
    + '.syai-send{width:60px;border:none;border-radius:8px;background:#2f7df6;color:#fff;cursor:pointer;font-size:13px}'
    + '.syai-send:disabled{opacity:.5;cursor:default}'
    + '@media (max-width:640px){.syai-panel{right:0;bottom:0;width:100%;height:82%;border-radius:14px 14px 0 0}'
    + '.syai-btn{right:14px;bottom:74px;width:48px;height:48px}}'

  function el (tag, cls, html) {
    var d = document.createElement(tag)
    if (cls) d.className = cls
    if (html !== undefined) d.innerHTML = html
    return d
  }

  function esc (s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
    })
  }

  // 把接口返回的 rows 渲染成小表格
  function rowsTable (rows) {
    if (!rows || !rows.length) return ''
    var keys = Object.keys(rows[0])
    var h = '<table><thead><tr>' + keys.map(function (k) { return '<th>' + esc(k) + '</th>' }).join('') + '</tr></thead><tbody>'
    rows.slice(0, 12).forEach(function (r) {
      h += '<tr>' + keys.map(function (k) { return '<td>' + esc(r[k]) + '</td>' }).join('') + '</tr>'
    })
    return h + '</tbody></table>'
  }

  function push (who, html) {
    state.messages.push({ who: who, html: html })
    var body = document.getElementById('syai-body')
    if (!body) return
    var wrap = el('div', 'syai-msg' + (who === 'me' ? ' me' : ''))
    wrap.appendChild(el('div', 'syai-bub', html))
    body.appendChild(wrap)
    body.scrollTop = body.scrollHeight
  }

  function api (p, opt) {
    opt = opt || {}
    var h = opt.headers || {}
    // 免费 ngrok 隧道会拦截浏览器请求弹出警告页（ERR_NGROK_6024），带此头可跳过
    h['ngrok-skip-browser-warning'] = '1'
    opt.headers = h
    if (p.indexOf('?') < 0) p += (p.indexOf('?') < 0 ? '?_t=' : '') + Date.now()
    else p += '&_t=' + Date.now()
    return fetch(BASE + p, opt).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return r.json()
    })
  }

  function ask (text) {
    if (!text || state.busy) return
    push('me', esc(text))
    state.busy = true
    var btn = document.getElementById('syai-send')
    if (btn) btn.disabled = true
    api('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text })
    }).then(function (d) {
      push('ai', esc(d.reply || '（无内容）') + rowsTable(d.rows))
    }).catch(function (e) {
      push('ai', '出错了：' + esc(e.message) + '<br>请检查 AI 网关（9997）是否在运行。')
    }).then(function () {
      state.busy = false
      if (btn) btn.disabled = false
    })
  }

  function dailyReport () {
    if (state.busy) return
    state.busy = true
    api('/api/report/daily').then(function (d) {
      push('ai', esc(d.text))
    }).catch(function (e) {
      push('ai', '日报生成失败：' + esc(e.message))
    }).then(function () { state.busy = false })
  }

  function orderParse (text) {
    if (!text || state.busy) return
    push('me', esc(text))
    state.busy = true
    api('/api/order/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text })
    }).then(function (d) {
      var it = (d.matched || []).map(function (m) {
        var c = (m.candidates && m.candidates[0]) || null
        return '- ' + esc(m.name) + ' × ' + esc(m.qty) + (m.unit || '') +
          (m.price ? ' @ ' + m.price + '元' : '') +
          (c ? '（系统匹配：' + esc(c.商品) + '，库存 ' + c.库存 + '）' : '（系统里没匹配到商品）')
      }).join('<br>')
      var total = (d.matched || []).reduce(function (s, m) { return s + (Number(m.qty) || 0) * (Number(m.price) || 0) }, 0)
      push('ai', '<b>单据草稿</b>' + (d.draft && d.draft.customer ? '（客户：' + esc(d.draft.customer) + '）' : '') +
        '<br>' + (it || '没解析出明细') +
        '<br><br>预计金额：<b>' + total.toFixed(2) + ' 元</b>' +
        '<br><span style="color:#999">确认无误后到「销售管理 → 销售订单」提交，草稿不会自动入库。</span>')
    }).catch(function (e) {
      push('ai', '解析失败：' + esc(e.message))
    }).then(function () { state.busy = false })
  }

  function ocrInvoice (file) {
    var reader = new FileReader()
    reader.onload = function () {
      push('me', '【发票图片】' + esc(file.name))
      state.busy = true
      api('/api/ocr/invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: String(reader.result).split(',')[1] })
      }).then(function (d) {
        var lines = [
          '发票号：' + esc(d.invoiceNo || '未识别'),
          '抬头：' + esc(d.title || '未识别'),
          '日期：' + esc(d.date || '未识别'),
          '价税合计：<b>' + esc(d.amount || 0) + ' 元</b>',
          '税额：' + esc(d.tax || 0) + ' 元'
        ]
        if (d.items && d.items.length) {
          lines.push('明细：' + d.items.map(function (i) { return esc(i.name) + '×' + esc(i.qty) }).join('、'))
        }
        push('ai', lines.join('<br>'))
      }).catch(function (e) {
        push('ai', '识别失败：' + esc(e.message))
      }).then(function () { state.busy = false })
    }
    reader.readAsDataURL(file)
  }

  function build () {
    var style = el('style')
    style.textContent = css
    document.head.appendChild(style)

    var btn = el('div', 'syai-btn', 'AI')
    btn.title = '思雨 AI 助手'
    btn.onclick = function () {
      state.open = !state.open
      document.getElementById('syai-panel').classList.toggle('open', state.open)
    }

    var panel = el('div', 'syai-panel')
    panel.id = 'syai-panel'
    panel.innerHTML = ''
      + '<div class="syai-hd">思雨 AI 助手<span class="syai-dot"></span><span class="syai-x">×</span></div>'
      + '<div class="syai-body" id="syai-body"></div>'
      + '<div class="syai-chips">'
      + '<span class="syai-chip" data-q="今天卖了多少">今日销售</span>'
      + '<span class="syai-chip" data-q="哪些货快没库存了">库存预警</span>'
      + '<span class="syai-chip" data-q="谁欠款最多">欠款排行</span>'
      + '<span class="syai-chip" data-q="本月销量排行">销量排行</span>'
      + '<span class="syai-chip" data-act="report">经营日报</span>'
      + '<span class="syai-chip" data-act="order">智能开单</span>'
      + '<span class="syai-chip" data-act="ocr">识别发票</span>'
      + '</div>'
      + '<div class="syai-ft">'
      + '<input class="syai-inp" id="syai-inp" placeholder="问库存、销量、欠款，或说“给张三开20箱豆干35元”"/>'
      + '<button class="syai-send" id="syai-send">发送</button>'
      + '</div>'
      + '<input type="file" id="syai-file" accept="image/*" style="display:none"/>'

    document.body.appendChild(btn)
    document.body.appendChild(panel)

    panel.querySelector('.syai-x').onclick = function () {
      state.open = false
      panel.classList.remove('open')
    }

    panel.querySelectorAll('.syai-chip').forEach(function (c) {
      c.onclick = function () {
        var q = c.getAttribute('data-q')
        var act = c.getAttribute('data-act')
        if (q) return ask(q)
        if (act === 'report') return dailyReport()
        if (act === 'ocr') return document.getElementById('syai-file').click()
        if (act === 'order') {
          state.mode = 'order'
          var inp = document.getElementById('syai-inp')
          inp.placeholder = '例如：给张三开20箱豆干，单价35元'
          inp.focus()
          push('ai', '说一句话，我把它拆成销售单草稿。例如：<br>“给张三开20箱豆干，单价35元”<br>“李四五件黄豆、三件豆皮”')
        }
      }
    })

    function submit () {
      var inp = document.getElementById('syai-inp')
      var v = (inp.value || '').trim()
      if (!v) return
      inp.value = ''
      if (state.mode === 'order') orderParse(v)
      else ask(v)
    }
    document.getElementById('syai-send').onclick = submit
    document.getElementById('syai-inp').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submit() }
    })
    document.getElementById('syai-file').onchange = function (e) {
      if (e.target.files && e.target.files[0]) ocrInvoice(e.target.files[0])
      e.target.value = ''
    }

    // 开场白
    api('/health').then(function (h) {
      push('ai', '你好，我是思雨 AI 助手。' + (h.ai ? '大模型已就绪。' : '（当前为本地规则模式，配置火山方舟 Key 后能力更强）') +
        '<br><br>可以问我：<br>· 黄豆还有多少库存<br>· 今天/本月卖了多少<br>· 谁欠款最多<br>· 哪些货快没库存了')
    }).catch(function (e) {
      push('ai', '连不上 AI 网关：<code>' + esc(BASE) + '</code><br>' + esc(e && e.message ? e.message : '') +
        '<br>本机请确认 9997 已启动（ai-gateway 目录 <code>node server.js</code>）；公网请确认隧道在线。')
    })
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build)
  else build()
})()
