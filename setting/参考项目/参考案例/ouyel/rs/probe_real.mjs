import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { EdgeSandbox } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/public/edge-sandbox.js'
import { edge154Fingerprint } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/infra/fingerprint/edge-154.js'

const dir = '/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs'
const real = JSON.parse(readFileSync(dir + '/browser-cookies.json', 'utf8'))
const html = readFileSync(dir + '/real-page.html', 'utf8')
const ua = real.ua
const cookies = real.cookies

const srcs = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1])
const replay = srcs.map((src) => {
  const url = new URL(src, real.url).href
  const name = 'real-' + basename(new URL(url).pathname)
  return {
    method: 'GET', url, status: 200, statusText: 'OK',
    headers: { 'content-type': 'text/javascript; charset=UTF-8' },
    body: readFileSync(dir + '/' + name, 'utf8'),
  }
})

const cookieJs = Object.entries(cookies)
  .map(([k, v]) => `document.cookie=${JSON.stringify(k + '=' + v + '; path=/')};`)
  .join('')

const hook = `<script>
(function(){
  var proto = Document.prototype;
  var desc = Object.getOwnPropertyDescriptor(proto, 'cookie');
  window.__cookieWrites = [];
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    get: function(){ return desc.get.call(document); },
    set: function(v){ window.__cookieWrites.push(String(v)); desc.set.call(document, v); }
  });
  ${cookieJs}
})();
</script>`
const pageHtml = html.replace('<head>', '<head>' + hook)

const sandbox = await EdgeSandbox.create({
  page: { url: real.url, html: pageHtml },
  fingerprint: edge154Fingerprint,
  replay,
  limits: { timeoutMs: 30000 },
})

await new Promise((r) => setTimeout(r, 6000))

const out = await sandbox.evaluate(`JSON.stringify((() => {
  const ts = window.$_ts || {};
  const names = Object.getOwnPropertyNames(ts);
  const fn = names.filter((k) => typeof ts[k] === 'function');
  const globals = Object.getOwnPropertyNames(window).filter((k) => {
    try { return typeof window[k] === 'function' && /sign|token|url|ts|rs|make|get/i.test(k); } catch (e) { return false; }
  });
  return {
    cookieWrites: window.__cookieWrites,
    tsKeys: names,
    tsFns: fn.map((k) => [k, ts[k].length, String(ts[k]).slice(0, 80)]),
    tsValues: names.filter((k) => typeof ts[k] !== 'function' && typeof ts[k] !== 'object').map((k) => [k, ts[k]]),
    globals,
    ua: navigator.userAgent,
    loc: location.href
  };
})())`)
const data = JSON.parse(out.value)
console.log(JSON.stringify({
  ua: data.ua,
  tsKeys: data.tsKeys,
  tsFns: data.tsFns,
  tsValues: data.tsValues,
  globals: data.globals,
  cookieWrites: data.cookieWrites.map((w) => [w.length, w.slice(0, 70)]),
}, null, 2))
await sandbox.close()
