import Vue from 'vue'
import Router from 'vue-router'
import { Modal } from 'ant-design-vue'
import { constantRouterMap } from '@/config/router.config'
import { isMobileDevice, isPcOnlyRoute } from '@/utils/pcOnly'

//update-begin-author:taoyan date:20191011 for:TASK #3214 【优化】访问online功能测试 浏览器控制台抛出异常
try {
  const originalPush = Router.prototype.push
  Router.prototype.push = function push (location) {
    return originalPush.call(this, location).catch(err => err)
  }
} catch (e) {
}
//update-end-author:taoyan date:20191011 for:TASK #3214 【优化】访问online功能测试 浏览器控制台抛出异常

Vue.use(Router)

//update-begin for:手机端点 PC 专属插件（请购单/财务单据/报账/打印机/发票/生产/总账）只给提示
let lastPcOnlyPath = null

function showPcOnlyTip (path) {
  if (lastPcOnlyPath === path) return
  lastPcOnlyPath = path
  Modal.info({
    title: '请在电脑端操作',
    okText: '知道了',
    content: h => h('div', null, [
      h('p', { style: 'margin-bottom:8px' }, '该功能暂时只支持电脑端使用，请用电脑登录 ERP 后操作。'),
      h('p', { style: 'color:#999;word-break:break-all;margin-bottom:0' }, '原路径：' + path)
    ])
  })
}

const router = new Router({
  mode: 'hash',
  base: process.env.BASE_URL,
  scrollBehavior: () => ({ y: 0 }),
  routes: constantRouterMap
})

router.beforeEach((to, from, next) => {
  try {
    if (isMobileDevice() && isPcOnlyRoute(to.path)) {
      showPcOnlyTip(to.path)
      next(false)
      return
    }
  } catch (e) {
    // 守卫自身异常时不阻断跳转，避免白屏
  }
  next()
})
//update-end

export default router
