// ============================================================================
// CONFIGURATION — one call at boot, then every API reads it.
//
//   miniSDK.configure({
//     broker: { gatewayUrl, appId },   // the auth broker session() talks to
//     fixtures: { user: {…} },         // override any default fixture
//     simulate: true | false,          // only to force it; left alone, see below
//     log: (level, api, message, ctx) => …,   // your logger; silent by default
//     confirm: (message) => Promise<boolean>, // your dialog for the identical prompt
//     timeoutMs: 30000,
//   });
//
// The SDK decides by itself when to simulate: where there is no host. TCMPP
// DevTools has none and says so (its platform is `devtools`); a phone never
// does, so a build in customers' hands cannot simulate by accident. An app
// keeps no "dev" switch of its own. `simulate: true | false` forces either
// way, for the rare case: rehearsing a refused transfer on a phone, or
// running DevTools against a host bridge.
// ============================================================================

/** Let the SDK decide: simulate where there is no host. */
export const SIMULATE_AUTO = 'auto';

/** The platform TCMPP DevTools reports. */
const DEVTOOLS_PLATFORM = 'devtools';

/** The canned answers a simulated host gives. Every one can be overridden. */
export const DEFAULT_FIXTURES = Object.freeze({
  user: Object.freeze({ msisdn: '770000001', firstName: 'Dev', lastName: 'User' }),
  loginCode: 'DEV-CODE-0001',
  /** @returns {string} a fresh fake transaction id */
  txnid: () => `MP-DEV-${Date.now()}`,
  /** Make the first payment of the process answer the identical prompt. */
  identicalOnce: false,
  /** @type {string|null} an ERROR_CODES value every simulated transfer fails with; null = success */
  transferFails: null,
  contacts: Object.freeze([
    { name: 'Abdoulaye Ndiaye', msisdn: ['777917330'] },
    { name: 'Fatou Sow', msisdn: ['776335377'] },
    { name: 'Ousmane Diop', msisdn: ['775236991'] },
  ]),
  /** @type {Object<string,string>|null} what a deep link carried; null = none */
  deeplink: null,
  scanCode: 'DEV-SCAN-0001',
  /** Simulated latency, ms. */
  latencyMs: 300,
});

const state = {
  simulate: SIMULATE_AUTO,
  /** @type {boolean|null} whether this is DevTools; read once, on first need */
  devtools: null,
  /** @type {{gatewayUrl: string, appId: string}|null} */
  broker: null,
  fixtures: { ...DEFAULT_FIXTURES },
  log: null,
  confirm: null,
  timeoutMs: 30000,
};

/**
 * A broker as configured, in one spelling: no trailing slash on its address.
 * @param {{gatewayUrl?: string, appId?: string}} given
 * @returns {{gatewayUrl: string, appId: string}}
 */
const brokerOf = ({ gatewayUrl, appId }) => ({
  gatewayUrl: String(gatewayUrl || '').replace(/\/+$/, ''),
  appId: String(appId || ''),
});

/**
 * Configure the SDK. Partial: only the keys given change.
 * @param {Object} [options]
 * @param {boolean|'auto'} [options.simulate] - `'auto'` (the default) simulates in DevTools only
 * @param {{gatewayUrl: string, appId: string}} [options.broker] - the auth broker
 * @param {Object} [options.fixtures]
 * @param {(level: string, api: string, message: string, ctx?: Object) => void} [options.log]
 * @param {(message: string) => Promise<boolean>} [options.confirm]
 * @param {number} [options.timeoutMs]
 * @returns {void}
 */
export const configure = (options = {}) => {
  if (typeof options.simulate === 'boolean' || options.simulate === SIMULATE_AUTO) {
    state.simulate = options.simulate;
  }
  if (options.broker && typeof options.broker === 'object') {
    state.broker = brokerOf(options.broker);
  }
  if (options.fixtures && typeof options.fixtures === 'object') {
    state.fixtures = { ...state.fixtures, ...options.fixtures };
  }
  if (typeof options.log === 'function' || options.log === null) {
    state.log = options.log;
  }
  if (typeof options.confirm === 'function' || options.confirm === null) {
    state.confirm = options.confirm;
  }
  if (Number.isFinite(options.timeoutMs) && options.timeoutMs > 0) {
    state.timeoutMs = options.timeoutMs;
  }
};

/**
 * Whether this is TCMPP DevTools, where no host exists. Read once.
 * @returns {boolean}
 */
export const isDevtools = () => {
  if (state.devtools === null) {
    try {
      const info =
        typeof wx !== 'undefined' && wx.getSystemInfoSync ? wx.getSystemInfoSync() : null;
      state.devtools = Boolean(info && info.platform === DEVTOOLS_PLATFORM);
    } catch (_e) {
      state.devtools = false;
    }
  }
  return state.devtools;
};

/** @returns {boolean} whether calls answer from fixtures instead of the host */
export const isSimulated = () => (state.simulate === SIMULATE_AUTO ? isDevtools() : state.simulate);

/** @returns {{gatewayUrl: string, appId: string}|null} the auth broker, when one was configured */
export const broker = () =>
  state.broker && state.broker.gatewayUrl && state.broker.appId ? state.broker : null;

/** @returns {Object} the fixtures in force */
export const fixtures = () => state.fixtures;

/** @returns {number} */
export const timeoutMs = () => state.timeoutMs;

/** @returns {((message: string) => Promise<boolean>)|null} */
export const confirmHandler = () => state.confirm;

/**
 * Log through the app's logger when one was given. Never throws.
 * @param {'debug'|'info'|'warn'|'error'} level
 * @param {string} api
 * @param {string} message
 * @param {Object} [ctx]
 */
export const log = (level, api, message, ctx) => {
  if (!state.log) {
    return;
  }
  try {
    state.log(level, api, message, ctx);
  } catch (_e) {
    // A logger must never break the SDK.
  }
};

/** Test hook: back to defaults. */
export const resetConfig = () => {
  state.simulate = SIMULATE_AUTO;
  state.devtools = null;
  state.broker = null;
  state.fixtures = { ...DEFAULT_FIXTURES };
  state.log = null;
  state.confirm = null;
  state.timeoutMs = 30000;
};

/**
 * @param {number} [ms]
 * @returns {Promise<void>}
 */
export const delay = (ms = state.fixtures.latencyMs) =>
  new Promise((resolve) => setTimeout(resolve, ms));
