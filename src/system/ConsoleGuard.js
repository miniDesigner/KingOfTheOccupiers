/**
 * ConsoleGuard — 开发者工具控制台参数净化 + 原生回调边界守卫
 *
 * 背景（微信开发者工具 PC 端，2026-12-29 定位）：
 *   开发者工具经 `ide:///extensions/inject/documentstart` 注入脚本接管 console，
 *   把日志参数转发到 IDE 面板。若参数是 Error / 带循环引用或层级很深的原生对象
 *   （WAGame 的 errorReport 会把捕获到的异常对象直接交给 console.error），
 *   注入脚本的序列化器会无限递归 → `reporter error: Maximum call stack size exceeded`，
 *   而且真正的错误被吞掉，控制台只剩这一条（本轮用户反馈：IDE 放置久了必现）。
 *
 * 对策（两层）：
 *   1. installConsoleGuard()：入口最先调用。console.log/info/warn/error/debug 在进入
 *      IDE 钩子之前，把非原始值参数压平成「深度受限 + 去循环 + 限长」的纯字符串。
 *      这样即便 WAGame 内部（wx.cloud SDK / 原生回调包装）调用 console.error(err)，
 *      IDE 钩子收到的也只是字符串，不再爆栈；同时真实错误信息仍能打印出来。
 *   2. guardCallback(tag, fn)：包住我们注册到原生层的回调（wx.onXxx / setTimeout /
 *      setInterval / 音频广告事件）。异常只以普通 console.log 记录 message，
 *      不再逃逸回 WAGame afterCallback → errorReport（爆栈的另一条入口）。
 *
 * 约束：本模块自身不得直接调用被守卫的 console（避免安装过程递归）。
 */

const MAX_ARG_LEN = 600;
const MAX_DEPTH = 3;
const MAX_KEYS = 12;

/** 把任意值转成可安全交给 IDE 控制台的短文本（不抛异常） */
function _stringifyValue(value, depth, seen) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'string') return value;
  if (t === 'number' || t === 'boolean' || t === 'undefined') return String(value);
  if (t === 'bigint') return String(value) + 'n';
  if (t === 'symbol') return String(value);
  if (t === 'function') {
    let name = '';
    try { name = value.name || ''; } catch (e) { /* ignore */ }
    return '[Function ' + (name || 'anonymous') + ']';
  }
  // 以下均为 object
  try {
    // Error（含跨 realm / WAGame 自定义错误对象：有 message/stack 即按错误处理）
    if (value instanceof Error || (typeof value.message === 'string' && typeof value.stack === 'string')) {
      const stack = typeof value.stack === 'string' ? value.stack : '';
      const head = (typeof value.name === 'string' ? value.name + ': ' : '') + (value.message || '');
      const firstLine = stack ? String(stack).split('\n').slice(0, 3).join(' | ') : '';
      return firstLine || head || 'Error';
    }
    if (seen.has(value)) return '[Circular]';
    if (depth >= MAX_DEPTH) return '[Object]';
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        const parts = [];
        const n = Math.min(value.length, MAX_KEYS);
        for (let i = 0; i < n; i++) {
          let item;
          try { item = value[i]; } catch (e) { item = '[unreadable]'; }
          parts.push(_stringifyValue(item, depth + 1, seen));
        }
        if (value.length > MAX_KEYS) parts.push('…');
        return '[' + parts.join(', ') + ']';
      }
      let prefix = '';
      try {
        const ctorName = value.constructor && value.constructor.name;
        if (ctorName && ctorName !== 'Object') prefix = ctorName + ' ';
      } catch (e) { /* ignore */ }
      let keys = [];
      try { keys = Object.keys(value); } catch (e) { keys = []; }
      const parts = [];
      const n = Math.min(keys.length, MAX_KEYS);
      for (let i = 0; i < n; i++) {
        const k = keys[i];
        let v;
        try { v = value[k]; } catch (e) { v = '[unreadable]'; }
        parts.push(k + ': ' + _stringifyValue(v, depth + 1, seen));
      }
      if (keys.length > MAX_KEYS) parts.push('…');
      return prefix + '{ ' + parts.join(', ') + ' }';
    } finally {
      seen.delete(value);
    }
  } catch (e) {
    return '[Object]';
  }
}

