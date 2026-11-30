// ============================================================================
// miniSDK.login() — the one-time code the auth broker exchanges for a token.
//
// The host mints a short-lived code bound to the user; the app POSTs it to
// `{GATEWAY_URL}/auth/session {code, appId}` and gets its upstream token
// back. No secret ever ships in the mini-program.
//
// Simulated (DevTools has no host to mint a code): with a broker configured,
// the code is asked of the broker itself, for the simulated user, so the rest
// of the handshake runs for real against the sandbox. Without one, the
// fixture code is answered, as before.
// ============================================================================

import { invoke, withRetry, wait } from '../core/invoke.js';
import { isSimulated, fixtures, delay, broker } from '../core/config.js';
import { postJson } from '../core/http.js';
import { HostError, ERROR_CODES } from '../core/errors.js';

/** The plugin's api_name. */
export const API = 'login';

/** The host needs a moment after launch before it can mint a code. */
const WARMUP_MS = 1000;

/** Where a broker mints a code without a host. A sandbox broker only. */
const CODE_PATH = '/auth/code';

/**
 * Ask the broker for a code for the simulated user.
 * @param {{gatewayUrl: string, appId: string}} target
 * @returns {Promise<string>}
 * @throws {HostError} REFUSED when the broker says no (unknown app, a production broker)
 */
const codeFromBroker = async ({ gatewayUrl, appId }) => {
  const { msisdn } = fixtures().user;
  const answer = await postJson(`${gatewayUrl}${CODE_PATH}`, { msisdn, appId }, { api: API });
  const code = answer && answer.data && answer.data.code;
  if (!code) {
    throw new HostError(ERROR_CODES.HOST_ERROR, { api: API, raw: answer, hostMessage: 'no code' });
  }
  return String(code);
};

/**
 * A one-time login code.
 * @param {Object} [options]
 * @param {number} [options.maxAttempts=3]
 * @returns {Promise<string>}
 * @throws {HostError}
 */
export const login = async ({ maxAttempts = 3 } = {}) => {
  if (isSimulated()) {
    const target = broker();
    if (target) {
      return codeFromBroker(target);
    }
    await delay();
    return fixtures().loginCode;
  }

  await wait(WARMUP_MS);
  return withRetry(
    async () => {
      const answer = await invoke(API, {}, { strict: false });
      const code = (answer && answer.data && answer.data.code) || (answer && answer.code);
      if (!code) {
        throw new HostError(ERROR_CODES.HOST_ERROR, {
          api: API,
          raw: answer,
          hostMessage: 'no code',
        });
      }
      return String(code);
    },
    { maxAttempts, baseDelay: 500 }
  );
};
