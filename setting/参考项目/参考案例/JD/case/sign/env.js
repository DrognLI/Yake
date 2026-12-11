// 浏览器环境桩：只补 js_security_v3 需要的部分，不覆盖标准内置对象
const vm = require('vm');

function createEnv(opt = {}) {
  const cookieJar = {};
  const ls = {
    WQ_dy2_vk: opt.fpCache,
    WQ_gather_cv1: opt.cv1,
    WQ_gather_wgl1: opt.wgl1,
  };

  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;
  sandbox.parent = sandbox;

  sandbox.console = { log() { }, warn() { }, error() { }, info() { }, debug() { } };
  sandbox.setTimeout = setTimeout;
  sandbox.clearTimeout = clearTimeout;
  sandbox.setInterval = setInterval;
  sandbox.clearInterval = clearInterval;
  sandbox.queueMicrotask = queueMicrotask;

  sandbox.navigator = {
    userAgent: opt.ua,
    appVersion: opt.ua.replace('Mozilla/', ''),
    appName: 'Netscape',
    appCodeName: 'Mozilla',
    platform: 'Win32',
    product: 'Gecko',
    vendor: '',
    language: 'zh-CN',
    languages: ['zh-CN', 'zh'],
    hardwareConcurrency: 8,
    deviceMemory: 8,
    maxTouchPoints: 0,
    doNotTrack: null,
    webdriver: false,
    cookieEnabled: true,
    onLine: true,
    plugins: opt.plugins,
    mimeTypes: opt.mimeTypes,
    javaEnabled: () => false,
    sendBeacon: () => true,
  };
  sandbox.navigator.oscpu = 'Windows NT 10.0';

  sandbox.screen = {
    width: 1920, height: 1080, availWidth: 1920, availHeight: 1040,
    availLeft: 0, availTop: 0, colorDepth: 24, pixelDepth: 24,
  };

  sandbox.location = {
    href: 'https://www.jd.com/', protocol: 'https:', host: 'www.jd.com',
    hostname: 'www.jd.com', port: '', pathname: '/', search: '', hash: '',
    origin: 'https://www.jd.com', ancestorOrigins: [],
    toString() { return 'https://www.jd.com/'; },
  };

  sandbox.outerWidth = 1920;
  sandbox.outerHeight = 1040;
  sandbox.innerWidth = 1920;
  sandbox.innerHeight = 939;
  sandbox.devicePixelRatio = 1;
  sandbox.screenX = 0;
  sandbox.screenY = 0;
  sandbox.pageXOffset = 0;
  sandbox.pageYOffset = 0;
  sandbox.scrollX = 0;
  sandbox.scrollY = 0;
  sandbox.isSecureContext = true;
  sandbox.name = '';
  sandbox.closed = false;
  sandbox.length = 0;
  sandbox.frames = sandbox;

  // 存储
  sandbox.localStorage = {
    getItem: (k) => (k in ls ? ls[k] : null),
    setItem: (k, v) => { ls[k] = String(v); },
    removeItem: (k) => { delete ls[k]; },
    clear: () => { for (const k in ls) delete ls[k]; },
    key: (i) => Object.keys(ls)[i] ?? null,
    get length() { return Object.keys(ls).length; },
  };
  sandbox.sessionStorage = { ...sandbox.localStorage };

  // document / Element 桩
  const elementProto = {
    getAttribute() { return null; },
    setAttribute() { },
    appendChild() { },
    removeChild() { },
    addEventListener() { },
    removeEventListener() { },
    getBoundingClientRect() { return { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }; },
  };
  function Element() { }
  Element.prototype = elementProto;
  sandbox.Element = Element;
  sandbox.HTMLElement = Element;
  sandbox.Node = Element;

  const makeEl = (tag) => Object.assign(Object.create(elementProto), {
    tagName: String(tag || 'div').toUpperCase(),
    style: {},
    getContext: () => ({
      fillRect() { }, arc() { }, stroke() { }, fillText() { }, measureText: () => ({ width: 10 }),
      getImageData: () => ({ data: new Uint8ClampedArray(400), width: 10, height: 10 }),
      canvas: { width: 300, height: 150 },
    }),
    toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
    width: 300, height: 150,
  });

  sandbox.document = {
    cookie: '',
    readyState: 'complete',
    hidden: false,
    visibilityState: 'visible',
    referrer: '',
    domain: 'jd.com',
    URL: 'https://www.jd.com/',
    characterSet: 'UTF-8',
    charset: 'UTF-8',
    compatMode: 'CSS1Compat',
    documentElement: makeEl('html'),
    head: makeEl('head'),
    body: makeEl('body'),
    all: undefined,
    createElement: makeEl,
    createTextNode: () => ({}),
    createEvent: () => ({ initEvent() { }, initCustomEvent() { } }),
    getElementById: () => null,
    getElementsByTagName: () => [],
    getElementsByClassName: () => [],
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() { },
    removeEventListener() { },
    hasFocus: () => true,
    elementFromPoint: () => null,
    write() { },
    writeln() { },
  };
  sandbox.document.defaultView = sandbox;

  sandbox.history = { length: 1, state: null, pushState() { }, replaceState() { }, back() { }, forward() { }, go() { } };
  sandbox.customElements = { define() { }, get() { }, whenDefined: () => Promise.resolve() };

  sandbox.atob = (s) => Buffer.from(String(s), 'base64').toString('binary');
  sandbox.btoa = (s) => Buffer.from(String(s), 'binary').toString('base64');
  sandbox.encodeURIComponent = encodeURIComponent;
  sandbox.decodeURIComponent = decodeURIComponent;
  sandbox.escape = escape;
  sandbox.unescape = unescape;

  sandbox.performance = { now: () => Date.now() - 1700000000000, timeOrigin: 1700000000000, mark() { }, measure() { }, getEntries: () => [] };
  sandbox.crypto = {
    getRandomValues: (arr) => { for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256); return arr; },
  };
  sandbox.msCrypto = sandbox.crypto;

  sandbox.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  sandbox.cancelAnimationFrame = (id) => clearTimeout(id);
  sandbox.requestIdleCallback = (cb) => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 1);
  sandbox.cancelIdleCallback = (id) => clearTimeout(id);

  sandbox.matchMedia = () => ({ matches: false, media: '', addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } });
  sandbox.getComputedStyle = () => ({ getPropertyValue: () => '' });
  sandbox.addEventListener = () => { };
  sandbox.removeEventListener = () => { };
  sandbox.dispatchEvent = () => true;
  sandbox.postMessage = () => { };
  sandbox.alert = () => { };
  sandbox.confirm = () => true;
  sandbox.prompt = () => null;
  sandbox.open = () => null;
  sandbox.close = () => { };
  sandbox.focus = () => { };
  sandbox.blur = () => { };
  sandbox.scroll = () => { };
  sandbox.scrollTo = () => { };
  sandbox.scrollBy = () => { };
  sandbox.print = () => { };
  sandbox.chrome = { runtime: {}, csi: () => ({}), loadTimes: () => ({}) };

  vm.createContext(sandbox);
  return { sandbox, cookieJar, storage: ls };
}

module.exports = { createEnv };
