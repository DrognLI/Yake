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

async function readPass(label) {
  const out = await sandbox.evaluate(`JSON.stringify({
    writes: window.__cookieWrites,
    cookie: document.cookie,
    ls: (() => { try { return localStorage.getItem('$_YWTU'); } catch (e) { return null; } })(),
  })`)
  const data = JSON.parse(out.value)
  const p = data.writes.map((w) => w.split(';')[0]).filter((w) => w.startsWith(pName + '='))
  console.log(label, 'P writes', p.map((x) => x.length), 'ls', String(data.ls).slice(0, 20), 'cookie', data.cookie.slice(0, 80))
  return { p, data }
}

await new Promise((r) => setTimeout(r, 1500))
const pass1 = await readPass('pass1')

await sandbox.setPage({ url: meta.url, html: pageHtml })
await new Promise((r) => setTimeout(r, 2000))
const pass2 = await readPass('pass2')

const all = [...pass1.p, ...pass2.p]
writeFileSync(dir + '/solved_reload.json', JSON.stringify({
  seed: seedName + '=' + seedValue,
  provisional: all[0] || null,
  final: all[all.length - 1] || null,
  writes: all,
  url: meta.url,
  ua: meta.ua,
}, null, 2))
console.log('all P', all.map((x) => x.length))
await sandbox.close()
