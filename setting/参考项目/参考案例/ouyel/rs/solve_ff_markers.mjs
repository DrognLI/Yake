import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { EdgeSandbox } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/public/edge-sandbox.js'
import { edge154Fingerprint } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/infra/fingerprint/edge-154.js'

const dir = '/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs'
const meta = JSON.parse(readFileSync(dir + '/challenge-meta.json', 'utf8'))
const html = readFileSync(dir + '/challenge.html', 'utf8')
const FF_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:158.0) Gecko/20100101 Firefox/158.0'

const srcs = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1])
const replay = srcs.map((src) => {
  const url = new URL(src, meta.url).href
  const name = 'rs-' + basename(new URL(url).pathname)
  return {
    method: 'GET', url, status: 200, statusText: 'OK',
    headers: { 'content-type': 'text/javascript; charset=UTF-8' },
    body: readFileSync(dir + '/' + name, 'utf8'),
  }
})

const setCookie = (meta.headers['set-cookie'] || '').split(';')[0]
const [seedName, seedValue] = setCookie.split('=')
const pName = seedName.replace(/O$/, 'P')

const hook = `<script>
(function(){
  try {
    Object.defineProperty(Navigator.prototype, 'userAgent', { configurable: true, get: () => ${JSON.stringify(FF_UA)} });
    Object.defineProperty(Navigator.prototype, 'appVersion', { configurable: true, get: () => '5.0 (Windows)' });
    Object.defineProperty(Navigator.prototype, 'vendor', { configurable: true, get: () => '' });
    Object.defineProperty(Navigator.prototype, 'productSub', { configurable: true, get: () => '20100101' });
    Object.defineProperty(Navigator.prototype, 'userAgentData', { configurable: true, get: () => undefined });
    Object.defineProperty(Navigator.prototype, 'buildID', { configurable: true, get: () => '20181001000000' });
    Object.defineProperty(Navigator.prototype, 'oscpu', { configurable: true, get: () => 'Windows NT 10.0; Win64; x64' });
    Object.defineProperty(Navigator.prototype, 'productSub', { configurable: true, get: () => '20100101' });
    try { window.chrome = undefined; } catch (e) {}
    try { window.mozInnerScreenX = 0; window.mozInnerScreenY = 0; } catch (e) {}
    try { window.InstallTrigger = {}; } catch (e) {}
  } catch (e) { window.__uaErr = String(e); }
  var proto = Document.prototype;
  var desc = Object.getOwnPropertyDescriptor(proto, 'cookie');
  window.__cookieWrites = [];
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    get: function(){ return desc.get.call(document); },
    set: function(v){ window.__cookieWrites.push(String(v)); desc.set.call(document, v); }
  });
  var seed = new XMLHttpRequest();
  seed.open('GET', 'https://seed.local/ouyeel', false);
  seed.send();
})();
</script>`
const pageHtml = html.replace('<head>', '<head>' + hook)

const sandbox = await EdgeSandbox.create({
  page: { url: meta.url, html: pageHtml },
  fingerprint: edge154Fingerprint,
  replay: [
    ...replay,
    {
      method: 'GET', url: 'https://seed.local/ouyeel', status: 200, statusText: 'OK',
      headers: { 'set-cookie': seedName + '=' + seedValue + '; Path=/; Secure; HttpOnly' },
      body: '',
    },
  ],
  limits: { timeoutMs: 20000 },
})

await new Promise((r) => setTimeout(r, 1500))
const out = await sandbox.evaluate(`JSON.stringify({
  writes: window.__cookieWrites,
  cookie: document.cookie,
  ua: navigator.userAgent,
  uad: typeof navigator.userAgentData,
  err: window.__uaErr || null
})`)
const data = JSON.parse(out.value)
const pWrites = data.writes.map((w) => w.split(';')[0]).filter((w) => w.startsWith(pName + '='))
const result = {
  seed: seedName + '=' + seedValue,
  provisional: pWrites[0] || null,
  final: pWrites[pWrites.length - 1] || null,
  enable: (data.writes.find((w) => w.startsWith('enable_')) || '').split(';')[0] || null,
  writes: data.writes,
  cookie: data.cookie,
  url: meta.url,
  ua: data.ua,
  uad: data.uad,
  err: data.err,
}
writeFileSync(dir + '/solved_ffua_inject.json', JSON.stringify(result, null, 2))
console.log(JSON.stringify({
  ua: data.ua,
  uad: data.uad,
  provisionalLen: result.provisional ? result.provisional.length : 0,
  finalLen: result.final ? result.final.length : 0,
  pWrites: pWrites.length,
  err: data.err,
}))
await sandbox.close()
