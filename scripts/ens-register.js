// One-off: register tareagent.eth on ENSv2 Sepolia with its own PermissionedResolver.
// Pays the registrar in MockUSDC (minted here). Signs with the seller's ECDSA key.
import 'dotenv/config';
import { createPublicClient, createWalletClient, http, parseAbi, keccak256, encodeAbiParameters, toHex, parseEventLogs, zeroAddress, encodeFunctionData } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { PrivateKey } from '@hiero-ledger/sdk';
import { randomBytes } from 'node:crypto';

const LABEL = process.argv[2] || 'tareagent';
const REGISTRAR = '0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3';
const USDC = '0x240b0316df57887dbbe58b586508b19e633a14aa'; // MockUSDC, an accepted payment token on Sepolia
const FACTORY = '0xda70306c98e97ece36f997a21368e53298572991';
const RESOLVER_IMPL = '0x115eb53f0c60696633855f90b138178fb40b2b2c';
const ALL_ROLES = BigInt('0x' + '1'.repeat(64));
const YEAR = 31536000n;

const account = privateKeyToAccount(`0x${PrivateKey.fromString(process.env.HEDERA_PRIVATE_KEY).toStringRaw()}`);
const transport = http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com');
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account });
const me = account.address;

const abi = parseAbi([
  'function isAvailable(string) view returns (bool)',
  'function getRegisterPrice(string,uint64,address) view returns (uint256,uint256)',
  'function makeCommitment(string,address,bytes32,address,address,uint64,bytes32) view returns (bytes32)',
  'function commit(bytes32)',
  'function register(string,address,bytes32,address,address,uint64,address,bytes32) returns (uint256)',
  'function mint(address,uint256)',
  'function approve(address,uint256) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function deployProxy(address,uint256,bytes) returns (address)',
  'function initialize((address,uint256)[],bytes[])',
  'event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)',
]);

async function send(address, functionName, args) {
  const { request } = await pub.simulateContract({ account, address, abi, functionName, args });
  const hash = await wallet.writeContract(request);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  console.log(functionName, hash);
  return receipt;
}

console.log('owner', me);
if (!(await pub.readContract({ address: REGISTRAR, abi, functionName: 'isAvailable', args: [LABEL] }))) throw new Error(`${LABEL}.eth is taken`);

const [base, premium] = await pub.readContract({ address: REGISTRAR, abi, functionName: 'getRegisterPrice', args: [LABEL, YEAR, USDC] });
const price = base + premium;
if ((await pub.readContract({ address: USDC, abi, functionName: 'balanceOf', args: [me] })) < price) await send(USDC, 'mint', [me, price]);
await send(USDC, 'approve', [REGISTRAR, price]);

// one resolver per account; salt follows the ENS docs so the address is reproducible
const salt = BigInt(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }], [keccak256(toHex('OwnedResolver')), me, 0n])));
const init = encodeFunctionData({ abi, functionName: 'initialize', args: [[[me, ALL_ROLES]], []] });
const deployed = await send(FACTORY, 'deployProxy', [RESOLVER_IMPL, salt, init]);
const resolver = parseEventLogs({ abi, logs: deployed.logs, eventName: 'ProxyDeployed' })[0].args.proxyAddress;
console.log('resolver', resolver);

const secret = toHex(randomBytes(32));
const commitment = await pub.readContract({ address: REGISTRAR, abi, functionName: 'makeCommitment', args: [LABEL, me, secret, zeroAddress, resolver, YEAR, toHex(0, { size: 32 })] });
await send(REGISTRAR, 'commit', [commitment]);
console.log('waiting 70s for the commitment to age');
await new Promise((r) => setTimeout(r, 70_000));
await send(REGISTRAR, 'register', [LABEL, me, secret, zeroAddress, resolver, YEAR, USDC, toHex(0, { size: 32 })]);
console.log(`registered ${LABEL}.eth -> resolver ${resolver}; add ENS_RESOLVER=${resolver} to .env`);
