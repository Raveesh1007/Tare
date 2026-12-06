// Live reads shared by every page: Sepolia ENS records + the HCS ledger via the Hedera mirror node.
// Nothing comes from our server's database; the browser reads the chains directly.
import { createPublicClient, http } from 'https://cdn.jsdelivr.net/npm/viem@2.58.10/+esm';
import { sepolia } from 'https://cdn.jsdelivr.net/npm/viem@2.58.10/chains/+esm';

export const ENS_NAME = 'tareagent.eth';
export const TEST_BUYER = '0.0.11745388'; // our own test buyer: not outside revenue
export const AGENT_ID = 348;
const REGISTRY_7930 = '0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e';
export const KEYS = ['x402.price', 'x402.network', 'x402.payTo', 'hcs.ledger', 'guarantee.kept', 'url', 'agent-endpoint[mcp]', `agent-registration[${REGISTRY_7930}][${AGENT_ID}]`];
const MIRROR = 'https://testnet.mirrornode.hedera.com';
export const HS = 'https://hashscan.io/testnet';

const ens = createPublicClient({ chain: sepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') });

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const hbar = (n) => `${+(+n).toFixed(4)} ℏ`;
export const short = (s, a = 6, b = 4) => (s && s.length > a + b + 1 ? `${s.slice(0, a)}…${s.slice(-b)}` : s);
export const ext = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener">${text}</a>`;
export const txLink = (tx) => tx ? ext(`${HS}/transaction/${tx.replace('@', '-').replace(/\.(\d+)$/, '-$1')}`, esc(short(tx, 12, 6))) : '';
export const acct = (a) => a ? `${ext(`${HS}/account/${a}`, esc(a))}${a === TEST_BUYER ? ' <span class="muted">(test buyer)</span>' : ''}` : '';
export const ago = (iso) => { const s = (Date.now() - Date.parse(iso)) / 1000; return s < 90 ? `${s | 0}s ago` : s < 5400 ? `${(s / 60) | 0}m ago` : s < 129600 ? `${(s / 3600) | 0}h ago` : `${(s / 86400) | 0}d ago`; };

export async function readEns() {
  const vals = await Promise.all(KEYS.map((key) => ens.getEnsText({ name: ENS_NAME, key, universalResolverAddress: '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe' }).catch(() => null)));
  return Object.fromEntries(KEYS.map((k, i) => [k, vals[i]]));
}

export async function readLedger(topic) {
  const out = [];
  for (let url = `/api/v1/topics/${topic}/messages?limit=100&order=asc`; url;) {
    const page = await (await fetch(MIRROR + url)).json();
    for (const m of page.messages ?? []) {
      try { out.push({ ...JSON.parse(atob(m.message)), seq: m.sequence_number, ts: m.consensus_timestamp }); } catch { /* not ours */ }
    }
    url = page.links?.next;
  }
  return out;
}

// the unpaid 402 challenge our own server issues right now
export async function readChallenge() {
  const r = await fetch('/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const h = r.headers.get('payment-required');
  return { status: r.status, req: h ? JSON.parse(atob(h)).accepts?.[0] : null };
}

export function stats(msgs, rec) {
  const sales = msgs.filter((m) => m.t === 'sale'), costs = msgs.filter((m) => m.t === 'cost'), refunds = msgs.filter((m) => m.t === 'refund');
  const sum = (a) => a.reduce((s, m) => s + (+m.hbar || 0), 0);
  const outside = sales.filter((m) => m.payer && m.payer !== TEST_BUYER);
  const rev = sum(sales), cost = sum(costs), ref = sum(refunds), net = rev - cost - ref;
  const made = sales.filter((m) => m.commitmentHash).length;
  return {
    sales, costs, refunds, outside, rev, cost, ref, net,
    outsideRev: sum(outside),
    price: rec['x402.price'] ? +rec['x402.price'] : null,
    kept: rec['guarantee.kept'] ?? `${made - refunds.length}/${made}`,
    margin: rev ? (net / rev) * 100 : null,
  };
}

// ENS first (it names the ledger topic: nothing hard-coded), then the ledger itself
export async function loadLive() {
  const rec = await readEns();
  const topic = rec['hcs.ledger'];
  if (!topic) throw new Error('hcs.ledger not set on ENS');
  const msgs = await readLedger(topic);
  return { rec, topic, msgs, s: stats(msgs, rec) };
}

// replay the ledger to show how the price moves: same formula as src/ens.js, price after every sale or cost
export function priceCurve(msgs, { margin, floor }) {
  let sales = 0, cost = 0;
  const pts = [];
  for (const m of msgs) {
    if (m.t === 'sale') sales++; else if (m.t === 'cost') cost += +m.hbar || 0; else continue;
    const costPrice = sales ? (cost / sales) * (1 + margin) : 0;
    pts.push({ seq: m.seq, kind: m.t, costPrice, price: Math.max(floor, costPrice) });
  }
  return pts;
}
