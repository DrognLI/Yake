import { readFileSync } from 'node:fs'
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
  return { method: 'GET', url, status: 200, statusText: 'OK',
    headers: { 'content-type': 'text/javascript; charset=UTF-8' },
    body: readFileSync(dir + '/' + name, 'utf8') }
})
const setCookie = (meta.headers['set-cookie'] || '').split(';')[0]
const [seedName, seedValue] = setCookie.split('=')
const pName = seedName.replace(/O$/, 'P')

async function run(cookiePairs, label) {
  const setCookies = cookiePairs.map((p) => p + '; Path=/; Secure; HttpOnly').join('\n')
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
      { method: 'GET', url: 'https://seed.local/ouyeel', status: 200, statusText: 'OK',
        headers: { 'set-cookie': setCookies }, body: '' },
    ],
    limits: { timeoutMs: 30000 },
  })
  await new Promise((r) => setTimeout(r, 6000))
  const out = await sandbox.evaluate('document.cookie')
  await sandbox.close()
  const ck = Object.fromEntries(out.value.split('; ').filter(Boolean).map((p) => p.split('=')))
  const p = ck[pName] ? pName + '=' + ck[pName] : null
  console.log(label, 'P', p ? p.length : 0, 'cookie', out.value.slice(0, 60))
  return p
}

const p1 = await run([seedName + '=' + seedValue], 'pass1')
if (p1) {
  const p2 = await run([seedName + '=' + seedValue, p1], 'pass2')
  if (p2 && p2 !== p1) {
    await run([seedName + '=' + seedValue, p2], 'pass3')
  }
}
