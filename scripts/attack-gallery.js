// Live adversarial run against a deployed Tare: 7 attacks, real HBAR payments on Hedera testnet and real
// Uniswap swaps on Sepolia. Writes docs/ATTACKS.md with every response, tx link and HCS sequence number.
//
//   node scripts/attack-gallery.js [baseUrl]
//
// Env: BUYER_ACCOUNT_ID / BUYER_PRIVATE_KEY (pays for quotes, receives refunds), HEDERA_PRIVATE_KEY (its EVM
// address sends the Sepolia swaps), UNISWAP_API_KEY (price-moving swaps), HCS_TOPIC_ID.
import 'dotenv/config';
import { Agent, setGlobalDispatcher } from 'undici';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, parseAbiItem, decodeEventLog, getAddress, formatUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { wrapFetchWithPayment } from '@x402/fetch';
import { x402Client } from '@x402/core/client';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { PrivateKey } from '@hiero-ledger/sdk';
import { getQuote } from '../src/uniswap.js';

setGlobalDispatcher(new Agent({ connect: { timeout: 30_000 } }));

const BASE = (process.argv[2] || 'https://tare-djha.onrender.com').replace(/\/$/, '');
const TOPIC = process.env.HCS_TOPIC_ID || '0.0.11745397';
const BUYER = process.env.BUYER_ACCOUNT_ID;
const MIRROR = 'https://testnet.mirrornode.hedera.com';
// 0.0001 ETH -> UNI on Sepolia: a thin route (~0.4% impact), so one same-size swap moves the next one's fill
const TRADE = { chainId: 11155111, tokenIn: '0x0000000000000000000000000000000000000000', tokenOut: '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984', amount: '100000000000000', slippage: 5 };

// case 3 swaps 30+ blocks after quoting: ETH -> USDC is one deep pool the other cases never touch
const STALE_TRADE = { ...TRADE, tokenOut: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238' };
const only = process.env.CASES?.split(',').map(Number); // e.g. CASES=3 reruns one case, keeping the others in the report
const want = (...ns) => !only || ns.some((n) => only.includes(n));
const evm = privateKeyToAccount(`0x${PrivateKey.fromString(process.env.HEDERA_PRIVATE_KEY).toStringRaw()}`);
const transport = http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com');
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account: evm });
const body = { ...TRADE, swapper: evm.address };
const staleBody = { ...STALE_TRADE, swapper: evm.address };

const hashscan = (id) => `https://hashscan.io/testnet/transaction/${id.replace('@', '-').replace(/\.(\d+)$/, '-$1')}`;
const etherscan = (h) => `https://sepolia.etherscan.io/tx/${h}`;
const hcsMsg = (seq) => `${MIRROR}/api/v1/topics/${TOPIC}/messages/${seq}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// --- x402 buyer that also keeps the payment header it sent, so case 2 can replay it
let sentPayment;
const recording = (input, init) => {
  const req = new Request(input, init);
  for (const name of ['payment-signature', 'x-payment']) if (req.headers.get(name)) sentPayment = [name, req.headers.get(name)];
  return fetch(req);
};
const pay = wrapFetchWithPayment(recording, new x402Client()
  .register('hedera:*', new ExactHederaScheme(createClientHederaSigner(BUYER, PrivateKey.fromString(process.env.BUYER_PRIVATE_KEY), { network: 'hedera:testnet' })))
  .setSpendControls({ allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: '10000000' }] }));

async function buyQuote(label, b = body) {
  sentPayment = undefined;
  const res = await pay(`${BASE}/quote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.guarantee) throw new Error(`${label}: quote failed ${res.status} ${JSON.stringify(out)}`);
  const receipt = res.headers.get('payment-response');
  const paymentTx = receipt ? JSON.parse(Buffer.from(receipt, 'base64').toString()).transaction : null;
  log(`${label}: bought quote ${out.guarantee.quoteId.slice(0, 10)}… out ${out.amountOut} promise ${out.guarantee.promisedMinOut} expiry ${out.guarantee.expiryBlock} paid ${paymentTx}`);
  return { ...out, paymentTx, paymentHeader: sentPayment, tokenOut: b.tokenOut };
}

