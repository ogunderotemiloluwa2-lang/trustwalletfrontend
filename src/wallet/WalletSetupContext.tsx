import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { HDNodeWallet, Wallet } from 'ethers';
import {
  deleteEncryptedKeystore,
  readEncryptedKeystore,
  readSelectedNetwork,
  readWalletAddresses,
  writeEncryptedKeystore,
  writeSelectedNetwork,
} from './keystoreStorage';
import {
  BITCOIN_RECEIVE_ADDRESS,
  createWalletSetup,
  deriveWalletAddresses,
  unlockEncryptedWallet,
  WalletAddresses,
  walletFromPhrase,
} from './walletSetup';
import { isWalletNetwork } from './chainRegistry';
import type { WalletNetwork } from './chainRegistry';
import {
  clearSessionActivity,
  clearSessionLocked,
  forgetSessionPin,
  forgetUnlock,
  forgetVaultUsesPin,
  isSessionIdle,
  markSessionActivity,
  markSessionLocked,
  markVaultUsesPin,
  readRememberedUnlock,
  readSessionLocked,
  readSessionPin,
  rememberSessionPin,
  rememberUnlock,
  vaultUsesPin,
} from './sessionUnlock';
import { readAccountSession, saveAccountSession } from '../services/authSession';
import type { AuthSession } from '../services/authApi';
import {
  fetchAccountVault,
  loginAccount,
  registerAccount,
  saveAccountVault,
  setAccountPin,
} from '../services/authApi';
import { saveWalletRecord } from '../services/walletApi';

type WalletSigner = Wallet | HDNodeWallet;
export type { WalletNetwork } from './chainRegistry';

/** Identity collected while creating the wallet; it owns the account record. */
export interface WalletOwnerIdentity {
  name: string;
}

interface WalletSetupContextValue {
  address: string | null;
  receiveAddresses: WalletAddresses | null;
  mnemonic: string | null;
  isReady: boolean;
  hasVault: boolean;
  hasPendingWallet: boolean;
  isUnlocked: boolean;
  hasSessionPin: boolean;
  network: WalletNetwork;
  storageError: string;
  createWallet: () => void;
  importWallet: (phrase: string) => string;
  completeSetup: (password: string, pin: string, identity: WalletOwnerIdentity) => Promise<void>;
  unlockWithPassword: (password: string) => Promise<void>;
  /**
   * Opens the vault with a code the server has already verified against the
   * account in MongoDB. The verified code becomes the code remembered on this
   * device, so a stale local copy can never reject a valid code.
   */
  unlockWithVerifiedPin: (pin: string) => Promise<boolean>;
  /** Replaces the code remembered on this device after a reset. */
  updateSessionPin: (pin: string) => void;
  /**
   * Checks the wallet password against the encrypted keystore on this device
   * and remembers it, so the six-digit code can open the vault afterwards. The
   * vault is left locked: the code is still required to open it.
   */
  prepareCodeUnlock: (password: string, pin?: string) => Promise<boolean>;
  lockWithSessionPin: () => boolean;
  lockWithPassword: () => void;
  discardPendingWallet: () => void;
  deleteVault: (password: string) => Promise<void>;
  selectNetwork: (network: WalletNetwork) => Promise<void>;
}

const WalletSetupContext = createContext<WalletSetupContextValue | null>(null);

/**
 * The account stores the receive addresses as a plain string map, so a vault
 * fetched from it is only usable when the map still carries the addresses the
 * wallet was created with. An empty map would otherwise overwrite the ones on
 * this device and leave the receive screen blank.
 */
const toWalletAddresses = (value: unknown): WalletAddresses | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, address]) => typeof address === 'string' && address.length > 0);
  if (entries.length === 0) return undefined;
  return Object.fromEntries(entries) as unknown as WalletAddresses;
};

