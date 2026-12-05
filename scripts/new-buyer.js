// one-off: create and fund a test buyer account from the seller account, print its .env lines
import 'dotenv/config';
import { Client, PrivateKey, AccountCreateTransaction, Hbar } from '@hiero-ledger/sdk';

const client = Client.forTestnet().setOperator(process.env.HEDERA_ACCOUNT_ID, PrivateKey.fromString(process.env.HEDERA_PRIVATE_KEY));
const key = PrivateKey.generateECDSA();
const receipt = await (await new AccountCreateTransaction()
  .setECDSAKeyWithAlias(key)
  .setInitialBalance(new Hbar(Number(process.argv[2] || 50)))
  .execute(client)).getReceipt(client);

console.log(`BUYER_ACCOUNT_ID=${receipt.accountId}\nBUYER_PRIVATE_KEY=${key.toStringDer()}`);
client.close();
