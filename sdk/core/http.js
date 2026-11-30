// ============================================================================
// HTTP — the one request the SDK makes itself: to the auth broker.
//
// Everything else an app sends goes through the app's own client. This is
// here because the broker handshake is the host's business: the same two
// calls, in the same order, for every mini-program of the fleet.
// ============================================================================

import { HostError, ERROR_CODES } from './errors.js';
import { timeoutMs as configuredTimeout, log } from './config.js';
import { runtime } from './invoke.js';

const HTTP_OK_MIN = 200;
const HTTP_OK_MAX = 300;
const HTTP_SERVER_ERROR = 500;

/**
 * The broker's own words for a refusal, for telemetry.
 * @param {*} body
 * @returns {string}
 */
const reasonOf = (body) => {
  const error = (body && body.error) || {};
  return String(error.detail || error.message || (body && body.message) || '');
};

/**
 * POST a JSON body and resolve the JSON answer.
 * @param {string} url
 * @param {Object} body
 * @param {Object} [options]
 * @param {string} [options.api] - the SDK method asking, for errors and logs
 * @returns {Promise<Object>} the answer's body, when the broker said yes
 * @throws {HostError} UNAVAILABLE (no network, no runtime), TIMEOUT, REFUSED
 *   (the broker said no), HOST_ERROR (the broker failed)
 */
export const postJson = (url, body, { api = 'http' } = {}) => {
  const w = runtime();
  if (!w || typeof w.request !== 'function') {
    return Promise.reject(new HostError(ERROR_CODES.UNAVAILABLE, { api }));
  }
  return new Promise((resolve, reject) => {
    w.request({
      method: 'POST',
      url,
      data: body,
      timeout: configuredTimeout(),
      header: { 'Content-Type': 'application/json' },
      success: ({ statusCode, data }) => {
        if (
          statusCode >= HTTP_OK_MIN &&
          statusCode < HTTP_OK_MAX &&
          data &&
          data.success !== false
        ) {
          resolve(data);
          return;
        }
        const code = statusCode >= HTTP_SERVER_ERROR ? ERROR_CODES.HOST_ERROR : ERROR_CODES.REFUSED;
        log('warn', api, 'broker said no', { status: statusCode });
        reject(new HostError(code, { api, raw: data, hostMessage: reasonOf(data) }));
      },
      fail: (error) => {
        const timedOut = /time\s?out/i.test(String(error && error.errMsg));
        log('warn', api, 'broker unreachable');
        reject(
          new HostError(timedOut ? ERROR_CODES.TIMEOUT : ERROR_CODES.UNAVAILABLE, {
            api,
            raw: error,
            hostMessage: String((error && error.errMsg) || ''),
          })
        );
      },
    });
  });
};