export const WalletSetupProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [address, setAddress] = useState<string | null>(null);
  const [receiveAddresses, setReceiveAddresses] = useState<WalletAddresses | null>(null);
  const [mnemonic, setMnemonic] = useState<string | null>(null);
  const [pendingWallet, setPendingWallet] = useState<Wallet | null>(null);
  const [pendingAddresses, setPendingAddresses] = useState<WalletAddresses | null>(null);
  // Tracks whether the pending wallet came from a recovery phrase so the saved
  // record can report the correct source.
  const importedWalletRef = React.useRef(false);
  const [wallet, setWallet] = useState<WalletSigner | null>(null);
  const [sessionPin, setSessionPin] = useState<string | null>(() => readSessionPin());
  const [isReady, setIsReady] = useState(false);
  const [hasVault, setHasVault] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [network, setNetwork] = useState<WalletNetwork>('ethereum');
  const [storageError, setStorageError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([readEncryptedKeystore(), readSelectedNetwork(), readWalletAddresses()])
      .then(async ([keystore, savedNetwork, savedAddresses]) => {
        if (!active) return;
        // A wallet exists when this device has a vault, or when the account has
        // one stored on the server. The second case is what lets a device that
        // has never seen the wallet sign in with the code instead of being sent
        // through onboarding again.
        const session = readAccountSession();
        setHasVault(Boolean(keystore) || Boolean(session?.user.hasVault));
        if (savedAddresses) setReceiveAddresses(savedAddresses);
        if (savedNetwork && isWalletNetwork(savedNetwork)) {
          setNetwork(savedNetwork);
        }

        // A refresh inside the same tab should not force the user to sign in
        // again, so re-open the vault with the password kept for this device.
        // An explicit lock or an idle timeout keeps the wallet closed until the
        // six-digit code is entered, but the signer is still restored so that
        // code can unlock it.
        const rememberedPassword = keystore ? readRememberedUnlock() : null;
        if (!rememberedPassword) return;
        // Coming back after the idle timeout must not silently restore the
        // session, so the wallet stays locked until the code is entered again.
        if (isSessionIdle()) markSessionLocked();
        try {
          const restoredWallet = await unlockEncryptedWallet(keystore as string, rememberedPassword);
          if (!active) return;
          setWallet(restoredWallet);
          setAddress(restoredWallet.address);
          setIsUnlocked(!readSessionLocked());
          // A wallet that was created before the vault was stored on the
          // account only exists in this browser. Publishing it here is what
          // lets the same code open it on another device, so it is retried on
          // every load until the account holds a copy.
          if (session && !session.user.hasVault) {
            try {
              const user = await saveAccountVault(
                session.token,
                keystore as string,
                (savedAddresses ?? {}) as unknown as Record<string, string>
              );
              saveAccountSession({ token: session.token, user });
            } catch {
              // Retried on the next load.
            }
          }
        } catch {
          // The stored password no longer opens the vault; fall back to the
          // unlock screen instead of surfacing a storage error.
          forgetUnlock();
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setStorageError(error instanceof Error ? error.message : 'Wallet storage is unavailable.');
        }
      })
      .finally(() => {
        if (active) setIsReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const createWallet = useCallback(() => {
    const result = createWalletSetup();
    importedWalletRef.current = false;
    setPendingWallet(result.wallet);
    setPendingAddresses(result.addresses);
    setReceiveAddresses(result.addresses);
    setAddress(result.address);
    setMnemonic(result.mnemonic);
  }, []);

  const importWallet = useCallback((phrase: string) => {
    const imported = walletFromPhrase(phrase);
    const addresses = deriveWalletAddresses(phrase);
    importedWalletRef.current = true;
    setPendingWallet(imported);
    setPendingAddresses(addresses);
    setReceiveAddresses(addresses);
    setAddress(imported.address);
    setMnemonic(null);
    return imported.address;
  }, []);

  const completeSetup = useCallback(async (
    password: string,
    pin: string,
    identity: WalletOwnerIdentity
  ) => {
    if (!pendingWallet) {
      throw new Error('Create or import a wallet before setting its password.');
    }
    if (!/^\d{6}$/.test(pin)) {
      throw new Error('Choose a six-digit sign-in code.');
    }
    const ownerName = identity.name.trim();
    if (!ownerName) {
      throw new Error('Enter the name for this wallet.');
    }

    // The keystore is encrypted with the six-digit code, not the password. The
    // code is verified against the account on the server, so the same code can
    // open this wallet on any device instead of only the one that created it.
    const encryptedJson = await pendingWallet.encrypt(pin);
    if (!pendingAddresses) {
      throw new Error('Wallet receive addresses are unavailable. Re-import the recovery phrase.');
    }

    // The wallet owns the account: creating a wallet creates (or signs into)
    // the account that stores it, so there is no separate signup step. The
    // account must exist on the server, otherwise the wallet could not be
    // restored on another device.
    let session: AuthSession;
    try {
      session = await registerAccount({ password, name: ownerName });
    } catch (registerError) {
      try {
        session = await loginAccount({ password });
      } catch {
        throw new Error(
          registerError instanceof Error && registerError.message
            ? registerError.message
            : 'Could not reach the wallet service. Check your connection and try again.'
        );
      }
    }
    // Never use a cached browser token during setup: it may belong to another
    // account or be older than the server's one-hour token lifetime.
    saveAccountSession(session);

    try {
      // The code must be saved before setup completes. Otherwise the wallet
      // would appear ready here but PIN sign-in would fail on the next visit.
      const user = await setAccountPin(session.token, pin);
      saveAccountSession({ token: session.token, user });
    } catch (pinError) {
      throw new Error(
        pinError instanceof Error && pinError.message
          ? pinError.message
          : 'Could not save your six-digit code. Check your connection and try again.'
      );
    }

    try {
      await saveWalletRecord(session.token, {
        address: pendingWallet.address,
        label: `${ownerName}'s wallet`,
        ownerName,
        source: importedWalletRef.current ? 'imported' : 'created',
        network,
        addresses: pendingAddresses as unknown as Record<string, string>,
      });
    } catch (error) {
      throw new Error(
        error instanceof Error && error.message
          ? error.message
          : 'Could not save this wallet to your account. Check your connection and try again.'
      );
    }
    try {
      // The encrypted keystore is stored on the account so the same wallet
      // opens on any device the owner signs in from. It is encrypted with the
      // code, which the server only holds as a hash.
      const user = await saveAccountVault(
        session.token,
        encryptedJson,
        pendingAddresses as unknown as Record<string, string>
      );
      saveAccountSession({ token: session.token, user });
    } catch {
      // The wallet still works on this device; another device can restore it
      // from the recovery phrase instead.
    }

    await writeEncryptedKeystore(encryptedJson, pendingAddresses);
    markVaultUsesPin();
    rememberUnlock(password);
    clearSessionLocked();
    setWallet(pendingWallet);
    setReceiveAddresses(pendingAddresses);
    setAddress(pendingWallet.address);
    setPendingWallet(null);
    setPendingAddresses(null);
    setMnemonic(null);
    setSessionPin(pin);
    rememberSessionPin(pin);
    markSessionActivity();
    setHasVault(true);
    setIsUnlocked(true);
  }, [pendingWallet, pendingAddresses, network]);

  const unlockWithPassword = useCallback(async (password: string) => {
    const encryptedJson = await readEncryptedKeystore();
    if (!encryptedJson) {
      throw new Error('No encrypted wallet was found in this browser.');
    }
    const unlockedWallet = await unlockEncryptedWallet(encryptedJson, password);
    const savedAddresses = await readWalletAddresses();
    rememberUnlock(password);
    clearSessionLocked();
    markSessionActivity();
    setWallet(unlockedWallet);
    setReceiveAddresses(savedAddresses ?? {
      ethereum: unlockedWallet.address,
      bnb: unlockedWallet.address,
      bitcoin: BITCOIN_RECEIVE_ADDRESS,
      tron: '',
      solana: '',
      dogecoin: '',
      litecoin: '',
      ripple: '',
      cosmos: '',
      ethereumClassic: '',
      bitcoinCash: '',
      zcash: '',
    });
    setAddress(unlockedWallet.address);
    setIsUnlocked(true);
  }, []);

  const unlockWithVerifiedPin = useCallback(async (pin: string) => {
    // The remembered password re-opens the vault when the signer is not in
    // memory yet, for example in a new tab or after a browser restart.
    if (!wallet) {
      let encryptedJson = await readEncryptedKeystore();
      let addresses = await readWalletAddresses();
      if (!encryptedJson) {
        // This device has never seen the wallet. The encrypted keystore is
        // stored on the account, so it is fetched here and the code opens it
        // exactly as it does on the device that created the wallet.
        const session = readAccountSession();
        if (session) {
          try {
            const remote = await fetchAccountVault(session.token);
            if (remote.vault) {
              encryptedJson = remote.vault;
              addresses = toWalletAddresses(remote.addresses);
              if (addresses) {
                await writeEncryptedKeystore(remote.vault, addresses);
              }
              markVaultUsesPin();
            }
          } catch {
            // Fall through to the "no vault" result below.
          }
        }
      }
      if (!encryptedJson) return false;
      // Wallets created from now on are encrypted with the code, so the code
      // alone opens them on any device. Vaults created before that change are
      // still encrypted with the password, so both keys are tried.
      const rememberedPassword = readRememberedUnlock();
      const previousPin = readSessionPin();
      const candidates = vaultUsesPin()
        ? [pin, previousPin, rememberedPassword]
        : [rememberedPassword, pin, previousPin];
      let restoredWallet: WalletSigner | null = null;
      let openedWithPin = false;
      for (const candidate of Array.from(new Set(candidates))) {
        if (!candidate) continue;
        try {
          restoredWallet = await unlockEncryptedWallet(encryptedJson, candidate);
          openedWithPin = candidate === pin;
          break;
        } catch {
          // Try the next key.
        }
      }
      if (!restoredWallet) {
        // Neither key opens the vault; the owner has to sign in again with the
        // wallet password.
        forgetUnlock();
        return false;
      }
      if (!openedWithPin) {
        // The vault was still locked with the password. Re-encrypting it with
        // the code upgrades this device so the code alone opens the wallet.
        try {
          if (addresses) {
            const reEncrypted = await restoredWallet.encrypt(pin);
            await writeEncryptedKeystore(reEncrypted, addresses);
            markVaultUsesPin();
            // The account copy is replaced as well, so every other device gets
            // a vault the code alone can open instead of the old password one.
            const session = readAccountSession();
            if (session) {
              const user = await saveAccountVault(
                session.token,
                reEncrypted,
                addresses as unknown as Record<string, string>
              );
              saveAccountSession({ token: session.token, user });
            }
          }
        } catch {
          // The password still opens the vault, so a failed upgrade is harmless.
        }
      }
      setWallet(restoredWallet);
      setAddress(restoredWallet.address);
      setReceiveAddresses(addresses ?? null);
      setHasVault(true);
    }
    // Keep the new account code only after the encrypted wallet has actually
    // opened. A valid account code can differ from the key on an older vault;
    // replacing the prior code before trying it would make that vault harder
    // to recover during the next sign-in or code reset.
    setSessionPin(pin);
    rememberSessionPin(pin);
    // Opening the wallet on this device also publishes the vault to the
    // account, so the same code opens it on a device that has never seen it.
    // Without this, an account created before the vault was stored on the
    // server would only ever work on the device that created it.
    const session = readAccountSession();
    if (session && !session.user.hasVault) {
      try {
        const currentVault = await readEncryptedKeystore();
        if (currentVault) {
          const currentAddresses = await readWalletAddresses();
          const user = await saveAccountVault(
            session.token,
            currentVault,
            (currentAddresses ?? {}) as unknown as Record<string, string>
          );
          saveAccountSession({ token: session.token, user });
        }
      } catch {
        // The wallet still opens here; the account copy is retried on the next
        // unlock.
      }
    }
    clearSessionLocked();
    markSessionActivity();
    setIsUnlocked(true);
    return true;
  }, [wallet]);

  const updateSessionPin = useCallback((pin: string) => {
    setSessionPin(pin);
    rememberSessionPin(pin);
  }, []);

  const prepareCodeUnlock = useCallback(async (password: string, pin?: string) => {
    const encryptedJson = await readEncryptedKeystore();
    if (!encryptedJson) {
      // This device has never seen the wallet. When the account holds a vault,
      // the six-digit code opens it on the passcode screen, so the sign-in can
      // continue instead of dropping the owner back into wallet setup.
      const session = readAccountSession();
      if (!session?.user.hasVault) return false;
      // The password is remembered so a vault that is still encrypted with it
      // can be opened on the passcode screen, and re-encrypted with the code.
      rememberUnlock(password);
      setHasVault(true);
      if (pin) {
        const remote = await fetchAccountVault(session.token);
        if (!remote.vault) {
          throw new Error('No encrypted wallet backup was found. Restore this wallet with its recovery phrase.');
        }

        let unlockedWallet: WalletSigner;
        try {
          unlockedWallet = await unlockEncryptedWallet(remote.vault, pin);
        } catch {
          try {
            unlockedWallet = await unlockEncryptedWallet(remote.vault, password);
          } catch {
            throw new Error('The saved wallet could not be opened with that code or password. Restore it with the recovery phrase.');
          }
          const reEncrypted = await unlockedWallet.encrypt(pin);
          const addresses = toWalletAddresses(remote.addresses);
          if (!addresses) {
            throw new Error('Wallet addresses are missing from the account backup. Restore with the recovery phrase.');
          }
          await writeEncryptedKeystore(reEncrypted, addresses);
          markVaultUsesPin();
          const user = await saveAccountVault(session.token, reEncrypted, remote.addresses);
          saveAccountSession({ token: session.token, user });
        }

        const addresses = toWalletAddresses(remote.addresses);
        if (!addresses) {
          throw new Error('Wallet addresses are missing from the account backup. Restore with the recovery phrase.');
        }
        await writeEncryptedKeystore(remote.vault, addresses);
        markVaultUsesPin();
      }
      return true;
    }
    let unlockedWallet: WalletSigner;
    try {
      // Proving the password against the keystore is what makes the code usable
      // later: the vault is still encrypted with it, so the code alone cannot
      // open the wallet without this remembered key.
      unlockedWallet = await unlockEncryptedWallet(encryptedJson, password);
    } catch {
      const previousPin = readSessionPin();
      if (!previousPin || previousPin === pin) return false;
      try {
        unlockedWallet = await unlockEncryptedWallet(encryptedJson, previousPin);
      } catch {
        return false;
      }
    }
    rememberUnlock(password);
    // Vaults created before the code became the keystore key are still locked
    // with the password, and a code reset on another device leaves this vault
    // on the old code. Re-encrypting here upgrades the device so the code alone
    // opens the wallet from now on.
    let currentVault = encryptedJson;
    if (pin) {
      let alreadyOpensWithPin = false;
      if (vaultUsesPin()) {
        try {
          await unlockEncryptedWallet(encryptedJson, pin);
          alreadyOpensWithPin = true;
        } catch {
          // The vault is on a different code, so it is re-encrypted below.
        }
      }
      if (!alreadyOpensWithPin) {
        const addresses = await readWalletAddresses();
        if (!addresses) return false;
        const reEncrypted = await unlockedWallet.encrypt(pin);
        await writeEncryptedKeystore(reEncrypted, addresses);
        markVaultUsesPin();
        currentVault = reEncrypted;
      }
    }
    // Publishing the vault to the account is what lets the same code open this
    // wallet on another device. It is encrypted with the code, which the server
    // only holds as a hash.
    const session = readAccountSession();
    if (session) {
      try {
        const addresses = await readWalletAddresses();
        const user = await saveAccountVault(
          session.token,
          currentVault,
          (addresses ?? {}) as unknown as Record<string, string>
        );
        saveAccountSession({ token: session.token, user });
      } catch {
        // The wallet still works on this device; another device can restore it
        // from the recovery phrase instead.
      }
    }
    return true;
  }, []);

  const lockWithSessionPin = useCallback(() => {
    if (!sessionPin) return false;
    // An explicit lock must survive a refresh, so remember that the user locked
    // the wallet even though the password stays available for the code unlock.
    markSessionLocked();
    setIsUnlocked(false);
    return true;
  }, [sessionPin]);

  const lockWithPassword = useCallback(() => {
    forgetUnlock();
    forgetSessionPin();
    clearSessionActivity();
    markSessionLocked();
    setWallet(null);
    setAddress(null);
    setReceiveAddresses(null);
    setIsUnlocked(false);
    setSessionPin(null);
  }, []);

  const discardPendingWallet = useCallback(() => {
    setPendingWallet(null);
    setPendingAddresses(null);
    setReceiveAddresses(null);
    setMnemonic(null);
    setAddress(null);
  }, []);

  const deleteVault = useCallback(async (password: string) => {
    const encryptedJson = await readEncryptedKeystore();
    if (!encryptedJson) throw new Error('No encrypted wallet was found.');
    await unlockEncryptedWallet(encryptedJson, password);
    await deleteEncryptedKeystore();
    forgetUnlock();
    forgetSessionPin();
    forgetVaultUsesPin();
    clearSessionActivity();
    clearSessionLocked();
    setWallet(null);
    setPendingWallet(null);
    setPendingAddresses(null);
    setAddress(null);
    setReceiveAddresses(null);
    setMnemonic(null);
    setSessionPin(null);
    setIsUnlocked(false);
    setHasVault(false);
  }, []);

  const selectNetwork = useCallback(async (selected: WalletNetwork) => {
    await writeSelectedNetwork(selected);
    setNetwork(selected);
  }, []);

  const value = useMemo(
    () => ({
      address,
      receiveAddresses,
      mnemonic,
      isReady,
      hasVault,
      hasPendingWallet: Boolean(pendingWallet),
      isUnlocked,
      hasSessionPin: Boolean(sessionPin),
      network,
      storageError,
      createWallet,
      importWallet,
      completeSetup,
      unlockWithPassword,
      unlockWithVerifiedPin,
      updateSessionPin,
      prepareCodeUnlock,
      lockWithSessionPin,
      lockWithPassword,
      discardPendingWallet,
      deleteVault,
      selectNetwork,
    }),
    [
      address, receiveAddresses, mnemonic, isReady, hasVault, pendingWallet, isUnlocked, sessionPin, network, storageError,
      createWallet, importWallet, completeSetup, unlockWithPassword,
      unlockWithVerifiedPin, updateSessionPin, prepareCodeUnlock, lockWithSessionPin, lockWithPassword,
      discardPendingWallet, deleteVault, selectNetwork,
    ]
  );

  return <WalletSetupContext.Provider value={value}>{children}</WalletSetupContext.Provider>;
};

export const useWalletSetup = (): WalletSetupContextValue => {
  const context = useContext(WalletSetupContext);
  if (!context) throw new Error('useWalletSetup must be used within WalletSetupProvider.');
  return context;
};
