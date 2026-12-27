import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { fetchWithRetry } from './fetchWithRetry';

export const SUPPORTED_CURRENCIES = [
  { code: 'USD', symbol: '$', name: 'US Dollar' },
  { code: 'EUR', symbol: '€', name: 'Euro' },
  { code: 'GBP', symbol: '£', name: 'British Pound' },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar' },
  { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar' },
  { code: 'JPY', symbol: '¥', name: 'Japanese Yen' },
  { code: 'CNY', symbol: '¥', name: 'Chinese Yuan' },
  { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar' },
  { code: 'IDR', symbol: 'Rp', name: 'Indonesian Rupiah' },
  { code: 'CHF', symbol: 'Fr', name: 'Swiss Franc' },
];

const FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  AUD: 1.54,
  CAD: 1.38,
  JPY: 153.5,
  CNY: 7.24,
  SGD: 1.34,
  IDR: 15850,
  CHF: 0.88,
};

interface CurrencyContextType {
  selectedCurrency: string;
  setCurrency: (code: string) => void;
  rates: Record<string, number>;
  convert: (amount: number, from?: string) => number;
  formatPrice: (amount: number, from?: string) => string;
  isLoading: boolean;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [selectedCurrency, setSelectedCurrency] = useState(() => {
    try {
      return localStorage.getItem('preferred_currency') || 'USD';
    } catch {
      return 'USD';
    }
  });
  const [rates, setRates] = useState<Record<string, number>>(FALLBACK_RATES);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const fetchRates = async (force = false) => {
      try {
        const cached = localStorage.getItem('currency_rates_cache');
        if (cached && !force) {
          const parsed = JSON.parse(cached);
          if (
            parsed?.rates &&
            typeof parsed.timestamp === 'number' &&
            Date.now() - parsed.timestamp < 24 * 60 * 60 * 1000
          ) {
            if (!cancelled) {
              setRates({ ...FALLBACK_RATES, ...parsed.rates });
              setIsLoading(false);
            }
            return;
          }
        }
      } catch {
        // Ignore storage parse errors
      }

      setIsLoading(true);
      // Fetch cached server-side rates first (keeps CURRENCY_API_KEY strictly off the client bundle)
      const endpoints = [
        '/api/currency-rates',
        'https://open.er-api.com/v6/latest/USD',
        'https://api.frankfurter.app/latest?from=USD',
      ];

      for (const url of endpoints) {
        try {
          const response = await fetchWithRetry(url, {
            retries: url.startsWith('/api/') ? 2 : 0,
            baseDelayMs: 1000,
            timeoutMs: 4500,
          });

          if (!response.ok) continue;
          const data = await response.json();
          const fetchedRates = data?.conversion_rates || data?.rates;

          if (fetchedRates && typeof fetchedRates === 'object') {
            const merged = { ...FALLBACK_RATES, ...fetchedRates, USD: 1 };
            if (!cancelled) {
              setRates(merged);
            }
            try {
              localStorage.setItem(
                'currency_rates_cache',
                JSON.stringify({
                  rates: merged,
                  timestamp: Date.now(),
                })
              );
            } catch {
              // Ignore storage quota errors
            }
            break;
          }
        } catch {
          // Try next endpoint or fall back silently to FALLBACK_RATES
        }
      }

      if (!cancelled) {
        setIsLoading(false);
      }
    };

    void fetchRates();

    return () => {
      cancelled = true;
    };
  }, []);

  const setCurrency = (code: string) => {
    setSelectedCurrency(code);
    try {
      localStorage.setItem('preferred_currency', code);
    } catch {
      // Ignore storage errors
    }
  };

  const convert = (amount: number, from: string = 'USD') => {
    if (from === selectedCurrency) return amount;
    const fromRate = rates[from] || FALLBACK_RATES[from] || 1;
    const targetRate = rates[selectedCurrency] || FALLBACK_RATES[selectedCurrency] || 1;
    const amountInUSD = from === 'USD' ? amount : amount / fromRate;
    return amountInUSD * targetRate;
  };

  const formatPrice = (amount: number, from: string = 'USD') => {
    const converted = convert(amount, from);
    const currencyInfo = SUPPORTED_CURRENCIES.find((c) => c.code === selectedCurrency);
    const symbol = currencyInfo?.symbol || '$';

    return `${symbol}${converted.toLocaleString(undefined, {
      minimumFractionDigits: selectedCurrency === 'IDR' ? 0 : 2,
      maximumFractionDigits: selectedCurrency === 'IDR' ? 0 : 2,
    })}`;
  };

  return (
    <CurrencyContext.Provider
      value={{ selectedCurrency, setCurrency, rates, convert, formatPrice, isLoading }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const context = useContext(CurrencyContext);
  if (context === undefined) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return context;
}