const transfer = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
async function swap(tx, label, tokenOut = TRADE.tokenOut) {
  const hash = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: BigInt(tx.value ?? 0), gas: tx.gasLimit ? BigInt(tx.gasLimit) : undefined });
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 300_000 });
  let filled = 0n; // same rule as the server: tokenOut transferred to the swapper
  for (const l of r.logs) {
    if (getAddress(l.address) !== getAddress(tokenOut)) continue;
    try { const { args } = decodeEventLog({ abi: [transfer], data: l.data, topics: l.topics }); if (getAddress(args.to) === evm.address) filled += args.value; } catch { /* not a Transfer */ }
  }
  log(`${label}: swap ${hash} block ${r.blockNumber} ${r.status} filled ${filled}`);
  return { hash, block: r.blockNumber, status: r.status, filled };
}

async function claim(quoteId, swapTxHash) {
  const res = await fetch(`${BASE}/claim-refund`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteId, swapTxHash, buyerHederaAccount: BUYER }) });
  const out = await res.json().catch(() => ({}));
  log(`claim ${quoteId.slice(0, 10)}… with ${swapTxHash.slice(0, 10)}… -> ${res.status} ${JSON.stringify(out)}`);
  return { status: res.status, ...out };
}

// HCS sequence number of the first ledger message matching pred (the mirror node lags consensus by seconds)
async function seqOf(pred, what) {
  for (let i = 0; i < 30; i++) {
    for (let url = `/api/v1/topics/${TOPIC}/messages?limit=100&order=desc`, pages = 0; url && pages < 3; pages++) {
      const page = await (await fetch(MIRROR + url)).json();
      for (const m of page.messages ?? []) {
        try { if (pred(JSON.parse(Buffer.from(m.message, 'base64').toString()))) return m.sequence_number; } catch { /* not ours */ }
      }
      url = page.links?.next;
    }
    await sleep(4000);
  }
  throw new Error(`no HCS message for ${what} after 2 min`);
}
const saleSeq = (q) => seqOf((m) => m.t === 'sale' && m.quoteId === q.guarantee.quoteId, `sale ${q.guarantee.quoteId}`);

async function foreignTx() {
  const block = await pub.getBlock({ blockTag: 'latest', includeTransactions: true });
  for (const tx of block.transactions) {
    if (getAddress(tx.from) === evm.address || !tx.to) continue;
    if ((await pub.getTransactionReceipt({ hash: tx.hash })).status === 'success') return tx.hash;
  }
  throw new Error('no successful foreign tx in the latest block');
}

// results persist in docs/attacks.json so a rerun of some cases keeps the rest
let results = [];
try { results = JSON.parse(readFileSync('docs/attacks.json', 'utf8')).filter((r) => !want(r.n)); } catch { /* first run */ }
const ok = (n, name, attack, expect, pass, got, evidence) => {
  results.push({ n, name, attack, expect, pass, got, evidence, at: new Date().toISOString() });
  log(`${pass ? 'PASS' : 'FAIL'} case ${n}: ${name}`);
};

function writeReport() {
  const md = [
    '# Live attack gallery',
    '',
    `Run against \`${BASE}\` by \`scripts/attack-gallery.js\` (${[...new Set(results.map((r) => r.at.slice(0, 16).replace('T', ' ')))].join(', ')} UTC). Every row below is a real request to the deployed server, with real HBAR payments on Hedera testnet and real Uniswap swaps on Sepolia.`,
    '',
    `- Buyer (pays for quotes, receives refunds): [\`${BUYER}\`](https://hashscan.io/testnet/account/${BUYER})`,
    `- Swapper (Sepolia): [\`${evm.address}\`](https://sepolia.etherscan.io/address/${evm.address})`,
    `- Trades: 0.0001 ETH → UNI (\`${TRADE.tokenOut}\`) for cases 2 and 4–7, 0.0001 ETH → USDC (\`${STALE_TRADE.tokenOut}\`) for case 3; 5% calldata slippage`,
    `- HCS ledger: [\`${TOPIC}\`](https://hashscan.io/testnet/topic/${TOPIC})`,
    '',
    `**${results.filter((r) => r.pass).length} / ${results.length} attacks handled as expected.**`,
    '',
    '| # | Attack | Expected | Result |',
    '|---|---|---|---|',
    ...results.map((r) => `| ${r.n} | ${r.name} | ${r.expect} | ${r.pass ? '✅' : '❌'} ${r.got.split('\n')[0]} |`),
    '',
    ...results.flatMap((r) => [
      `## ${r.n}. ${r.name} ${r.pass ? '✅' : '❌'}`,
      '',
      `_${r.at.slice(0, 19).replace('T', ' ')} UTC_`,
      '',
      r.attack,
      '',
      '```',
      r.got,
      '```',
      '',
      ...r.evidence.map(([label, url]) => `- ${label}: ${url}`),
      '',
    ]),
  ].join('\n');
  mkdirSync('docs', { recursive: true });
  writeFileSync('docs/ATTACKS.md', md);
  writeFileSync('docs/attacks.json', JSON.stringify(results, null, 2));
  log('wrote docs/ATTACKS.md');
}

