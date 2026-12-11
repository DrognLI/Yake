// 用 nv8 跑真实页面的瑞数二阶段脚本，批量生成未使用的 K5nOZLud token。
// 输入：session.json + real-page.html + live-*.js
// 输出：tokens.json（每个 token 只能用于一次业务请求）
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EdgeSandbox } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/public/edge-sandbox.js'
import { edge154Fingerprint } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/infra/fingerprint/edge-154.js'

const DIR = fileURLToPath(new URL('.', import.meta.url))
const COUNT = Number(process.env.COUNT || process.argv[2] || 20)
const API = 'https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult'
const FF_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:158.0) Gecko/20100101 Firefox/158.0'

const session = JSON.parse(readFileSync(DIR + 'session.json', 'utf8'))
const html = readFileSync(DIR + 'real-page.html', 'utf8')

const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1])
const replay = scripts.map((src) => {
  const url = new URL(src, session.url).href
  const name = 'live-' + basename(new URL(url).pathname)
  return {
    method: 'GET', url, status: 200, statusText: 'OK',
    headers: { 'content-type': 'text/javascript; charset=UTF-8' },
    body: readFileSync(DIR + name, 'utf8'),
  }
})

const setCookies = Object.entries(session.cookies)
  .map(([k, v]) => `${k}=${v}; Path=/; Secure; HttpOnly`)
  .join('\n')

const hook = `<script>
(function(){
  var seed = new XMLHttpRequest();
  seed.open('GET', 'https://seed.local/ouyeel', false);
  seed.send();
  window.__xhrOpens = [];
  var origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url){
    window.__xhrOpens.push([method, String(url)]);
    return origOpen.apply(this, arguments);
  };
})();
</script>`
const pageHtml = html.replace('<head>', '<head>' + hook)

const sandbox = await EdgeSandbox.create({
  page: { url: session.url, html: pageHtml },
  fingerprint: edge154Fingerprint,
  replay: [
    ...replay,
    {
      method: 'GET', url: 'https://seed.local/ouyeel', status: 200, statusText: 'OK',
      headers: { 'set-cookie': setCookies }, body: '',
    },
  ],
  limits: { timeoutMs: 30000 },
})

await new Promise((r) => setTimeout(r, 4000))

const out = await sandbox.evaluate(`JSON.stringify((() => {
  try {
    Object.defineProperty(Navigator.prototype, 'userAgent', { configurable: true, get: () => ${JSON.stringify(FF_UA)} });
    Object.defineProperty(Navigator.prototype, 'appVersion', { configurable: true, get: () => '5.0 (Windows)' });
    Object.defineProperty(Navigator.prototype, 'vendor', { configurable: true, get: () => '' });
  } catch (e) { window.__uaErr = String(e); }
  for (var i = 0; i < ${COUNT}; i++) {
    try {
      var x = new XMLHttpRequest();
      x.open('POST', ${JSON.stringify(API)});
    } catch (e) { window.__openErr = String(e); }
  }
  return { opens: window.__xhrOpens, ua: navigator.userAgent, err: window.__uaErr || window.__openErr || null };
})())`)
const data = JSON.parse(out.value)
const tokens = data.opens.map((x) => x[1]).filter((u) => u.includes('queryCommodityResult'))

writeFileSync(DIR + 'tokens.json', JSON.stringify({
  api: API,
  ua: FF_UA,
  tokens,
  err: data.err,
}, null, 2))
console.log(JSON.stringify({ count: tokens.length, ua: data.ua, err: data.err }))
await sandbox.close()
