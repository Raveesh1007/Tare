import 'dotenv/config';
import express from 'express';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { ExactHederaScheme } from '@x402/hedera/exact/server';
import { getQuote } from './uniswap.js';
import { initLedger, record } from './ledger.js';
import { Agent, setGlobalDispatcher } from 'undici';

// some links take >10s to connect to the facilitator
setGlobalDispatcher(new Agent({ connect: { timeout: 30_000 } }));

const NETWORK = 'hedera:testnet';
const FACILITATOR = process.env.FACILITATOR_URL || 'https://api.testnet.blocky402.com';
const PAY_TO = process.env.HEDERA_ACCOUNT_ID;
const priceHbar = () => Number(process.env.PRICE_HBAR || 0.05);
const tinybars = (hbar) => String(Math.round(hbar * 1e8));

const resourceServer = new x402ResourceServer(new HTTPFacilitatorClient({ url: FACILITATOR }))
  .register(NETWORK, new ExactHederaScheme());

resourceServer.onAfterSettle(async ({ result, requirements }) => {
  console.log('sale settled', result.transaction, result.payer);
  // don't hold the buyer's response on the HCS write
  record('sale', Number(result.amount ?? requirements.amount) / 1e8, result.transaction, { payer: result.payer })
    .catch((e) => console.error('ledger write failed', result.transaction, e.message));
});

const app = express();
app.use(express.json());

app.get('/', (_req, res) => res.json({ name: 'tare', network: NETWORK, payTo: PAY_TO, priceHbar: priceHbar() }));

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
    res.json(await getQuote(req.body));
  } catch (e) {
    res.status(e.status && e.status < 500 ? 400 : 502).json({ error: e.message });
  }
});

const topic = await initLedger();
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`tare on :${port}, payTo ${PAY_TO}, ledger ${topic}`));

// Render free tier sleeps after 15 min without inbound traffic; ping our public URL to stay awake
if (process.env.RENDER_EXTERNAL_URL) {
  setInterval(() => fetch(process.env.RENDER_EXTERNAL_URL).catch(() => {}), 10 * 60_000);
}
