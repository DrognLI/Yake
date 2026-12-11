// 欧冶瑞数 6：最小补环境执行挑战页自带的 VM，输出 *P cookie。
// 输入：本目录下的 challenge.html + auto.js
// 输出：stdout 一行 *P 值（不含 cookie 名）
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const dir = __dirname
const html = fs.readFileSync(path.join(dir, 'challenge.html'), 'utf8')
const metaContent = (html.match(/<meta content="([^"]+)" r="m">/) || [])[1]
const tsScript = (html.match(/<script[^>]*>(\s*\$_ts=window[\s\S]*?)<\/script>/) || [])[1]
const autoScript = fs.readFileSync(path.join(dir, 'auto.js'), 'utf8')
if (!metaContent || !tsScript) {
  console.error('challenge parse failed')
  process.exit(1)
}

global.window = global
global.self = global
global.top = global
global.window.addEventListener = function () {}
global.window.setInterval = function () {}
global.window.setTimeout = function (fn) { try { if (typeof fn === 'function') fn() } catch (e) {} }
global.window.ActiveXObject = undefined

const head = { removeChild() {} }
const div = { getElementsByTagName() { return [] } }
const form = {}
let cookieValue = ''

global.meta = {
  content: metaContent,
  getAttribute(attr) { if (attr === 'r') return 'm' },
  parentNode: head,
}
global.script = {
  getAttribute(attr) { if (attr === 'r') return 'm' },
  parentElement: head,
  content: metaContent,
}
global.document = {
  get cookie() { return cookieValue },
  set cookie(v) { cookieValue = String(v) },
  appendChild() {},
  removeChild() {},
  createElement(name) {
    if (name === 'div') return div
    if (name === 'form') return form
    return {}
  },
  getElementsByTagName(name) {
    if (name === 'script') return [script, script]
    if (name === 'meta') return [meta, meta]
    return []
  },
  getElementById() {},
}
global.navigator = {
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
}
global.location = {
  ancestorOrigins: {},
  href: 'https://www.ouyeel.com/steel/search?shopCode=SCDPT37420601&pageIndex=2&pageSize=50',
  origin: 'https://www.ouyeel.com',
  protocol: 'https:',
  host: 'www.ouyeel.com',
  hostname: 'www.ouyeel.com',
  port: '',
  pathname: '/steel/search',
  search: '?shopCode=SCDPT37420601&pageIndex=2&pageSize=50',
  hash: '',
}

try {
  vm.runInThisContext(tsScript, { filename: 'ts.js' })
  vm.runInThisContext(autoScript, { filename: 'auto.js' })
} catch (e) {
  console.error('EVAL_ERR', e && e.stack)
  process.exit(1)
}

const match = cookieValue.match(/T0k1m0u5AfREP=([^;]+)/)
if (!match) {
  console.error('NO_P', cookieValue.slice(0, 120))
  process.exit(1)
}
process.stdout.write(match[1])
