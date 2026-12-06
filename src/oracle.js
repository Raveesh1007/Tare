// Tare's outside supplier: oracle7.lien.eth sells an ETH price + volatility snapshot for 0.01 HBAR per call over
// x402 on Hedera testnet. Tare buys one only after a sale has settled (an unpaid or replayed request can never make
// Tare spend), logs the payment to HCS as a cost, and serves the latest snapshot with later quotes.
import { wrapFetchWithPayment } from '@x402/fetch';
import { x402Client } from '@x402/core/client';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { PrivateKey } from '@hiero-ledger/sdk';
import { record } from './ledger.js';

export const ORACLE = 'oracle7.lien.eth';
const URL = 'https://oracle7-production.up.railway.app/quote';
const PAY_TO = '0.0.11716440'; // oracle7's payee, from its 402 challenge and the Blocky402 bazaar listing
const MAX_TINYBAR = 2_000_000; // never pay more than 0.02 HBAR for a snapshot, whatever the 402 asks
// native ETH and WETH (mainnet, Sepolia): oracle7 has no market for the other tokens we quote
const ETH = new Set(['0x0000000000000000000000000000000000000000', '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
  '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', '0xfff9976782d46cc05630d1f6ebab18b2324d6b14']);

export const pairFor = ({ tokenIn, tokenOut } = {}) => ([tokenIn, tokenOut].some((t) => ETH.has(String(t).toLowerCase())) ? 'ETH-USD' : null);

const client = new x402Client()
  .register('hedera:*', new ExactHederaScheme(createClientHederaSigner(process.env.HEDERA_ACCOUNT_ID, PrivateKey.fromString(process.env.HEDERA_PRIVATE_KEY), { network: 'hedera:testnet' })))
  .setSpendControls({ allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: String(MAX_TINYBAR) }] });

const latest = {}; // pair -> last snapshot bought
export const latestMarket = (pair) => latest[pair] ?? null;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

export async function buySnapshot(pair, quoteId) {
  let asked;
  // read the 402 before the x402 client pays it: only HBAR, only to oracle7's account
  const guarded = async (input, init) => {
    const res = await fetch(input, init);
    if (res.status === 402) {
      try { asked = JSON.parse(Buffer.from(res.headers.get('payment-required') ?? '', 'base64').toString()).accepts?.find((a) => a.network === 'hedera:testnet' && a.asset === '0.0.0'); } catch { /* unreadable */ }
      if (asked?.payTo !== PAY_TO) throw new Error(`refusing to pay ${asked?.payTo ?? 'an unreadable 402'}`);
    }
    return res;
  };
  const res = await wrapFetchWithPayment(guarded, client)(`${URL}/${pair}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`oracle7 answered ${res.status}`);
  const body = await res.json();
  const receipt = res.headers.get('payment-response');
  const tx = receipt ? JSON.parse(Buffer.from(receipt, 'base64').toString()).transaction : null;
  // third-party data: keep the numbers, never its strings
  const snap = { pair, price: num(body.price), change1hPct: num(body.change1hPct), volatility1hAnnualised: num(body.volatility1hAnnualised), source: ORACLE, asOf: new Date().toISOString(), tx };
  if (snap.price != null) latest[pair] = snap;
  if (tx) await record('cost', Number(asked.amount) / 1e8, tx, { service: ORACLE, to: PAY_TO, pair, ...(quoteId && { quoteId }) });
  return snap;
}
