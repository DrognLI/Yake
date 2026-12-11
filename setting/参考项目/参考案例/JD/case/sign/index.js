// h5st 签名：Node vm 沙箱执行京东原版 js_security_v3_0.1.4.js
//
// 输入(JSON 字符串, argv[2]):
//   {
//     "params":      { ... },              // 必填, 业务 body 对象
//     "functionId":  "pc_home_feed",       // 必填
//     "appid":       "www-jd-com",         // 可选, 默认 www-jd-com
//     "env": {
//       "fp":        "...",                // 可选, 浏览器 h5st 第 2 字段; 不传则脚本自生成
//       "webglFp":   "...",                // 可选, localStorage WQ_gather_wgl1 的 v
//       "canvasFp":  "...",                // 可选, localStorage WQ_gather_cv1 的 v
//       "ua":        "...",                // 可选, navigator.userAgent
//       "pin":       "...",                // 可选, 登录态; 影响 envCollect.pp
//       "pt_pin":    "...",
//       "pwdt_id":   "..."
//     }
//   }
//
// 输出(单行 JSON, stdout): { "h5st": "...", "t": <13位毫秒>, "body": "<序列化后的 body>" }
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const path = require('path');
const { createEnv } = require(path.join(__dirname, 'env.js'));

const SIGN_JS = path.join(__dirname, 'js_security_v3_0.1.4.js');
const APP_ID = 'b5216'; // pc_home_feed 场景固定值, 对应 h5st 第 3 字段
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:158.0) Gecko/20100101 Firefox/158.0';

// envCollect.pp 的三个来源: 都是 cookie, 不是 navigator.plugins
function cookieHeaderFor(env) {
  const parts = [];
  if (env.pwdt_id) parts.push(`pwdt_id=${env.pwdt_id}`);
  if (env.pin) parts.push(`pin=${env.pin}`);
  if (env.pt_pin) parts.push(`pt_pin=${env.pt_pin}`);
  return parts.join('; ');
}

function cacheValue(value) {
  // js_security_v3 读 localStorage 时校验 {v,t,e}; e 为有效期(s)
  return JSON.stringify({ v: value, t: Date.now(), e: 31536000 });
}

async function sign(payload) {
  const params = payload.params;
  const env = payload.env || {};
  const functionId = payload.functionId || 'pc_home_feed';
  const appid = payload.appid || 'www-jd-com';
  const ua = env.ua || DEFAULT_UA;

  // 指纹缓存: 键名是 WQ_dy2_vk (5.3), 结构与浏览器一致 {"5.3":{"e":..,"v":..,"t":..}}
  const fpCache = env.fp
    ? JSON.stringify({ '5.3': { e: 31536000, v: env.fp, t: Date.now() } })
    : undefined;

  const { sandbox } = createEnv({
    ua,
    fpCache,
    wgl1: env.webglFp ? cacheValue(env.webglFp) : undefined,
    cv1: env.canvasFp ? cacheValue(env.canvasFp) : undefined,
    // plugins/mimeTypes 只用于 navigator 桩, 不参与 pp
    plugins: Object.assign(Object.create(null), { length: 5 }),
    mimeTypes: Object.assign(Object.create(null), { length: 2 }),
  });

  sandbox.document.cookie = cookieHeaderFor(env);

  vm.runInContext(fs.readFileSync(SIGN_JS, 'utf8'), sandbox, {
    filename: 'js_security_v3_0.1.4.js',
  });

  const ParamsSign = sandbox.ParamsSign;
  if (typeof ParamsSign !== 'function') throw new Error('ParamsSign 未挂载到 window');

  const ps = new ParamsSign({
    appId: APP_ID,
    preRequest: false,
    onSign() {},
    onRequestToken() {},
    onRequestTokenRemotely() {},
  });

  const bodyStr = JSON.stringify(params);
  const t = Date.now();

  // body 字段 = SHA256(JSON.stringify(bodyObj))，必须与 query 里的 body 明文完全一致
  const res = await ps.sign({
    appid,
    body: crypto.createHash('sha256').update(bodyStr).digest('hex'),
    client: 'pc',
    clientVersion: '1.0.0',
    functionId,
    t,
  });

  return { h5st: res.h5st, t: res.t, body: bodyStr };
}

async function main() {
  const raw = process.argv[2];
  if (!raw) throw new Error('用法: node index.js \'{"params":{...},"functionId":"..."}\'');
  const out = await sign(JSON.parse(raw));
  process.stdout.write(JSON.stringify(out));
}

if (require.main === module) {
  main().catch((err) => {
    process.stderr.write(String((err && err.stack) || err));
    process.exit(1);
  });
}

module.exports = { sign };
