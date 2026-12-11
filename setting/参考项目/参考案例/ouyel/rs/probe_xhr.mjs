import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { EdgeSandbox } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/public/edge-sandbox.js'
import { edge154Fingerprint } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/infra/fingerprint/edge-154.js'

const dir = '/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs'
const real = JSON.parse(readFileSync(dir + '/browser-cookies.json', 'utf8'))
const html = readFileSync(dir + '/real-page.html', 'utf8')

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

const cookieJs = Object.entries(real.cookies)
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
  window.__xhrOpens = [];
  window.__fetchCalls = [];
  var origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url){
    window.__xhrOpens.push([method, String(url)]);
    return origOpen.apply(this, arguments);
  };
  var origFetch = window.fetch;
  window.fetch = function(input, init){
    var url = typeof input === 'string' ? input : (input && input.url);
    window.__fetchCalls.push([(init && init.method) || 'GET', String(url)]);
    return origFetch.apply(this, arguments);
  };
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
  try {
    var x = new XMLHttpRequest();
    x.open('POST', 'https://www.ouyeel.com/search-ng/commoditySearch/queryCommodityResult');
  } catch (e) { window.__xhrErr = String(e); }
  return {
    xhrOpens: window.__xhrOpens,
    fetchCalls: window.__fetchCalls,
    xhrErr: window.__xhrErr || null,
    cookieWrites: window.__cookieWrites.map((w) => [w.length, w.slice(0, 60)]),
    globals: Object.getOwnPropertyNames(window).filter((k) => /^(\\$|_\\$|getCookie|sign|token)/i.test(k)),
  };
})())`)
console.log(out.value)
await sandbox.close()
