/**
 * PC 端专属功能守卫
 * 手机端（App / 微信 / 手机浏览器）访问这些路由时，只弹「请在电脑端操作（原路径）」提示，
 * 既不会白屏也不会报错。
 *
 * 需要新增/放开时，只改下面这两个常量即可。
 */

// 路径前缀匹配（统一转小写比较）
export const PC_ONLY_PREFIX = [
  '/plugin',                 // 插件中心全部页面：生产管理、总账管理、发票管理、三联打印(打印机)、收支/收付款明细、报账等
  '/bill/purchase_apply',    // 请购单
  '/bill/finance',           // 财务单据
  '/bill/expense'            // 报账
]

// 精确匹配
export const PC_ONLY_EXACT = []

// 是否手机端
export function isMobileDevice () {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : ''
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony|MicroMessenger/i.test(ua)
  const isNarrow = typeof window !== 'undefined' && window.innerWidth > 0 && window.innerWidth < 768
  return isMobileUa || isNarrow
}

// 是否 PC 专属路由
export function isPcOnlyRoute (path) {
  const p = (path || '').split('?')[0].toLowerCase()
  if (!p) return false
  if (PC_ONLY_EXACT.some(x => p === x)) return true
  return PC_ONLY_PREFIX.some(x => p.startsWith(x))
}
