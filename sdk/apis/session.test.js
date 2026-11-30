import { describe, it, expect, vi, beforeEach } from 'vitest';
import { session } from './session.js';
import { login } from './login.js';
import { configure, resetConfig, isDev, isSimulated, GATEWAYS } from '../core/config.js';
import { miniSDK } from '../index.js';

const BROKER = { gatewayUrl: 'https://broker.test/v1/', appId: 'mp-app' };
const INSTANT = { latencyMs: 0 };
const hostOk = (data) => ({ result: 'success', status_code: 200, data });

/** A broker that answers each path with what the test gives. */
const brokerAnswering = (answers) =>
  vi.fn(({ url, success }) => {
    const path = url.replace('https://broker.test/v1', '');
    const { status = 200, body } = answers[path] || { status: 404, body: { success: false } };
    success({ statusCode: status, data: body });
  });

const code = (value) => ({ body: { success: true, data: { code: value } } });
const SESSION = {
  body: {
    success: true,
    data: { accessToken: 'tok', baseUrl: 'https://api.test/v1', expiresIn: 600 },
  },
};

beforeEach(() => {
  globalThis.__resetWx();
  resetConfig();
  vi.useRealTimers();
});

describe('the two switches', () => {
  it('are both off unless the app turns them on', () => {
    expect([isDev(), isSimulated()]).toEqual([false, false]);
    expect([miniSDK.dev(), miniSDK.simulated()]).toEqual([false, false]);
  });

  it('are set apart from each other, and only by a boolean', () => {
    configure({ dev: true });
    expect([isDev(), isSimulated()]).toEqual([true, false]);
    configure({ simulate: true, dev: 'yes' });
    expect([isDev(), isSimulated()]).toEqual([true, true]);
    configure({ dev: false });
    expect([isDev(), isSimulated()]).toEqual([false, true]);
  });

  it('do not turn themselves on in DevTools', () => {
    wx.getSystemInfoSync = () => ({ platform: 'devtools' });
    resetConfig();
    expect([isDev(), isSimulated()]).toEqual([false, false]);
  });
});

describe('where the broker lives', () => {
  const urlOf = async (options) => {
    resetConfig();
    configure({ simulate: true, fixtures: INSTANT, ...options });
    wx.request = vi.fn(({ success }) =>
      success({ statusCode: 200, data: { success: true, data: { code: 'C' } } })
    );
    await session().catch(() => {});
    return wx.request.mock.calls[0][0].url;
  };

  it('is the sandbox in dev, with a code asked of it', async () => {
    expect(await urlOf({ dev: true, broker: { appId: 'mp-app' } })).toBe(
      `${GATEWAYS.SANDBOX}/auth/code`
    );
  });

  it('is production otherwise, with the host’s code', async () => {
    expect(await urlOf({ broker: { appId: 'mp-app' } })).toBe(
      `${GATEWAYS.PRODUCTION}/auth/session`
    );
  });

  it('is wherever the app says, when it overrides the address', async () => {
    const url = await urlOf({
      dev: true,
      broker: { appId: 'mp-app', gatewayUrl: 'https://my.broker/v1/' },
    });
    expect(url).toBe('https://my.broker/v1/auth/code');
  });

  it('is nowhere until the app says who it is', async () => {
    resetConfig();
    configure({ dev: true, broker: { gatewayUrl: 'https://my.broker/v1' } });
    await expect(session()).rejects.toMatchObject({ code: 'INVALID' });
  });
});

describe('login', () => {
  it('in dev, simulated: asks the broker for a code for the simulated user', async () => {
    configure({
      dev: true,
      simulate: true,
      broker: BROKER,
      fixtures: { user: { msisdn: '777917217' }, ...INSTANT },
    });
    wx.request = brokerAnswering({ '/auth/code': code('C-1') });
    expect(await login()).toBe('C-1');
    expect(wx.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: 'https://broker.test/v1/auth/code',
        data: { msisdn: '777917217', appId: 'mp-app' },
      })
    );
  });

  it('in dev on a phone: asks the broker for a code for the host’s own user', async () => {
    vi.useFakeTimers();
    configure({ dev: true, broker: BROKER });
    wx.invokeNativePlugin = vi.fn((call) =>
      call.success(hostOk({ user: { msisdn: '+221 77 000 00 09', firstName: 'Awa' } }))
    );
    wx.request = brokerAnswering({ '/auth/code': code('C-9') });
    const pending = login();
    await vi.runAllTimersAsync();
    expect(await pending).toBe('C-9');
    expect(wx.request.mock.calls[0][0].data).toEqual({ msisdn: '770000009', appId: 'mp-app' });
  });

  it('in dev without a broker: says the call is invalid', async () => {
    configure({ dev: true, simulate: true, fixtures: INSTANT });
    await expect(login()).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('simulated without dev: answers the fixture code and asks nobody', async () => {
    configure({ simulate: true, broker: BROKER, fixtures: INSTANT });
    wx.request = vi.fn();
    expect(await login()).toBe('DEV-CODE-0001');
    expect(wx.request).not.toHaveBeenCalled();
  });

  it('says REFUSED, with the broker’s words, when the broker mints no code here', async () => {
    configure({ dev: true, simulate: true, broker: BROKER, fixtures: INSTANT });
    const body = { success: false, error: { detail: 'App with ID "mp-app" not found.' } };
    wx.request = brokerAnswering({ '/auth/code': { status: 404, body } });
    await expect(login()).rejects.toMatchObject({
      code: 'REFUSED',
      hostMessage: 'App with ID "mp-app" not found.',
    });
  });
});

describe('session', () => {
  const inDevtools = () =>
    configure({ dev: true, simulate: true, broker: BROKER, fixtures: INSTANT });

  it('needs a broker', async () => {
    await expect(session()).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('by default: takes the code from the host and exchanges it', async () => {
    vi.useFakeTimers();
    configure({ broker: BROKER });
    wx.invokeNativePlugin = vi.fn((call) => call.success(hostOk({ code: 'HOST-CODE' })));
    wx.request = brokerAnswering({ '/auth/session': SESSION });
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

  it('in dev, simulated: the whole handshake with no host at all', async () => {
    inDevtools();
    const bare = { success: true, data: { accessToken: 'tok', baseUrl: 'https://api.test/v1' } };
    wx.request = brokerAnswering({ '/auth/code': code('C-2'), '/auth/session': { body: bare } });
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
    wx.request = vi.fn(({ fail }) => fail({ errMsg: 'request:fail' }));
    await expect(session()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    wx.request = vi.fn(({ fail }) => fail({ errMsg: 'request:fail timeout' }));
    await expect(session()).rejects.toMatchObject({ code: 'TIMEOUT' });
    wx.request = brokerAnswering({ '/auth/code': { status: 502, body: null } });
    await expect(session()).rejects.toMatchObject({ code: 'HOST_ERROR' });
  });

  it('refuses a session that names no token or no base', async () => {
    inDevtools();
    wx.request = brokerAnswering({
      '/auth/code': code('C-3'),
      '/auth/session': { body: { success: true, data: { accessToken: 'tok' } } },
    });
    await expect(session()).rejects.toMatchObject({ code: 'HOST_ERROR' });
  });

  it('is unavailable where there is no way to send a request', async () => {
    inDevtools();
    await expect(session()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});
