import { Token } from '../types';
import { formatPriceChange, formatUsd } from './marketPrices';

/**
 * Demo mode shows a fixed, clearly-labelled set of simulated holdings so the
 * app can be explored without real funds.
 *
 * It is off by default, it is never written to the account, and it never feeds
 * the real balance calculations: while it is on, the real balances are simply
 * not displayed. Turning it off restores exactly what was there before.
 */
const DEMO_MODE_KEY = 'wallet-demo-mode';

export interface DemoHolding {
  id: string;
  name: string;
  symbol: string;
  network: string;
  /** Simulated amount held. */
  amount: number;
  /** Simulated USD price. */
  priceUsd: number;
  /** Simulated 24-hour change, in percent. */
  change24h: number;
  icon: string;
  iconColor: string;
  glyphColor: string;
}

/** Fixed sample portfolio. Values are invented and never fetched. */
export const DEMO_HOLDINGS: DemoHolding[] = [
  {
    id: 'demo-bitcoin',
    name: 'Bitcoin',
    symbol: 'BTC',
    network: 'Bitcoin',
    amount: 0.4213,
    priceUsd: 68_420.55,
    change24h: 1.84,
    icon: 'bitcoin',
    iconColor: '#F7931A',
    glyphColor: '#F7931A',
  },
  {
    id: 'demo-ethereum',
    name: 'Ethereum Mainnet',
    symbol: 'ETH',
    network: 'Ethereum Mainnet',
    amount: 3.812,
    priceUsd: 3_540.12,
    change24h: -0.62,
    icon: 'ethereum',
    iconColor: '#627EEA',
    glyphColor: '#8DA0F5',
  },
  {
    id: 'demo-bnb',
    name: 'BNB Smart Chain',
    symbol: 'BNB',
    network: 'BNB Smart Chain',
    amount: 12.5,
    priceUsd: 601.44,
    change24h: 0.41,
    icon: 'bnb',
    iconColor: '#F3BA2F',
    glyphColor: '#F3BA2F',
  },
  {
    id: 'demo-solana',
    name: 'Solana',
    symbol: 'SOL',
    network: 'Solana',
    amount: 48.2,
    priceUsd: 172.35,
    change24h: 3.07,
    icon: 'solana',
    iconColor: '#9945FF',
    glyphColor: '#9945FF',
  },
  {
    id: 'demo-tron',
    name: 'TRON',
    symbol: 'TRX',
    network: 'TRON',
    amount: 1_200,
    priceUsd: 0.1284,
    change24h: -1.15,
    icon: 'tron',
    iconColor: '#EF0027',
    glyphColor: '#EF0027',
  },
  {
    id: 'demo-tether',
    name: 'Tether USD',
    symbol: 'USDT',
    network: 'Ethereum Mainnet',
    amount: 2_500,
    priceUsd: 1,
    change24h: 0.01,
    icon: 'currency_exchange',
    iconColor: '#26A17B',
    glyphColor: '#26A17B',
  },
];

/** Total simulated value of the demo portfolio, in USD. */
export const demoPortfolioValue = (): number =>
  DEMO_HOLDINGS.reduce((total, holding) => total + holding.amount * holding.priceUsd, 0);

const formatDemoAmount = (amount: number): string => {
  const [whole, fraction = ''] = amount.toString().split('.');
  const visibleFraction = fraction.slice(0, 6).replace(/0+$/, '');
  return visibleFraction ? `${whole}.${visibleFraction}` : whole;
};

/** The demo holdings rendered as portfolio rows. */
export const demoTokens = (): Token[] =>
  DEMO_HOLDINGS.map((holding) => ({
    id: holding.id,
    name: holding.name,
    symbol: holding.symbol,
    network: holding.network,
    price: formatUsd(holding.priceUsd),
    change: formatPriceChange(holding.change24h),
    changeType: holding.change24h < 0 ? 'loss' : 'gain',
    amount: `${formatDemoAmount(holding.amount)} ${holding.symbol}`,
    fiatValue: formatUsd(holding.amount * holding.priceUsd),
    icon: holding.icon,
    iconColor: holding.iconColor,
    glyphColor: holding.glyphColor,
    badge: { label: holding.symbol.slice(0, 1), color: holding.iconColor },
    isVerified: true,
  }));

/** Demo mode is off unless the owner has explicitly switched it on. */
export const readDemoMode = (): boolean => {
  try {
    return window.localStorage.getItem(DEMO_MODE_KEY) === 'on';
  } catch {
    return false;
  }
};

export const writeDemoMode = (enabled: boolean): void => {
  try {
    if (enabled) {
      window.localStorage.setItem(DEMO_MODE_KEY, 'on');
    } else {
      window.localStorage.removeItem(DEMO_MODE_KEY);
    }
  } catch {
    // A blocked storage must not break the toggle; the session still honours it.
  }
};
