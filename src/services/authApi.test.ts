import {
  API_BASE_URL,
  loginAccount,
  registerAccount,
  setAccountPin,
} from './authApi';

test('registers an account through the API and returns its authenticated profile', async () => {
  const fetcher = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      token: 'signed-session-token',
      user: { id: 'user-1', name: 'User', hasPin: false },
    }),
  });

  await expect(registerAccount({
    password: 'a secure password',
    name: 'User',
  }, fetcher as typeof fetch)).resolves.toEqual({
    token: 'signed-session-token',
    user: {
      id: 'user-1',
      name: 'User',
      hasPin: false,
      hasVault: false,
    },
  });
  expect(fetcher).toHaveBeenCalledWith(`${API_BASE_URL}/api/auth/register`, expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ password: 'a secure password', name: 'User' }),
  }));
});

test('logs in and returns the authenticated profile', async () => {
  const fetcher = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      token: 'signed-session-token',
      user: { id: 'user-1', name: 'User', hasPin: false },
    }),
  });

  await expect(loginAccount({ password: 'a secure password' }, fetcher as typeof fetch)).resolves.toEqual({
    token: 'signed-session-token',
    user: { id: 'user-1', name: 'User', hasPin: false, hasVault: false },
  });
});

test('surfaces authentication API validation errors', async () => {
  const fetcher = jest.fn().mockResolvedValue({
    ok: false,
    json: async () => ({ error: 'That wallet password is not recognised.' }),
  });

  await expect(loginAccount({
    password: 'incorrect',
  }, fetcher as typeof fetch)).rejects.toThrow('That wallet password is not recognised.');
});

test('signs in with a six-digit code scoped to a known account', async () => {
  const fetcher = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      token: 'signed-session-token',
      user: { id: 'user-1', name: 'User', hasPin: true },
    }),
  });

  await expect(loginAccount({ pin: '123456', accountId: 'account-1' }, fetcher as typeof fetch))
    .resolves.toMatchObject({ user: { hasPin: true } });
  expect(fetcher).toHaveBeenCalledWith(`${API_BASE_URL}/api/auth/login`, expect.objectContaining({
    body: JSON.stringify({ password: '', pin: '123456', accountId: 'account-1' }),
  }));
});

test('stores the six-digit code for the signed-in account', async () => {
  const fetcher = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ user: { id: 'user-1', name: 'User', hasPin: true } }),
  });

  await expect(setAccountPin('signed-session-token', '123456', fetcher as typeof fetch))
    .resolves.toEqual({
      id: 'user-1',
      name: 'User',
      hasPin: true,
      hasVault: false,
    });
  expect(fetcher).toHaveBeenCalledWith(`${API_BASE_URL}/api/auth/pin`, expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ pin: '123456' }),
  }));
});
