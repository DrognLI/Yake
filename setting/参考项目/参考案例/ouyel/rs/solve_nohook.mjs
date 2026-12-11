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

const seed = `<script>
(function(){
  var x = new XMLHttpRequest();
  x.open('GET', 'https://seed.local/ouyeel', false);
  x.send();
})();
</script>`
const pageHtml = html.replace('<head>', '<head>' + seed)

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

await new Promise((r) => setTimeout(r, 6000))
const out = await sandbox.evaluate('document.cookie')
const cookies = Object.fromEntries(out.value.split('; ').filter(Boolean).map((p) => p.split('=')))
const result = {
  seed: seedName + '=' + seedValue,
  provisional: null,
  final: cookies[pName] ? pName + '=' + cookies[pName] : null,
  cookie: out.value,
  url: meta.url,
  ua: meta.ua,
}
writeFileSync(dir + '/solved.json', JSON.stringify(result, null, 2))
console.log(JSON.stringify({ seedLen: result.seed.length, finalLen: result.final ? result.final.length : 0, cookie: out.value }))
await sandbox.close()
