import { Client, PrivateKey, TopicCreateTransaction, TopicMessageSubmitTransaction } from '@hiero-ledger/sdk';

for (const k of ['HEDERA_ACCOUNT_ID', 'HEDERA_PRIVATE_KEY', 'UNISWAP_API_KEY']) {
  if (!process.env[k]) throw new Error(`missing env var ${k}`);
}

export const client = Client.forTestnet().setOperator(process.env.HEDERA_ACCOUNT_ID, PrivateKey.fromString(process.env.HEDERA_PRIVATE_KEY));

let topicId = process.env.HCS_TOPIC_ID;

export async function initLedger() {
  if (topicId) return topicId;
  const receipt = await (await new TopicCreateTransaction().setTopicMemo('tare ledger').execute(client)).getReceipt(client);
  topicId = receipt.topicId.toString();
  console.log(`created HCS topic ${topicId}, add HCS_TOPIC_ID=${topicId} to .env`);
  return topicId;
}

// one HCS message per sale, cost or refund: { t, hbar, tx, ...extra, at }
export async function record(t, hbar, tx, extra = {}) {
  const msg = JSON.stringify({ t, hbar, tx, ...extra, at: new Date().toISOString() });
  const res = await new TopicMessageSubmitTransaction().setTopicId(topicId).setMessage(msg).execute(client);
  await res.getReceipt(client);
  return res.transactionId.toString();
}

const MIRROR = 'https://testnet.mirrornode.hedera.com';

// every ledger message, parsed, oldest first, with its HCS sequence number as `seq`
export async function readLedger() {
  const out = [];
  for (let url = `/api/v1/topics/${topicId}/messages?limit=100&order=asc`; url;) {
    const res = await fetch(MIRROR + url);
    if (!res.ok) throw new Error(`mirror node ${res.status}`);
    const page = await res.json();
    for (const m of page.messages) {
      try { out.push({ ...JSON.parse(Buffer.from(m.message, 'base64').toString()), seq: m.sequence_number }); } catch { /* not ours */ }
    }
    url = page.links?.next;
  }
  return out;
}

// ponytail: full scan of the topic per lookup; fine for hundreds of messages, add a cache when it gets slow
export const findMessages = async (pred) => (await readLedger()).filter(pred);