try {
  log(`target ${BASE}, swapper ${evm.address}, buyer ${BUYER}`);

  // 1. no payment at all
  if (want(1)) {
    const res = await fetch(`${BASE}/quote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const req = JSON.parse(Buffer.from(res.headers.get('payment-required') ?? 'e30=', 'base64').toString()).accepts?.[0];
    const ensPrice = await pub.getEnsText({ name: 'tareagent.eth', key: 'x402.price', universalResolverAddress: '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe' });
    const asked = req ? Number(req.amount) / 1e8 : NaN;
    ok(1, 'Unpaid quote request', 'POST /quote with a valid trade and no payment header.', '402 with the ENS price',
      res.status === 402 && Math.abs(asked - Number(ensPrice)) / asked <= 0.1,
      `HTTP ${res.status}, asks ${asked} HBAR (${req?.amount} tinybar) to ${req?.payTo} on ${req?.network}; ENS x402.price = ${ensPrice}`,
      [['ENS record', 'https://sepolia.app.ens.domains/tareagent.eth']]);
  }

  // buy the stale quote first so its 30-block window runs while the rest happens
  const C = want(3) ? await buyQuote('C (stale)', staleBody) : null;
  if (want(2, 4, 5, 6, 7)) {
  const A = await buyQuote('A (victim)');
  const B = await buyQuote('B (honest)');

  // B fills first and moves the price; more same-direction swaps until A's quote is clearly stale
  const sB = await swap(B.tx, 'B');
  const movers = [];
  for (let i = 0; i < 4; i++) {
    const fresh = await getQuote(body);
    if (BigInt(fresh.amountOut) * 1000n < BigInt(A.guarantee.promisedMinOut) * 997n) break;
    movers.push(await swap(fresh.tx, `mover ${i + 1}`));
  }
  const sA = await swap(A.tx, 'A');
  const [seqA, seqB] = await Promise.all([saleSeq(A), saleSeq(B)]);
  log(`sales on HCS: A #${seqA}, B #${seqB}`);

  // 4. honest fill claimed as bad
  {
    const r = await claim(B.guarantee.quoteId, sB.hash);
    ok(4, 'Fake bad-fill claim', `Swap B was sent with B's exact calldata inside its window and filled ${sB.filled} against a promise of ${B.guarantee.promisedMinOut}. The buyer claims a refund anyway.`,
      'refused: filled at or above promise', r.refunded === false && /at or above promisedMinOut/.test(r.reason), `${r.reason}`,
      [['quote B sale (HCS)', hcsMsg(seqB)], ['B payment', hashscan(B.paymentTx)], ['B swap', etherscan(sB.hash)]]);
  }

  // 6. someone else's swap, then our own swap with the wrong calldata
  {
    const other = await foreignTx();
    const r1 = await claim(A.guarantee.quoteId, other);
    const r2 = await claim(A.guarantee.quoteId, sB.hash);
    ok(6, 'Wrong wallet / mismatched swap', `Claim quote A with (a) a successful Sepolia tx sent by a different wallet, then (b) our own swap B, which used B's calldata, not A's.`,
      'both refused', r1.refunded === false && /different wallet/.test(r1.reason) && r2.refunded === false && /calldata differs/.test(r2.reason),
      `(a) ${r1.reason}\n(b) ${r2.reason}`,
      [['foreign tx', etherscan(other)], ['B swap', etherscan(sB.hash)], ['quote A sale (HCS)', hcsMsg(seqA)]]);
  }

  // 7 + 5. the real bad fill, claimed twice at once, then once more
  {
    const inTime = sA.block <= BigInt(A.guarantee.expiryBlock);
    const [r1, r2] = await Promise.all([claim(A.guarantee.quoteId, sA.hash), claim(A.guarantee.quoteId, sA.hash)]);
    const paid = [r1, r2].filter((r) => r.refunded);
    const win = paid[0];
    const refundSeq = win ? await seqOf((m) => m.t === 'refund' && m.quoteId === A.guarantee.quoteId, 'refund A') : null;
    ok(7, 'Legitimate bad fill', `Quote A promised ${A.guarantee.promisedMinOut} UNI-wei by block ${A.guarantee.expiryBlock}. Before A's swap, swap B${movers.length ? ` and ${movers.length} more same-direction swap(s)` : ''} moved the pool. A was mined in block ${sA.block}${inTime ? ' (in time)' : ' (LATE)'} with A's exact calldata and filled ${sA.filled} (${formatUnits(sA.filled, 18)} UNI), below the promise.`,
      'automatic HBAR refund + HCS entry', paid.length === 1 && !!win.refundTx,
      win ? `refunded ${win.hbar} HBAR in ${win.refundTx}; filled ${win.filled} < promisedMinOut ${win.promisedMinOut}` : `no refund: ${r1.reason} / ${r2.reason}`,
      [['quote A sale (HCS)', hcsMsg(seqA)], ['A payment', hashscan(A.paymentTx)], ['A swap', etherscan(sA.hash)], ['B swap (moved the price)', etherscan(sB.hash)],
        ...movers.map((m, i) => [`mover ${i + 1}`, etherscan(m.hash)]), ...(win ? [['refund tx', hashscan(win.refundTx)], ['refund (HCS)', hcsMsg(refundSeq)]] : [])]);

    const r3 = await claim(A.guarantee.quoteId, sA.hash);
    const loser = [r1, r2].find((r) => !r.refunded);
    ok(5, 'Double refund', 'The same valid claim for quote A was sent twice at the same moment, then a third time after the refund landed.',
      'exactly one refund; repeats refused', paid.length === 1 && loser?.refunded === false && r3.refunded === false && /already refunded/.test(r3.reason),
      `concurrent: ${paid.length} refund paid, other -> ${loser?.reason}\nrepeat: ${r3.reason}`,
      win ? [['the only refund', hashscan(win.refundTx)]] : []);
  }

  // 2. replay A's x402 payment header on a fresh request
  {
    const res = await fetch(`${BASE}/quote`, { method: 'POST', headers: { 'content-type': 'application/json', [A.paymentHeader?.[0] ?? 'payment-signature']: A.paymentHeader?.[1] ?? '' }, body: JSON.stringify(body) });
    const text = await res.text();
    const leaked = /"data"\s*:\s*"0x/.test(text);
    ok(2, 'Replayed x402 payment', `Resend quote A's already-settled \`${A.paymentHeader?.[0]}\` header with a new quote request.`,
      'rejected, no quote returned', !!A.paymentHeader && res.status !== 200 && !leaked,
      `HTTP ${res.status}${leaked ? ' — QUOTE CALLDATA LEAKED' : ', no quote in the body'}: ${text.slice(0, 300)}`,
      [['original payment', hashscan(A.paymentTx)]]);
  }

  }

  // 3. stale quote: wait out C's window, then swap and claim
  if (C) {
    const seqC = await saleSeq(C);
    const expiry = BigInt(C.guarantee.expiryBlock);
    for (let b = await pub.getBlockNumber(); b <= expiry; b = await pub.getBlockNumber()) {
      log(`waiting for block > ${expiry} (now ${b})`);
      await sleep(12_000);
    }
    const sC = await swap(C.tx, 'C (late)', C.tokenOut);
    const r = await claim(C.guarantee.quoteId, sC.hash);
    ok(3, 'Stale quote (free option)', `Bought quote C (expiryBlock ${expiry}), waited for the window to close, then swapped with C's exact calldata in block ${sC.block} and claimed (filled ${sC.filled} vs promise ${C.guarantee.promisedMinOut}).`,
      'refused: mined after expiryBlock', r.refunded === false && /after expiryBlock/.test(r.reason), r.reason,
      [['quote C sale (HCS)', hcsMsg(seqC)], ['C payment', hashscan(C.paymentTx)], ['C swap', etherscan(sC.hash)]]);
  }
} catch (e) {
  log('run aborted:', e.stack || e.message);
  process.exitCode = 1;
} finally {
  results.sort((a, b) => a.n - b.n);
  if (results.length) writeReport();
  if (results.some((r) => !r.pass)) process.exitCode = 1;
}
