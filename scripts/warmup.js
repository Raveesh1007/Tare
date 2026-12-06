// Buys N real ETH quotes from the live server with the test buyer, so Tare's per-sale oracle7 cost shows up in its
// price. Every sale here is from TEST BUYER 0.0.11745388 and is not outside revenue.
//
//   node scripts/warmup.js [count] [url]
import 'dotenv/config';
import { Agent, setGlobalDispatcher } from 'undici';
import { wrapFetchWithPayment } from '@x402/fetch';
import { x402Client } from '@x402/core/client';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { PrivateKey } from '@hiero-ledger/sdk';

setGlobalDispatcher(new Agent({ connect: { timeout: 30_000 } }));
const N = Number(process.argv[2] || 30);
const BASE = (process.argv[3] || 'https://tare-djha.onrender.com').replace(/\/$/, '');
const pay = wrapFetchWithPayment(fetch, new x402Client()
  .register('hedera:*', new ExactHederaScheme(createClientHederaSigner(process.env.BUYER_ACCOUNT_ID, PrivateKey.fromString(process.env.BUYER_PRIVATE_KEY), { network: 'hedera:testnet' })))
  // cap each payment at 0.05 HBAR: the price may rise during the run, but never by 5x
  .setSpendControls({ allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: '5000000' }] }));

// 0.01 WETH -> USDC on mainnet routing: an ETH pair, so each settled sale makes Tare buy an oracle7 snapshot
const body = JSON.stringify({ chainId: 1, tokenIn: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', tokenOut: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', amount: '10000000000000000', swapper: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' });
const price = async () => (await (await fetch(`${BASE}/info`)).json()).priceHbar;

let ok = 0;
for (let i = 1; i <= N; i++) {
  const before = await price();
  try {
    const res = await pay(`${BASE}/quote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    const out = await res.json().catch(() => ({}));
    const receipt = res.headers.get('payment-response');
    const tx = receipt ? JSON.parse(Buffer.from(receipt, 'base64').toString()).transaction : '-';
    if (res.ok) ok++;
    console.log(`${i}/${N} ${res.status} price ${before} market ${out.market ? `ETH ${out.market.price} vol ${out.market.volatility1hAnnualised}` : 'none'} tx ${tx}`);
  } catch (e) {
    console.log(`${i}/${N} failed: ${e.message}`);
  }
}
console.log(`done: ${ok}/${N} quotes sold, server price now ${await price()} HBAR`);
process.exit(0);
