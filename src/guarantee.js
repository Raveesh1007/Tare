import { createPublicClient, http, keccak256, encodeAbiParameters, parseAbiItem, decodeEventLog, getAddress } from 'viem';
import { mainnet, sepolia } from 'viem/chains';
import { randomBytes } from 'node:crypto';
import { TransferTransaction, Hbar, HbarUnit } from '@hiero-ledger/sdk';
import { client, findMessages, record } from './ledger.js';

export const PROMISE_BPS = 10; // promise quoted output minus 0.1%; calldata still allows the full slippage
export const EXPIRY_BLOCKS = 30;

const chains = {
  1: createPublicClient({ chain: mainnet, transport: http(process.env.MAINNET_RPC_URL || 'https://ethereum-rpc.publicnode.com') }),
  11155111: createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com') }),
};

const TERMS = [
  { name: 'quoteId', type: 'bytes32' }, { name: 'chainId', type: 'uint256' }, { name: 'swapper', type: 'address' },
  { name: 'tokenIn', type: 'address' }, { name: 'tokenOut', type: 'address' }, { name: 'amountIn', type: 'uint256' },
  { name: 'promisedMinOut', type: 'uint256' }, { name: 'expiryBlock', type: 'uint256' }, { name: 'calldataHash', type: 'bytes32' },
];

// anyone can recompute this from the quote response and compare it with the HCS ledger entry
export function commitmentHash(t) {
  return keccak256(encodeAbiParameters(TERMS, TERMS.map((f) => (f.type === 'uint256' ? BigInt(t[f.name]) : t[f.name]))));
}

// guarantee terms for a fresh quote, or null when we can't verify fills on that chain / for native ETH out
export function issue(req, q) {
  const tokenOut = req.tokenOut.toLowerCase();
  if (!chains[q.chainId] || tokenOut === '0x0000000000000000000000000000000000000000') return null;
  const t = {
    quoteId: `0x${randomBytes(32).toString('hex')}`,
    chainId: String(q.chainId),
    swapper: getAddress(req.swapper),
    tokenIn: getAddress(req.tokenIn),
    tokenOut: getAddress(req.tokenOut),
    amountIn: q.amountIn,
    promisedMinOut: String((BigInt(q.amountOut) * BigInt(10_000 - PROMISE_BPS)) / 10_000n),
    expiryBlock: String(Number(q.blockNumber) + EXPIRY_BLOCKS),
    calldataHash: keccak256(q.tx.data),
  };
  return { ...t, commitmentHash: commitmentHash(t) };
}

const transfer = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
// ponytail: in-memory lock + refunded set cover one instance only (mirror node lags a few seconds); fine on a single Render box
const claiming = new Set();
const refunded = new Set();

// returns { refunded, reason, ... }; never throws for a rejected claim
export async function claimRefund({ quoteId, swapTxHash, buyerHederaAccount }) {
  if (!/^0x[0-9a-f]{64}$/i.test(quoteId ?? '') || !/^0x[0-9a-f]{64}$/i.test(swapTxHash ?? '') || !/^0\.0\.\d+$/.test(buyerHederaAccount ?? '')) {
    return { refunded: false, reason: 'quoteId, swapTxHash (0x hashes) and buyerHederaAccount (0.0.x) are required' };
  }
  if (claiming.has(quoteId)) return { refunded: false, reason: 'claim already in progress' };
  claiming.add(quoteId);
  try {
    const msgs = await findMessages((m) => m.quoteId === quoteId);
    const sale = msgs.find((m) => m.t === 'sale');
    if (!sale) return { refunded: false, reason: 'unknown quoteId (no paid quote on the ledger)' };
    if (refunded.has(quoteId) || msgs.some((m) => m.t === 'refund')) return { refunded: false, reason: 'already refunded' };
    if (commitmentHash(sale) !== sale.commitmentHash) return { refunded: false, reason: 'ledger entry does not match its commitment' };

    const chain = chains[sale.chainId];
    const [tx, receipt] = await Promise.all([
      chain.getTransaction({ hash: swapTxHash }).catch(() => null),
      chain.getTransactionReceipt({ hash: swapTxHash }).catch(() => null),
    ]);
    if (!tx || !receipt) return { refunded: false, reason: 'swap tx not found or not mined' };
    if (receipt.status !== 'success') return { refunded: false, reason: 'swap tx reverted' };
    if (getAddress(tx.from) !== sale.swapper) return { refunded: false, reason: 'swap sent from a different wallet than the quote' };
    if (keccak256(tx.input) !== sale.calldataHash) return { refunded: false, reason: 'swap calldata differs from the quoted calldata' };
    if (receipt.blockNumber > BigInt(sale.expiryBlock)) {
      return { refunded: false, reason: `swap mined in block ${receipt.blockNumber}, after expiryBlock ${sale.expiryBlock}` };
    }

    let filled = 0n;
    for (const log of receipt.logs) {
      if (getAddress(log.address) !== sale.tokenOut) continue;
      try {
        const { args } = decodeEventLog({ abi: [transfer], data: log.data, topics: log.topics });
        if (getAddress(args.to) === sale.swapper) filled += args.value;
      } catch { /* not a Transfer */ }
    }
    if (filled >= BigInt(sale.promisedMinOut)) {
      return { refunded: false, reason: `filled ${filled}, at or above promisedMinOut ${sale.promisedMinOut}` };
    }

    const resp = await new TransferTransaction()
      .addHbarTransfer(process.env.HEDERA_ACCOUNT_ID, Hbar.from(-sale.hbar, HbarUnit.Hbar))
      .addHbarTransfer(buyerHederaAccount, Hbar.from(sale.hbar, HbarUnit.Hbar))
      .execute(client);
    await resp.getReceipt(client);
    const refundTx = resp.transactionId.toString();
    refunded.add(quoteId);
    await record('refund', sale.hbar, refundTx, { quoteId, swapTxHash, to: buyerHederaAccount, filled: String(filled), promisedMinOut: sale.promisedMinOut });
    return { refunded: true, hbar: sale.hbar, refundTx, filled: String(filled), promisedMinOut: sale.promisedMinOut };
  } finally {
    claiming.delete(quoteId);
  }
}
