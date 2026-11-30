// ============================================================================
// miniSDK.session() — the app's session with its backend, through the broker.
//
// Two steps, the same for every mini-program:
//
//   1. a one-time code: minted by the host for its user (`login()`), or, in
//      `dev`, asked of the sandbox broker;
//   2. `POST {gatewayUrl}/auth/session {code, appId}` → the upstream token,
//      the API base it is valid on, and how long for.
//
// The app keeps the answer (and decides when to ask again); it never knows
// which way the code came, nor where the broker lives: sandbox in `dev`,
// production otherwise. Needs `configure({ broker: { appId } })`.
// ============================================================================

import { broker } from '../core/config.js';
import { postJson } from '../core/http.js';
import { HostError, ERROR_CODES } from '../core/errors.js';
import { login } from './login.js';

/** The SDK method's name, for errors and logs. */
export const API = 'session';

/** Where the broker exchanges a code for a session. */
const SESSION_PATH = '/auth/session';

/**
 * @typedef {Object} BrokerSession
 * @property {string} accessToken - the bearer token for the app's backend
 * @property {string} baseUrl - the API base the token is valid on
 * @property {number|null} expiresIn - seconds; null when the broker does not say
 */

/**
 * Open a session with the app's backend.
 * @returns {Promise<BrokerSession>}
 * @throws {HostError} INVALID without a configured broker; the codes of
 *   `login()`; REFUSED when the broker says no; UNAVAILABLE without a network
 */
export const session = async () => {
  const target = broker();
  if (!target) {
    throw new HostError(ERROR_CODES.INVALID, { api: API, hostMessage: 'no broker configured' });
  }
  const code = await login();
  const answer = await postJson(
    `${target.gatewayUrl}${SESSION_PATH}`,
    { code, appId: target.appId },
    { api: API }
  );
  const data = (answer && answer.data) || {};
  if (!data.accessToken || !data.baseUrl) {
    throw new HostError(ERROR_CODES.HOST_ERROR, { api: API, hostMessage: 'incomplete session' });
  }
  return {
    accessToken: String(data.accessToken),
    baseUrl: String(data.baseUrl),
    expiresIn: Number.isFinite(data.expiresIn) ? data.expiresIn : null,
  };
};
