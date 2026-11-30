import { describe, it, expect, vi, beforeEach } from 'vitest';
import { session } from './session.js';
import { login } from './login.js';
import { configure, resetConfig, isSimulated } from '../core/config.js';
import { miniSDK } from '../index.js';

const BROKER = { gatewayUrl: 'https://broker.test/v1/', appId: 'mp-app' };
const hostOk = (data) => ({ result: 'success', status_code: 200, data });

/** A broker that answers each path with what the test gives. */
const brokerAnswering = (answers) =>
  vi.fn(({ url, success }) => {
    const path = url.replace('https://broker.test/v1', '');
    const { status = 200, body } = answers[path] || { status: 404, body: { success: false } };
    success({ statusCode: status, data: body });
  });

/** DevTools: no host, and the runtime says so. */
const inDevtools = () => {
  wx.getSystemInfoSync = () => ({ platform: 'devtools' });
  resetConfig();
};

beforeEach(() => {
  globalThis.__resetWx();
  resetConfig();
  vi.useRealTimers();
});

describe('deciding when to simulate', () => {
  it('never simulates on a phone unless told to', () => {
    expect(isSimulated()).toBe(false);
    expect(miniSDK.simulated()).toBe(false);
    configure({ simulate: true });
    expect(isSimulated()).toBe(true);
  });

  it('simulates by itself in DevTools, where there is no host', () => {
    inDevtools();
    expect(isSimulated()).toBe(true);
  });

  it('can be told not to, even in DevTools, and handed back the decision', () => {
    inDevtools();
    configure({ simulate: false });
    expect(isSimulated()).toBe(false);
    configure({ simulate: 'auto' });
    expect(isSimulated()).toBe(true);
  });

  it('does not simulate when the runtime cannot say where it is', () => {
    wx.getSystemInfoSync = () => {
      throw new Error('no system info');
    };
    resetConfig();
    expect(isSimulated()).toBe(false);
  });
});

describe('login, simulated', () => {
  it('asks the broker for a code for the simulated user', async () => {
    inDevtools();
    configure({ broker: BROKER, fixtures: { user: { msisdn: '777917217' }, latencyMs: 0 } });
    wx.request = brokerAnswering({
      '/auth/code': { body: { success: true, data: { code: 'C-1' } } },
    });
    expect(await login()).toBe('C-1');
    expect(wx.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: 'https://broker.test/v1/auth/code',
        data: { msisdn: '777917217', appId: 'mp-app' },
      })
    );
  });

  it('answers the fixture code when no broker is configured', async () => {
    inDevtools();
    configure({ fixtures: { latencyMs: 0 } });
    expect(await login()).toBe('DEV-CODE-0001');
  });

  it('says REFUSED, with the broker’s words, when the broker mints no code here', async () => {
    inDevtools();
    configure({ broker: BROKER });
    const body = { success: false, error: { detail: 'App with ID "mp-app" not found.' } };
    wx.request = brokerAnswering({ '/auth/code': { status: 404, body } });
    await expect(login()).rejects.toMatchObject({
      code: 'REFUSED',
      hostMessage: 'App with ID "mp-app" not found.',
    });
  });
});

describe('session', () => {
  const sessionBody = {
    success: true,
    data: { accessToken: 'tok', baseUrl: 'https://api.test/v1', expiresIn: 600 },
  };

  it('needs a broker', async () => {
    await expect(session()).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('on a phone: takes the code from the host and exchanges it', async () => {
    vi.useFakeTimers();
    configure({ broker: BROKER });
    wx.invokeNativePlugin = vi.fn((call) => call.success(hostOk({ code: 'HOST-CODE' })));
    wx.request = brokerAnswering({ '/auth/session': { body: sessionBody } });
    const pending = session();
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({
      accessToken: 'tok',
      baseUrl: 'https://api.test/v1',
      expiresIn: 600,
    });
    expect(wx.request).toHaveBeenCalledTimes(1);
    expect(wx.request.mock.calls[0][0]).toMatchObject({
      url: 'https://broker.test/v1/auth/session',
      data: { code: 'HOST-CODE', appId: 'mp-app' },
    });
  });

  it('in DevTools: asks the broker for the code, then exchanges it, with no host at all', async () => {
    inDevtools();
    configure({ broker: BROKER, fixtures: { latencyMs: 0 } });
    wx.request = brokerAnswering({
      '/auth/code': { body: { success: true, data: { code: 'C-2' } } },
      '/auth/session': {
        body: { success: true, data: { accessToken: 'tok', baseUrl: 'https://api.test/v1' } },
      },
    });
    expect(await session()).toEqual({
      accessToken: 'tok',
      baseUrl: 'https://api.test/v1',
      expiresIn: null,
    });
    expect(wx.request.mock.calls.map(([call]) => call.url)).toEqual([
      'https://broker.test/v1/auth/code',
      'https://broker.test/v1/auth/session',
    ]);
    expect(wx.request.mock.calls[1][0].data).toEqual({ code: 'C-2', appId: 'mp-app' });
  });

  it('tells no network from a refusal, and a broker that failed from both', async () => {
    inDevtools();
    configure({ broker: BROKER });
    wx.request = vi.fn(({ fail }) => fail({ errMsg: 'request:fail' }));
    await expect(session()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    wx.request = vi.fn(({ fail }) => fail({ errMsg: 'request:fail timeout' }));
    await expect(session()).rejects.toMatchObject({ code: 'TIMEOUT' });
    wx.request = brokerAnswering({ '/auth/code': { status: 502, body: null } });
    await expect(session()).rejects.toMatchObject({ code: 'HOST_ERROR' });
  });

  it('refuses a session that names no token or no base', async () => {
    inDevtools();
    configure({ broker: BROKER });
    wx.request = brokerAnswering({
      '/auth/code': { body: { success: true, data: { code: 'C-3' } } },
      '/auth/session': { body: { success: true, data: { accessToken: 'tok' } } },
    });
    await expect(session()).rejects.toMatchObject({ code: 'HOST_ERROR' });
  });

  it('is unavailable where there is no way to send a request', async () => {
    inDevtools();
    configure({ broker: BROKER });
    await expect(session()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});
