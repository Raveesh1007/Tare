// One-off: register Tare in the official ERC-8004 Identity Registry on Hedera testnet.
// The agent card is stored on-chain as a data: URI so it never depends on our server being up.
import 'dotenv/config';
import { createPublicClient, createWalletClient, http, parseAbi, parseEventLogs } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { hederaTestnet } from 'viem/chains';
import { PrivateKey } from '@hiero-ledger/sdk';

const REGISTRY = '0x8004A818BFB912233c491871b3d84c89A494BD9e';
const URL = 'https://tare-djha.onrender.com';

const account = privateKeyToAccount(`0x${PrivateKey.fromString(process.env.HEDERA_PRIVATE_KEY).toStringRaw()}`);
const transport = http(process.env.HEDERA_RPC_URL || 'https://testnet.hashio.io/api');
const pub = createPublicClient({ chain: hederaTestnet, transport });
const wallet = createWalletClient({ chain: hederaTestnet, transport, account });
const abi = parseAbi([
  'function register() returns (uint256)',
  'function setAgentURI(uint256,string)',
  'function tokenURI(uint256) view returns (string)',
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
]);

async function send(functionName, args) {
  const { request } = await pub.simulateContract({ account, address: REGISTRY, abi, functionName, args });
  const hash = await wallet.writeContract(request);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`${functionName} reverted: ${hash}`);
  console.log(functionName, hash);
  return receipt;
}

// register first: the card lists its own agentId
const reg = await send('register', []);
const agentId = parseEventLogs({ abi, logs: reg.logs, eventName: 'Registered' })[0].args.agentId;

const card = {
  type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
  name: 'tare',
  description: 'Pay-per-quote agent: sells Uniswap pre-trade quotes with a refund guarantee over x402 on Hedera; every sale, cost and refund is logged to HCS.',
  services: [
    { name: 'web', endpoint: URL },
    { name: 'MCP', endpoint: `${URL}/mcp` },
    { name: 'ENS', endpoint: process.env.ENS_NAME || 'tareagent.eth' },
  ],
  x402Support: true,
  active: true,
  registrations: [{ agentId: Number(agentId), agentRegistry: `eip155:296:${REGISTRY}` }],
  supportedTrust: ['reputation'],
};
await send('setAgentURI', [agentId, `data:application/json;base64,${Buffer.from(JSON.stringify(card)).toString('base64')}`]);
console.log(`agentId ${agentId}; add ERC8004_AGENT_ID=${agentId} to .env`);
