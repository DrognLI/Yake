import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { EdgeSandbox } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/public/edge-sandbox.js'
import { edge154Fingerprint } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/infra/fingerprint/edge-154.js'

const dir = '/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs'
const live = JSON.parse(readFileSync(dir + '/session-live.json', 'utf8'))
const html = readFileSync(dir + '/real-page-live.html', 'utf8')
const API = 'https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult'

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

await new Promise((r) => setTimeout(r, 5000))

const out = await sandbox.evaluate(`JSON.stringify((() => {
  try {
    var x = new XMLHttpRequest();
    x.open('POST', ${JSON.stringify(API)});
  } catch (e) { window.__xhrErr = String(e); }
  return { opens: window.__xhrOpens, err: window.__xhrErr || null, ua: navigator.userAgent };
})())`)
const data = JSON.parse(out.value)
const signed = data.opens.map((x) => x[1]).find((u) => u.includes('queryCommodityResult'))
writeFileSync(dir + '/token.json', JSON.stringify({
  api: API,
  signed: signed || null,
  token: signed ? new URL(signed).search.slice(1) : null,
  opens: data.opens,
  err: data.err,
}, null, 2))
console.log(JSON.stringify({ signed, err: data.err, ua: data.ua }))
await sandbox.close()
