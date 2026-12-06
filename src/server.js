import 'dotenv/config';
import express from 'express';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { ExactHederaScheme } from '@x402/hedera/exact/server';
import { getQuote } from './uniswap.js';
import { initLedger, record } from './ledger.js';
import { issue, claimRefund } from './guarantee.js';
import { refreshCard, currentPrice, ENS_NAME, pricing } from './ens.js';
import { buySnapshot, latestMarket, pairFor } from './oracle.js';
import { Agent, setGlobalDispatcher } from 'undici';

// some links take >10s to connect to the facilitator
setGlobalDispatcher(new Agent({ connect: { timeout: 30_000 } }));

const NETWORK = 'hedera:testnet';
const FACILITATOR = process.env.FACILITATOR_URL || 'https://api.testnet.blocky402.com';
const PAY_TO = process.env.HEDERA_ACCOUNT_ID;
const priceHbar = currentPrice;
const tinybars = (hbar) => String(Math.round(hbar * 1e8));

const resourceServer = new x402ResourceServer(new HTTPFacilitatorClient({ url: FACILITATOR }))
  .register(NETWORK, new ExactHederaScheme());

resourceServer.onAfterSettle(async ({ result, requirements, transportContext }) => {
  console.log('sale settled', result.transaction, result.payer);
  // the sale and its quote commitment go in one HCS message, so every guarantee is tied to a settled payment
  let guarantee = null;
  try { guarantee = JSON.parse(transportContext.responseBody.toString()).guarantee ?? null; } catch { /* no body */ }
  // don't hold the buyer's response on the HCS write
  record('sale', Number(result.amount ?? requirements.amount) / 1e8, result.transaction, { payer: result.payer, ...guarantee })
    .then(refreshSoon)
    .catch((e) => console.error('ledger write failed', result.transaction, e.message));
  // only a settled sale buys market data, so replayed or failed payments can't make Tare spend
  const pair = pairFor(transportContext.request?.adapter?.getBody?.());
  if (pair) buySnapshot(pair, guarantee?.quoteId).then(refreshSoon).catch((e) => console.error('oracle7 purchase failed', e.message));
});

const app = express();
app.use(express.json());

app.use(express.static('public', { extensions: ['html'] })); // /ledger -> ledger.html
app.get('/info', (_req, res) => res.json({ name: 'tare', ens: ENS_NAME, network: NETWORK, payTo: PAY_TO, priceHbar: priceHbar(), pricing }));

app.use(paymentMiddleware({
  'POST /quote': {
    accepts: [{
      scheme: 'exact',
      network: NETWORK,
      payTo: PAY_TO,
      price: () => ({ asset: '0.0.0', amount: tinybars(priceHbar()) }),
      maxTimeoutSeconds: 180,
    }],
    description: 'Uniswap pre-trade quote: price impact, min output, swap calldata',
    mimeType: 'application/json',
  },
}, resourceServer));

app.post('/quote', async (req, res) => {
  const { tokenIn, tokenOut, amount, swapper } = req.body ?? {};
  if (!tokenIn || !tokenOut || !amount || !/^0x[0-9a-fA-F]{40}$/.test(swapper ?? '')) {
    return res.status(400).json({ error: 'tokenIn, tokenOut, amount and swapper (0x address) are required' });
  }
  try {
    const q = await getQuote(req.body);
    res.json({ ...q, market: latestMarket(pairFor(req.body)), guarantee: issue(req.body, q) });
  } catch (e) {
    res.status(e.status && e.status < 500 ? 400 : 502).json({ error: e.message });
  }
});

// free: refund if a swap of our exact calldata mined by expiryBlock filled below promisedMinOut
app.post('/claim-refund', async (req, res) => {
  try {
    const r = await claimRefund(req.body ?? {});
    if (r.refunded) refreshSoon();
    res.status(r.refunded ? 200 : 422).json(r);
  } catch (e) {
    console.error('claim failed', e);
    res.status(502).json({ refunded: false, reason: e.message });
  }
});

// the mirror node lags HCS by a few seconds
const refreshSoon = () => setTimeout(refreshCard, 15_000);

const topic = await initLedger();
refreshCard();
setInterval(refreshCard, 10 * 60_000);
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`tare on :${port}, payTo ${PAY_TO}, ledger ${topic}`));

// Render free tier sleeps after 15 min without inbound traffic; ping our public URL to stay awake
if (process.env.RENDER_EXTERNAL_URL) {
  setInterval(() => fetch(process.env.RENDER_EXTERNAL_URL).catch(() => {}), 10 * 60_000);
}
