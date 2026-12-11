import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { EdgeSandbox } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/public/edge-sandbox.js'
import { edge154Fingerprint } from '/home/kali/桌面/Agent开发/参考项目/补环境/nv8/src/infra/fingerprint/edge-154.js'

const dir = '/home/kali/桌面/Agent开发/训练与测试案例/瑞数/ouyel/rs'
const meta = JSON.parse(readFileSync(dir + '/challenge-meta.json', 'utf8'))
const html = readFileSync(dir + '/challenge.html', 'utf8')

const srcs = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1])
const replay = srcs.map((src) => {
  const url = new URL(src, meta.url).href
  const name = 'rs-' + basename(new URL(url).pathname)
  return {
    method: 'GET',
    url,
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': 'text/javascript; charset=UTF-8' },
    body: readFileSync(dir + '/' + name, 'utf8'),
  }
})

const setCookie = (meta.headers['set-cookie'] || '').split(';')[0]
const [seedName, seedValue] = setCookie.split('=')
const pName = seedName.replace(/O$/, 'P')

const hook = `<script>
(function(){
  var proto = Document.prototype;
  var desc = Object.getOwnPropertyDescriptor(proto, 'cookie');
  window.__cookieWrites = [];
  window.__ws = [];
  var OW = window.WebSocket;
  if (OW) {
    window.WebSocket = function(url, protocols) {
      window.__ws.push(String(url));
      return protocols ? new OW(url, protocols) : new OW(url);
    };
    window.WebSocket.prototype = OW.prototype;
  }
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
const probe = `<script>window.__cd = ($_ts && $_ts.cd) || ''; window.__nsd = ($_ts && $_ts.nsd) || null;</script>`
const withProbe = html.replace(/(<script[^>]+src=["'][^"']+["'][^>]*>)/i, probe + '$1')
const pageHtml = withProbe.replace('<head>', '<head>' + hook)

const sandbox = await EdgeSandbox.create({
  page: { url: meta.url, html: pageHtml },
  fingerprint: edge154Fingerprint,
  replay: [
    ...replay,
    {
      method: 'GET',
      url: 'https://seed.local/ouyeel',
      status: 200,
      statusText: 'OK',
      headers: { 'set-cookie': seedName + '=' + seedValue + '; Path=/; Secure; HttpOnly' },
      body: '',
    },
  ],
  limits: { timeoutMs: 20000 },
})

await new Promise((r) => setTimeout(r, 1200))

const out = await sandbox.evaluate(`JSON.stringify({
  writes: window.__cookieWrites,
  cookie: document.cookie,
  ts: typeof window.$_ts,
  loc: location.href,
  ws: window.__ws,
  cd: window.__cd,
  cdLen: window.__cd ? window.__cd.length : 0,
  nsd: window.__nsd
})`)
const data = JSON.parse(out.value)
const reqs = await sandbox.networkRequests()
const pWrites = data.writes
  .map((w) => w.split(';')[0])
  .filter((w) => w.startsWith(pName + '='))
const result = {
  seed: seedName + '=' + seedValue,
  provisional: pWrites[0] || null,
  final: pWrites[pWrites.length - 1] || null,
  enable: (data.writes.find((w) => w.startsWith('enable_')) || '').split(';')[0] || null,
  writes: data.writes,
  cookie: data.cookie,
  url: meta.url,
  ua: meta.ua,
  ws: data.ws,
  requests: reqs.map((r) => ({ api: r.api, method: r.method, url: r.url, outcome: r.outcome, status: r.status })),
}
writeFileSync(dir + '/solved_cdprobe.json', JSON.stringify(result, null, 2))
console.log(JSON.stringify({
  seedLen: result.seed.length,
  provisionalLen: result.provisional ? result.provisional.length : 0,
  finalLen: result.final ? result.final.length : 0,
  pWrites: pWrites.length,
  enable: result.enable,
  ws: result.ws,
  cdLen: result.cdLen,
  nsd: result.nsd,
}))
await sandbox.close()
