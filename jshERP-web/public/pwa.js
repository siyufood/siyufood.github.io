/*
 * 思雨食品 ERP — PWA 安装引导
 * 1) 注册 Service Worker（离线可用、可安装）
 * 2) 安卓 Chrome / Edge 走系统安装弹窗
 * 3) iPhone / iPad 给出「分享 → 添加到主屏幕」指引
 * 4) 新版本就绪时提示刷新
 * 该脚本不依赖 Vue，任何页面都可以引入；对外暴露 window.SiyuApp.install()。
 */
(function () {
  'use strict';

  var INSTALL_KEY = 'siyu-erp-install-dismissed-at';
  var COOLDOWN = 7 * 24 * 60 * 60 * 1000; // 关闭后 7 天内不再弹
  var deferredPrompt = null;
  var bannerEl = null;

  var ua = navigator.userAgent || '';
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/.test(ua);
  var isWeChat = /MicroMessenger|Weixin/.test(ua);
  var hasTouch = navigator.maxTouchPoints > 0;
  var isMobile = isIOS || isAndroid || (hasTouch && Math.min(screen.width, screen.height) < 820);
  var isStandalone =
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    navigator.standalone === true;

  function dismissedRecently() {
    try {
      var t = parseInt(localStorage.getItem(INSTALL_KEY) || '0', 10);
      return t && Date.now() - t < COOLDOWN;
    } catch (e) {
      return false;
    }
  }

  function dismiss() {
    try {
      localStorage.setItem(INSTALL_KEY, String(Date.now()));
    } catch (e) {}
    if (bannerEl && bannerEl.parentNode) bannerEl.parentNode.removeChild(bannerEl);
    bannerEl = null;
  }

  var SHOWN_KEY = 'siyu-erp-install-shown-at';
  var SHOWN_COOLDOWN = 24 * 60 * 60 * 1000; // 未关闭时，一天最多提示一次

  function shownRecently() {
    try {
      var t = parseInt(localStorage.getItem(SHOWN_KEY) || '0', 10);
      return t && Date.now() - t < SHOWN_COOLDOWN;
    } catch (e) {
      return false;
    }
  }

  function markShown() {
    try { localStorage.setItem(SHOWN_KEY, String(Date.now())); } catch (e) {}
  }

  function showBanner(opts) {
    if (!isMobile || isStandalone || dismissedRecently() || shownRecently() || bannerEl) return;
    markShown();
    bannerEl = document.createElement('div');
    bannerEl.setAttribute('role', 'dialog');
    bannerEl.setAttribute('aria-label', '安装思雨 ERP 到手机桌面');
    bannerEl.style.cssText = [
      'position:fixed', 'left:50%', 'transform:translateX(-50%)',
      'bottom:calc(12px + env(safe-area-inset-bottom))',
      'width:calc(100% - 24px)', 'max-width:430px', 'box-sizing:border-box',
      'background:#ffffff', 'border:1px solid #e5e7eb', 'border-radius:14px',
      'box-shadow:0 8px 28px rgba(0,0,0,.18)', 'padding:12px 14px',
      'z-index:2147483000', 'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
      'display:flex', 'align-items:center', 'gap:12px'
    ].join(';');

    var icon = document.createElement('img');
    icon.src = (window.SIYU_BASE || './') + 'static/icons/icon-192.png';
    icon.alt = '';
    icon.style.cssText = 'width:44px;height:44px;border-radius:10px;flex:0 0 auto;background:#fff';

    var text = document.createElement('div');
    text.style.cssText = 'flex:1 1 auto;min-width:0;line-height:1.4';
    var title = document.createElement('div');
    title.textContent = '安装「思雨食品ERP」到桌面';
    title.style.cssText = 'font-size:15px;font-weight:600;color:#111827';
    var desc = document.createElement('div');
    desc.textContent = opts.desc;
    desc.style.cssText = 'font-size:12px;color:#6b7280;margin-top:2px';
    text.appendChild(title);
    text.appendChild(desc);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;flex-direction:column;gap:6px;flex:0 0 auto';

    var primary = document.createElement('button');
    primary.textContent = opts.primaryText;
    primary.style.cssText = 'border:0;background:#0b4920;color:#fff;font-size:13px;font-weight:600;padding:8px 14px;border-radius:9px;cursor:pointer;white-space:nowrap';
    primary.onclick = opts.onPrimary;

    var close = document.createElement('button');
    close.textContent = '以后再说';
    close.style.cssText = 'border:0;background:transparent;color:#9ca3af;font-size:12px;cursor:pointer;padding:2px 6px';
    close.onclick = dismiss;

    actions.appendChild(primary);
    actions.appendChild(close);

    bannerEl.appendChild(icon);
    bannerEl.appendChild(text);
    bannerEl.appendChild(actions);
    document.body.appendChild(bannerEl);
  }

  function promptInstall() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      return deferredPrompt.userChoice.then(function (choice) {
        if (choice && choice.outcome === 'accepted') dismiss();
        deferredPrompt = null;
      });
    }
    goGuide();
    return Promise.resolve();
  }

  function goGuide() {
    var base = window.SIYU_BASE || './';
    window.location.href = base + 'install.html';
  }

  // ---------- Service Worker ----------
  var swReg = null;
  function registerSW() {
    if (!('serviceWorker' in navigator) || !/^https?:/.test(location.protocol)) return;
    var base = document.baseURI || location.href;
    var url = new URL('sw.js', base).href;
    navigator.serviceWorker.register(url, { scope: new URL('./', base).pathname }).then(function (reg) {
      swReg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) notifyUpdate(reg);
      reg.addEventListener('updatefound', function () {
        var sw = reg.installing;
        if (!sw) return;
        sw.addEventListener('statechange', function () {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) notifyUpdate(reg);
        });
      });
    }).catch(function () {});
  }

  function notifyUpdate(reg) {
    if (!isMobile || dismissedRecently()) return;
    if (document.getElementById('siyu-update-tip')) return;
    var tip = document.createElement('div');
    tip.id = 'siyu-update-tip';
    tip.style.cssText = [
      'position:fixed', 'left:50%', 'transform:translateX(-50%)',
      'top:calc(10px + env(safe-area-inset-top))', 'z-index:2147483000',
      'background:#111827', 'color:#fff', 'font-size:13px', 'padding:9px 14px',
      'border-radius:10px', 'box-shadow:0 6px 20px rgba(0,0,0,.25)', 'cursor:pointer'
    ].join(';');
    tip.textContent = '发现新版本，点此更新';
    tip.onclick = function () {
      var waiting = reg.waiting;
      if (waiting) {
        waiting.postMessage('SKIP_WAITING');
        setTimeout(function () { location.reload(); }, 600);
      } else {
        location.reload();
      }
    };
    document.body.appendChild(tip);
    setTimeout(function () { if (tip.parentNode) tip.parentNode.removeChild(tip); }, 15000);
  }

  // ---------- 安装事件 ----------
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    showBanner({
      desc: '像 App 一样全屏使用，支持离线打开',
      primaryText: '立即安装',
      onPrimary: promptInstall
    });
  });

  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    dismiss();
  });

  // ---------- 启动 ----------
  function boot() {
    try {
      var m = document.querySelector('meta[name="theme-color"]');
      if (!m) {
        m = document.createElement('meta');
        m.name = 'theme-color';
        m.content = '#ffffff';
        document.head.appendChild(m);
      }
    } catch (e) {}

    registerSW();

    if (!isMobile || isStandalone) return;

    if (isWeChat) {
      setTimeout(function () {
        showBanner({
          desc: '微信内无法安装，请点右上角「…」选择“在浏览器打开”',
          primaryText: '我知道了',
          onPrimary: dismiss
        });
      }, 2500);
      return;
    }

    if (isIOS) {
      setTimeout(function () {
        showBanner({
          desc: 'Safari 底部点「分享」→「添加到主屏幕」',
          primaryText: '查看步骤',
          onPrimary: goGuide
        });
      }, 2500);
    }
  }

  window.SiyuApp = {
    install: promptInstall,
    guide: goGuide,
    isStandalone: function () { return isStandalone; },
    isIOS: isIOS,
    isAndroid: isAndroid
  };

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(boot, 0);
  } else {
    document.addEventListener('DOMContentLoaded', boot);
  }
})();
