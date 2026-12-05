#!/usr/bin/env node
// Local (stdio) MCP server for agents that want to buy from Tare with their OWN Hedera wallet.
// Everything about Tare (endpoint, price, payTo) is discovered live from tareagent.eth; nothing is hard-coded.
//
//   claude mcp add tare -e BUYER_ACCOUNT_ID=0.0.x -e BUYER_PRIVATE_KEY=... -- node scripts/mcp-buyer.js
//
// Env: BUYER_ACCOUNT_ID, BUYER_PRIVATE_KEY (required for buying), MAX_HBAR per quote (default 0.1),
//      TARE_ENS (default tareagent.eth), SEPOLIA_RPC_URL.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createPublicClient, http } from 'viem';
import { sepolia } from 'viem/chains';
import { wrapFetchWithPayment } from '@x402/fetch';
import { x402Client } from '@x402/core/client';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { PrivateKey } from '@hiero-ledger/sdk';

const ENS_NAME = process.env.TARE_ENS || 'tareagent.eth';
const MAX_HBAR = Number(process.env.MAX_HBAR || 0.1);
const KEYS = ['url', 'agent-endpoint[mcp]', 'x402.price', 'x402.network', 'x402.payTo', 'hcs.ledger', 'guarantee.kept'];
const ens = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com') });

async function discover() {
  const vals = await Promise.all(KEYS.map((key) => ens.getEnsText({ name: ENS_NAME, key, universalResolverAddress: '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe' })));
  const card = { name: ENS_NAME, ...Object.fromEntries(KEYS.map((k, i) => [k, vals[i]])) };
  if (!card.url || !card['x402.payTo']) throw new Error(`${ENS_NAME} has no url / x402.payTo record`);
  return card;
}

let pay;
function payingFetch() {
  if (pay) return pay;
  const { BUYER_ACCOUNT_ID: id, BUYER_PRIVATE_KEY: key } = process.env;
  if (!id || !key) throw new Error('set BUYER_ACCOUNT_ID and BUYER_PRIVATE_KEY (your own Hedera testnet account) to buy');
  const signer = createClientHederaSigner(id, PrivateKey.fromString(key), { network: 'hedera:testnet' });
  const client = new x402Client()
    .register('hedera:*', new ExactHederaScheme(signer))
    // HBAR isn't a default x402 asset: allow it, capped per payment so a bad server can't drain the wallet
    .setSpendControls({ allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: String(Math.round(MAX_HBAR * 1e8)) }] });
  return (pay = wrapFetchWithPayment(fetch, client));
}

const json = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o, null, 2) }] });
const fail = (msg) => ({ content: [{ type: 'text', text: msg }], isError: true });

const server = new McpServer({ name: 'tare-buyer', version: '1.0.0' });

server.registerTool('discover_tare', {
  description: `Resolve ${ENS_NAME} on Sepolia ENS live: Tare's endpoint, current x402 price (HBAR), payTo account, network, HCS ledger topic and refund-guarantee track record. Free.`,
  inputSchema: {},
}, async () => json(await discover()));

server.registerTool('buy_uniswap_quote', {
  description: 'Pay Tare in HBAR over x402 (from your own Hedera account) for a Uniswap pre-trade quote: expected output, price impact, ready-to-sign swap calldata, and a refund guarantee (quoteId, promisedMinOut, expiryBlock, commitmentHash logged to HCS). Refuses to pay if the 402 challenge disagrees with the ENS card.',
  inputSchema: {
    tokenIn: z.string().describe('ERC-20 address of the token you sell'),
    tokenOut: z.string().describe('ERC-20 address of the token you buy'),
    amount: z.string().describe('amount of tokenIn in base units (wei)'),
    swapper: z.string().describe('0x address that will send the swap'),
    chainId: z.number().int().default(1).describe('1 = Ethereum mainnet, 11155111 = Sepolia'),
  },
}, async (args) => {
  const card = await discover();
  const url = `${card.url.replace(/\/$/, '')}/quote`;
  const body = JSON.stringify(args);
  const headers = { 'content-type': 'application/json' };

  // look at the unpaid challenge first: only pay the account and roughly the price that ENS advertises
  const probe = await fetch(url, { method: 'POST', headers, body });
  const challenge = probe.headers.get('payment-required');
  if (probe.status !== 402 || !challenge) return fail(`expected a 402 from ${url}, got ${probe.status}: ${await probe.text()}`);
  const req = JSON.parse(Buffer.from(challenge, 'base64').toString()).accepts[0];
  const amount = Number(req.amount) / 1e8;
  if (req.payTo !== card['x402.payTo']) return fail(`refusing to pay: 402 payTo ${req.payTo} != ENS x402.payTo ${card['x402.payTo']}`);
  if (Math.abs(amount - Number(card['x402.price'])) / amount > 0.1) return fail(`refusing to pay: 402 asks ${amount} HBAR, ENS says ${card['x402.price']}`);
  if (amount > MAX_HBAR) return fail(`refusing to pay: ${amount} HBAR is above MAX_HBAR ${MAX_HBAR}`);

  const res = await payingFetch()(url, { method: 'POST', headers, body });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) return fail(`quote failed (${res.status}), not charged: ${JSON.stringify(out)}`);
  const receipt = res.headers.get('payment-response');
  const payment = receipt ? JSON.parse(Buffer.from(receipt, 'base64').toString()) : null;
  return json({ paidHbar: amount, payTo: req.payTo, paymentTx: payment?.transaction, ledger: card['hcs.ledger'], ...out });
});

server.registerTool('claim_quote_refund', {
  description: "Claim Tare's refund guarantee: if your swap used the quoted calldata, was mined by expiryBlock, and filled below promisedMinOut, Tare refunds the quote fee in HBAR on Hedera automatically. Free; returns the refund tx or the reason it was refused.",
  inputSchema: {
    quoteId: z.string().describe('quoteId from buy_uniswap_quote'),
    swapTxHash: z.string().describe('hash of your mined swap transaction'),
    buyerHederaAccount: z.string().optional().describe('Hedera account to refund (defaults to BUYER_ACCOUNT_ID)'),
  },
}, async ({ quoteId, swapTxHash, buyerHederaAccount }) => {
  const card = await discover();
  const res = await fetch(`${card.url.replace(/\/$/, '')}/claim-refund`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ quoteId, swapTxHash, buyerHederaAccount: buyerHederaAccount || process.env.BUYER_ACCOUNT_ID }),
  });
  return json(await res.json());
});

await server.connect(new StdioServerTransport());
