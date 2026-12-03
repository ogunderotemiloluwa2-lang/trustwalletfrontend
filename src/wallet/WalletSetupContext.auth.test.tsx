import React, { useEffect, useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WalletSetupProvider, useWalletSetup } from './WalletSetupContext';

jest.mock('../services/authApi', () => ({
  fetchAccountVault: jest.fn(),
  saveAccountVault: jest.fn().mockResolvedValue({
    id: 'account-1',
    name: 'Owner',
    hasPin: true,
    hasVault: true,
  }),
  setAccountPin: jest.fn(),
  loginAccount: jest.fn(),
  registerAccount: jest.fn(),
}));

jest.mock('../services/authSession', () => ({
  readAccountSession: jest.fn(() => ({
    token: 'token-1',
    user: { id: 'account-1', name: 'Owner', hasPin: true, hasVault: true },
  })),
  saveAccountSession: jest.fn(),
}));

jest.mock('./keystoreStorage', () => ({
  readEncryptedKeystore: jest.fn().mockResolvedValue('encrypted-vault'),
  readWalletAddresses: jest.fn().mockResolvedValue({ ethereum: '0x123' }),
  readSelectedNetwork: jest.fn().mockResolvedValue(undefined),
  writeEncryptedKeystore: jest.fn().mockResolvedValue(undefined),
  writeSelectedNetwork: jest.fn(),
  deleteEncryptedKeystore: jest.fn(),
}));

jest.mock('./walletSetup', () => ({
  BITCOIN_RECEIVE_ADDRESS: '',
  createWalletSetup: jest.fn(),
  deriveWalletAddresses: jest.fn(),
  unlockEncryptedWallet: jest.fn(),
  walletFromPhrase: jest.fn(),
}));

const { unlockEncryptedWallet } = jest.requireMock('./walletSetup');
const { readEncryptedKeystore, readWalletAddresses } = jest.requireMock('./keystoreStorage');

const UnlockHarness: React.FC = () => {
  const { unlockWithVerifiedPin } = useWalletSetup();
  const [result, setResult] = useState('');

  useEffect(() => {
    unlockWithVerifiedPin('654321').then((opened) => setResult(String(opened)));
  }, [unlockWithVerifiedPin]);

  return <p>{result}</p>;
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('wallet-session-pin', '123456');
  readEncryptedKeystore.mockResolvedValue('encrypted-vault');
  readWalletAddresses.mockResolvedValue({ ethereum: '0x123' });
  unlockEncryptedWallet.mockReset();
});

test('preserves the prior code if the account code cannot open the encrypted wallet', async () => {
  unlockEncryptedWallet.mockRejectedValue(new Error('Invalid wallet key'));

  render(
    <WalletSetupProvider>
      <UnlockHarness />
    </WalletSetupProvider>
  );

  await waitFor(() => expect(screen.getByText('false')).toBeInTheDocument());
  expect(readEncryptedKeystore).toHaveBeenCalled();
  expect(window.localStorage.getItem('wallet-session-pin')).toBe('123456');
  expect(unlockEncryptedWallet.mock.calls.map(([, key]: [string, string]) => key)).toContain('123456');
});

test('rekeys a wallet with its prior code and remembers the new account code after unlock', async () => {
  const signer = { address: '0x123', encrypt: jest.fn().mockResolvedValue('re-encrypted-vault') };
  unlockEncryptedWallet.mockImplementation((_vault: string, key: string) => {
    if (key === '123456') return Promise.resolve(signer);
    return Promise.reject(new Error('Invalid wallet key'));
  });

  render(
    <WalletSetupProvider>
      <UnlockHarness />
    </WalletSetupProvider>
  );

  await waitFor(() => expect(screen.getByText('true')).toBeInTheDocument());
  expect(signer.encrypt).toHaveBeenCalledWith('654321');
  expect(window.localStorage.getItem('wallet-session-pin')).toBe('654321');
});
