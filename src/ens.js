// tareagent.eth (ENSv2, Sepolia) is Tare's live price card. Records are derived from the HCS ledger and
// written only when they change; x402.price only when it moves more than 10%, to save gas.
import { createPublicClient, createWalletClient, http, parseAbi, encodeFunctionData, toHex } from 'viem';
import { packetToBytes } from 'viem/ens';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { PrivateKey } from '@hiero-ledger/sdk';
import { readLedger } from './ledger.js';

export const ENS_NAME = 'tareagent.eth';
const RESOLVER = '0xf1E0ac6940AF427948125C36Bfc6187F54CFA505'; // our PermissionedResolver, see scripts/ens-register.js
const UNIVERSAL_RESOLVER = '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe';
const AGENT_ID = 348; // ERC-8004 on Hedera testnet, see scripts/erc8004-register.js
// ERC-7930 address of the ERC-8004 registry: version 0001, eip155 0000, chain 296 (0x0128), 20-byte address
const REGISTRY_7930 = '0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e';
const URL = 'https://tare-djha.onrender.com';
const MARGIN = Number(process.env.MARGIN || 0.5);
const PRICE_FLOOR = Number(process.env.PRICE_HBAR || 0.01);
export const pricing = { margin: MARGIN, floor: PRICE_FLOOR }; // served at /info so the dashboard shows the live formula

const account = privateKeyToAccount(`0x${PrivateKey.fromString(process.env.HEDERA_PRIVATE_KEY).toStringRaw()}`);
const transport = http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com');
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account });
const abi = parseAbi(['function setText(bytes,string,string)', 'function multicall(bytes[]) returns (bytes[])']);
const dnsName = toHex(packetToBytes(ENS_NAME));

let price = PRICE_FLOOR;
export const currentPrice = () => price;

// price = average cost per sale x (1 + margin), never below the floor; kept = guarantees made minus refunds paid
export function card(msgs) {
  const sales = msgs.filter((m) => m.t === 'sale');
  const cost = msgs.filter((m) => m.t === 'cost').reduce((s, m) => s + m.hbar, 0);
  const made = sales.filter((m) => m.commitmentHash).length;
  const refunds = msgs.filter((m) => m.t === 'refund').length;
  const p = Math.max(PRICE_FLOOR, sales.length ? (cost / sales.length) * (1 + MARGIN) : 0);
  return {
    price: Number(p.toFixed(4)),
    records: {
      url: URL,
      // the MCP server is local (stdio, holds the buyer's key): point agents at its source
      'agent-endpoint[mcp]': 'https://github.com/Raveesh1007/Tare/blob/main/scripts/mcp-buyer.js',
      'x402.network': 'hedera:testnet',
      'x402.payTo': process.env.HEDERA_ACCOUNT_ID,
      'hcs.ledger': process.env.HCS_TOPIC_ID,
      'guarantee.kept': `${made - refunds}/${made}`,
      [`agent-registration[${REGISTRY_7930}][${AGENT_ID}]`]: '1',
    },
  };
}

export const readRecord = (key) => pub.getEnsText({ name: ENS_NAME, key, universalResolverAddress: UNIVERSAL_RESOLVER }).catch(() => null);

let running = null;
// recompute from the ledger and write whatever changed in one multicall; safe to call often
export function refreshCard() {
  running ??= (async () => {
    const { price: p, records } = card(await readLedger());
    price = p;
    const onChainPrice = Number(await readRecord('x402.price'));
    if (!onChainPrice || Math.abs(p - onChainPrice) / onChainPrice > 0.1) records['x402.price'] = String(p);
    const changed = [];
    for (const [k, v] of Object.entries(records)) if ((await readRecord(k)) !== v) changed.push([k, v]);
    if (!changed.length) return;
    const calls = changed.map(([k, v]) => encodeFunctionData({ abi, functionName: 'setText', args: [dnsName, k, v] }));
    const hash = await wallet.writeContract({ address: RESOLVER, abi, functionName: 'multicall', args: [calls] });
    await pub.waitForTransactionReceipt({ hash });
    console.log('ens updated', changed.map(([k]) => k).join(', '), hash);
  })().catch((e) => console.error('ens refresh failed', e.shortMessage || e.message)).finally(() => { running = null; });
  return running;
}
