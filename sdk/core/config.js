// ============================================================================
// CONFIGURATION — one call at boot, then every API reads it.
//
//   miniSDK.configure({ dev: true, simulate: true });
//
// Two switches, both off unless the app turns them on, so a build nobody
// configured is a production build:
//
//   dev       the sandbox: the session is opened with the sandbox broker,
//             and its one-time code is asked of that broker instead of the
//             host. Off, the production broker and the host's own code.
//   simulate  host plugins answer from fixtures instead of the host: who the
//             user is, their contacts, a payment, a transfer. For DevTools,
//             where there is no host at all.
//
// The rest:
//
//   miniSDK.configure({
//     broker: { appId },               // who is asking; `gatewayUrl` only to override the broker's address
//     fixtures: { user: {…} },         // override any default fixture
//     log: (level, api, message, ctx) => …,   // your logger; silent by default
//     confirm: (message) => Promise<boolean>, // your dialog for the identical prompt
//     timeoutMs: 30000,
//   });
// ============================================================================

/**
 * Where the auth broker lives. The same two addresses for every mini-program
 * of the fleet: `dev` picks the sandbox, anything else production.
 * @readonly
 */
export const GATEWAYS = Object.freeze({
  SANDBOX: 'https://api.sandbox.orange-sonatel.com/api/miniapp/authBroker/v1',
  PRODUCTION: 'https://api.orange-sonatel.com/api/miniapp/authBroker/v1',
});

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
  dev: false,
  simulate: false,
  /** @type {{gatewayUrl: string, appId: string}|null} `gatewayUrl` is empty unless overridden */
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
 * @param {boolean} [options.dev] - ask the broker for the session's code instead of the host; off by default
 * @param {boolean} [options.simulate] - answer host plugins from fixtures; off by default
 * @param {{appId: string, gatewayUrl?: string}} [options.broker] - the app's id at the auth broker;
 *   `gatewayUrl` only to override the broker's address
 * @param {Object} [options.fixtures]
 * @param {(level: string, api: string, message: string, ctx?: Object) => void} [options.log]
 * @param {(message: string) => Promise<boolean>} [options.confirm]
 * @param {number} [options.timeoutMs]
 * @returns {void}
 */
export const configure = (options = {}) => {
  if (typeof options.dev === 'boolean') {
    state.dev = options.dev;
  }
  if (typeof options.simulate === 'boolean') {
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

/** @returns {boolean} whether the session's code comes from the broker instead of the host */
export const isDev = () => state.dev;

/** @returns {boolean} whether host plugins answer from fixtures instead of the host */
export const isSimulated = () => state.simulate;

/**
 * The auth broker to talk to, once the app said who it is: the address it
 * overrode, else the sandbox in `dev` and production otherwise.
 * @returns {{gatewayUrl: string, appId: string}|null} null until an `appId` is configured
 */
export const broker = () => {
  if (!state.broker || !state.broker.appId) {
    return null;
  }
  const fallback = state.dev ? GATEWAYS.SANDBOX : GATEWAYS.PRODUCTION;
  return { gatewayUrl: state.broker.gatewayUrl || fallback, appId: state.broker.appId };
};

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
  state.dev = false;
  state.simulate = false;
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
