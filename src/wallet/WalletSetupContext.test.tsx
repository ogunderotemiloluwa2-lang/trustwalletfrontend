import React, { useEffect, useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useWalletSetup, WalletSetupProvider } from './WalletSetupContext';

const TEST_PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
jest.setTimeout(60_000);

jest.mock('../services/authApi', () => ({
  fetchAccountVault: jest.fn(),
  loginAccount: jest.fn(),
  registerAccount: jest.fn().mockResolvedValue({
    token: 'fresh-setup-token',
    user: { id: 'test-account', name: 'Owner', hasPin: false, hasVault: false },
  }),
  saveAccountVault: jest.fn(),
  setAccountPin: jest.fn().mockRejectedValue(new Error('PIN service unavailable.')),
}));

jest.mock('../services/walletApi', () => ({
  saveWalletRecord: jest.fn(),
}));

const { registerAccount, setAccountPin } = jest.requireMock('../services/authApi');

const SetupHarness: React.FC = () => {
  const { importWallet, completeSetup, hasPendingWallet, isUnlocked } = useWalletSetup();
  const [error, setError] = useState('');

  useEffect(() => {
    importWallet(TEST_PHRASE);
  }, [importWallet]);

  return (
    <>
      <button onClick={() => completeSetup('wallet-password', '123456', { name: 'Owner' })
        .catch((setupError: unknown) => setError(
          setupError instanceof Error ? setupError.message : 'Setup failed.'
        ))}>
        Complete setup
      </button>
      <p>{hasPendingWallet ? 'Wallet setup pending' : 'No pending wallet'}</p>
      <p>{isUnlocked ? 'Wallet unlocked' : 'Wallet locked'}</p>
      <p role="alert">{error}</p>
    </>
  );
};

test('uses a fresh account session instead of a stale saved token during setup', async () => {
  registerAccount.mockResolvedValue({
    token: 'fresh-setup-token',
    user: { id: 'test-account', name: 'Owner', hasPin: false, hasVault: false },
  });
  window.localStorage.setItem('account-session', JSON.stringify({
    token: 'expired-or-other-account-token',
    user: { id: 'test-account', name: 'Owner', hasPin: false, hasVault: false },
  }));
  setAccountPin.mockRejectedValue(new Error('PIN service unavailable.'));
  render(
    <WalletSetupProvider>
      <SetupHarness />
    </WalletSetupProvider>
  );

  await waitFor(() => {
    expect(screen.getByText('Wallet setup pending')).toBeInTheDocument();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Complete setup' }));

  await waitFor(
    () => expect(screen.getByRole('alert')).toHaveTextContent('PIN service unavailable.'),
    { timeout: 15_000 }
  );
  expect(registerAccount).toHaveBeenCalledWith({
    password: 'wallet-password',
    name: 'Owner',
  });
  expect(setAccountPin).toHaveBeenCalledWith('fresh-setup-token', '123456');
  expect(screen.getByText('Wallet setup pending')).toBeInTheDocument();
  expect(screen.getByText('Wallet locked')).toBeInTheDocument();
  window.localStorage.removeItem('account-session');
});
