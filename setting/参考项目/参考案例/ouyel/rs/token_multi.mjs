import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { EdgeSandbox } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/public/edge-sandbox.js'
import { edge154Fingerprint } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/infra/fingerprint/edge-154.js'

const dir = '/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs'
const live = JSON.parse(readFileSync(dir + '/session-live.json', 'utf8'))
const html = readFileSync(dir + '/real-page-live.html', 'utf8')
const API = 'https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult'
const FF_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:158.0) Gecko/20100101 Firefox/158.0'

const srcs = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1])
const replay = srcs.map((src) => {
  const url = new URL(src, live.url).href
  const name = 'live-' + basename(new URL(url).pathname)
  return {
    method: 'GET', url, status: 200, statusText: 'OK',
    headers: { 'content-type': 'text/javascript; charset=UTF-8' },
    body: readFileSync(dir + '/' + name, 'utf8'),
  }
})

const setCookies = Object.entries(live.cookies)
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
  page: { url: live.url, html: pageHtml },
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
  for (var i = 0; i < 8; i++) {
    try {
      var x = new XMLHttpRequest();
      x.open('POST', ${JSON.stringify(API)});
    } catch (e) { window.__openErr = String(e); }
  }
  return {
    opens: window.__xhrOpens,
    ua: navigator.userAgent,
    err: window.__uaErr || window.__openErr || null,
  };
})())`)
const data = JSON.parse(out.value)
const signed = data.opens.map((x) => x[1]).filter((u) => u.includes('queryCommodityResult'))
writeFileSync(dir + '/tokens.json', JSON.stringify({
  api: API,
  ua: FF_UA,
  tokens: signed,
  opens: data.opens,
  err: data.err,
}, null, 2))
console.log(JSON.stringify({ ua: data.ua, count: signed.length, first: signed[0], err: data.err }))
await sandbox.close()
