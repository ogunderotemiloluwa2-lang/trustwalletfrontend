import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AccountAuth from './AccountAuth';

const mockNavigate = jest.fn();
const mockPrepareCodeUnlock = jest.fn();
const mockUnlockWithVerifiedPin = jest.fn();
const mockSaveAccountSession = jest.fn();
const mockLoginAccount = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({
    state: {
      upgradePin: '123456',
      notice: 'Enter your wallet password once on this device.',
    },
  }),
}));

jest.mock('../services/authApi', () => ({
  loginAccount: (...args: unknown[]) => mockLoginAccount(...args),
}));

jest.mock('../services/authSession', () => ({
  saveAccountSession: (...args: unknown[]) => mockSaveAccountSession(...args),
}));

jest.mock('../wallet/WalletSetupContext', () => ({
  useWalletSetup: () => ({
    hasVault: true,
    prepareCodeUnlock: mockPrepareCodeUnlock,
    unlockWithVerifiedPin: mockUnlockWithVerifiedPin,
  }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockLoginAccount
    .mockResolvedValueOnce({
      token: 'password-session',
      user: { id: 'account-1', name: 'Owner', hasPin: true, hasVault: true },
    })
    .mockResolvedValueOnce({
      token: 'verified-pin-session',
      user: { id: 'account-1', name: 'Owner', hasPin: true, hasVault: true },
    });
  mockPrepareCodeUnlock.mockResolvedValue(true);
  mockUnlockWithVerifiedPin.mockResolvedValue(true);
});

test('finishes the verified PIN recovery detour and opens the portfolio', async () => {
  render(<AccountAuth />);

  fireEvent.change(screen.getByLabelText('Wallet password'), {
    target: { value: 'correct horse battery staple' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  await waitFor(() => {
    expect(mockNavigate).toHaveBeenCalledWith('/portfolio', { replace: true });
  });
  expect(mockLoginAccount).toHaveBeenNthCalledWith(1, {
    password: 'correct horse battery staple',
  });
  expect(mockLoginAccount).toHaveBeenNthCalledWith(2, {
    pin: '123456',
    accountId: 'account-1',
  });
  expect(mockPrepareCodeUnlock).toHaveBeenCalledWith('correct horse battery staple', '123456');
  expect(mockUnlockWithVerifiedPin).toHaveBeenCalledWith('123456');
});

test('shows an error instead of returning to the PIN screen if no vault opens', async () => {
  mockPrepareCodeUnlock.mockRejectedValue(
    new Error('No encrypted wallet backup was found. Restore this wallet with its recovery phrase.')
  );
  render(<AccountAuth />);

  fireEvent.change(screen.getByLabelText('Wallet password'), {
    target: { value: 'correct horse battery staple' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByText(/No encrypted wallet backup was found/i)).toBeInTheDocument();
  expect(mockNavigate).not.toHaveBeenCalledWith('/passcode', { replace: true });
});