/** 单个 console 参数 → 安全字符串（对象/函数/符号等全部压平，字符串与数字等原始值原样保留） */
export function sanitizeConsoleArg(arg) {
  try {
    if (arg === null || (typeof arg !== 'object' && typeof arg !== 'function' && typeof arg !== 'symbol' && typeof arg !== 'bigint')) {
      return arg;
    }
    let s = _stringifyValue(arg, 0, new Set());
    if (typeof s !== 'string') s = String(s);
    if (s.length > MAX_ARG_LEN) s = s.slice(0, MAX_ARG_LEN) + '…';
    return s;
  } catch (e) {
    return '[console arg]';
  }
}

/**
 * 安装控制台参数净化。幂等；返回是否安装成功。
 * @param {object} [target] 默认全局 console（测试可注入桩）
 */
export function installConsoleGuard(target) {
  let c = target;
  if (!c) {
    try { c = typeof console !== 'undefined' ? console : null; } catch (e) { c = null; }
  }
  if (!c) return false;
  try { if (c.__tkConsoleGuarded) return true; } catch (e) { /* ignore */ }
  const names = ['log', 'info', 'warn', 'error', 'debug'];
  let wrappedAny = false;
  for (const name of names) {
    let orig;
    try { orig = c[name]; } catch (e) { continue; }
    if (typeof orig !== 'function') continue;
    const wrapped = function (...args) {
      let safeArgs;
      try {
        let hasComplex = false;
        for (let i = 0; i < args.length; i++) {
          const a = args[i];
          if (a !== null && (typeof a === 'object' || typeof a === 'function' || typeof a === 'symbol' || typeof a === 'bigint')) {
            hasComplex = true;
            break;
          }
        }
        if (!hasComplex) {
          safeArgs = args;
        } else {
          safeArgs = new Array(args.length);
          for (let i = 0; i < args.length; i++) safeArgs[i] = sanitizeConsoleArg(args[i]);
        }
      } catch (e) {
        safeArgs = ['[console arg]'];
      }
      // 控制台输出本身出错（IDE 钩子/原生层）绝不能反过来影响游戏逻辑
      try { return orig.apply(c, safeArgs); } catch (e) { return undefined; }
    };
    try {
      c[name] = wrapped;
      wrappedAny = true;
    } catch (e) { /* 只读 console（极少数宿主）忽略 */ }
  }
  if (wrappedAny) {
    try {
      Object.defineProperty(c, '__tkConsoleGuarded', { value: true, enumerable: false, configurable: true });
    } catch (e) {
      try { c.__tkConsoleGuarded = true; } catch (e2) { /* ignore */ }
    }
  }
  return wrappedAny;
}

/** 把错误对象压成一行 message（不打印完整对象，避免 IDE console 钩子递归） */
export function formatGuardError(err) {
  try {
    if (!err) return String(err);
    if (typeof err === 'string') return err.slice(0, 300);
    const msg = err.message ? err.message : (err.errMsg ? err.errMsg : String(err));
    return String(msg).slice(0, 300);
  } catch (e) {
    return '[unprintable error]';
  }
}

/** 普通消息（console.log）记录回调异常：不走 warn/error 警报，不传对象 */
export function logGuardFailure(tag, err) {
  try {
    if (typeof console !== 'undefined' && console.log) {
      console.log('[guard] ' + tag + ' failed: ' + formatGuardError(err));
    }
  } catch (e) { /* 日志失败忽略 */ }
}

/**
 * 包住原生回调（wx.onXxx / setTimeout / setInterval / 音频广告事件 等）。
 * - 同步异常：捕获并 console.log 记录 message，不再逃逸回 WAGame afterCallback → errorReport
 * - 返回 Promise 时：rejection 同样捕获记录（返回值链替换为已吞掉错误的 Promise）
 * - 返回值原样透传（onShareAppMessage 这类需要返回配置的回调不受影响）
 */
export function guardCallback(tag, fn) {
  if (typeof fn !== 'function') return fn;
  const guarded = function (...args) {
    let result;
    try {
      result = fn.apply(this, args);
    } catch (e) {
      logGuardFailure(tag, e);
      return undefined;
    }
    try {
      if (result && typeof result.then === 'function') {
        return result.then(
          (v) => v,
          (e) => { logGuardFailure(tag + ' (async)', e); return undefined; },
        );
      }
    } catch (e) { /* thenable 异常忽略 */ }
    return result;
  };
  try { guarded.__tkGuarded = tag; } catch (e) { /* ignore */ }
  return guarded;
}

export default { installConsoleGuard, guardCallback, sanitizeConsoleArg, formatGuardError, logGuardFailure };
