import 'dotenv/config';
import { wrapFetchWithPayment } from '@x402/fetch';
import { x402Client } from '@x402/core/client';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { PrivateKey } from '@hiero-ledger/sdk';

const signer = createClientHederaSigner(
  process.env.BUYER_ACCOUNT_ID,
  PrivateKey.fromString(process.env.BUYER_PRIVATE_KEY),
  { network: 'hedera:testnet' },
);
const client = new x402Client()
  .register('hedera:*', new ExactHederaScheme(signer))
  // HBAR isn't a default x402 asset; allow it, capped at 1 HBAR per payment
  .setSpendControls({ allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: '100000000' }] });
const pay = wrapFetchWithPayment(fetch, client);

const url = process.argv[2] || 'http://localhost:3000/quote';
// 1 WETH -> USDC on mainnet
const res = await pay(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    chainId: 1,
    tokenIn: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    tokenOut: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    amount: '1000000000000000000',
    swapper: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  }),
});
console.log(res.status, JSON.stringify(await res.json(), null, 2));
console.log('payment:', res.headers.get('payment-response') || res.headers.get('x-payment-response'));
