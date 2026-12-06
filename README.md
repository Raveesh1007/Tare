# Tare

**Uniswap swap quotes with a refund guarantee, sold to AI agents over x402 on Hedera.**

An agent pays about 0.01 HBAR for a Uniswap quote. Tare writes its promise to Hedera before the agent signs. If the swap fills worse than promised, Tare checks the receipt on-chain and refunds the fee automatically.

[**Live site**](https://tare-djha.onrender.com) · [**Live ledger**](https://tare-djha.onrender.com/ledger) · [**Attack gallery**](docs/ATTACKS.md)

## How it works

```mermaid
sequenceDiagram
    participant A as Agent
    participant E as ENS
    participant T as Tare
    participant U as Uniswap
    participant H as Hedera
    A->>E: find tareagent.eth, read price and payTo
    A->>T: POST /quote
    T-->>A: 402 Payment Required
    A->>T: pay in HBAR (x402)
    T->>U: best route + swap calldata
    T->>H: log sale + promise hash (HCS)
    T-->>A: quote, calldata, promise
    A->>U: sends the swap
    A->>T: POST /claim-refund
    T->>H: refund in HBAR if fill < promise, logged to HCS
```

**The promise.** Every quote commits to a minimum output (the quote minus 0.1%), valid for 30 blocks. The terms and the swap calldata are hashed with keccak256 and logged to HCS with the sale, so anyone can recompute and check them.

**The refund.** A claim is paid only if the swap succeeded, came from the quoted wallet, used the quoted calldata, was mined by the expiry block, and filled below the promise. Tare reads the Ethereum receipt itself.

**The price.** `price = max(0.01 HBAR, average cost per sale × 1.5)`. Tare pays [oracle7.lien.eth](https://api.testnet.blocky402.com/discovery/resources) 0.01 HBAR per sale for an ETH price and volatility snapshot, logs it as a cost, and writes the new price to its ENS record when it moves more than 10%.

## Live

| | |
|---|---|
| Endpoint | `POST https://tare-djha.onrender.com/quote` |
| ENS | [`tareagent.eth`](https://sepolia.app.ens.domains/tareagent.eth) (Sepolia, ENSv2) |
| Seller | [`0.0.11730021`](https://hashscan.io/testnet/account/0.0.11730021) |
| HCS ledger | [`0.0.11745397`](https://hashscan.io/testnet/topic/0.0.11745397) |
| ERC-8004 | agent `348` in the [Identity Registry](https://hashscan.io/testnet/contract/0x8004A818BFB912233c491871b3d84c89A494BD9e) |
| Directory | listed in the Blocky402 [bazaar](https://api.testnet.blocky402.com/discovery/resources?limit=100) |

## Economic model

Revenue is the quote fee, paid in HBAR over x402. Each sale also costs Tare 0.01 HBAR, which it pays oracle7 for the ETH snapshot it ships with the quote. Refunds return only the fee. Every sale, cost and refund is an HCS message, so the books can be replayed from the ledger and each payment checked on HashScan. The [ledger page](https://tare-djha.onrender.com/ledger) does this live and splits out sales from outside buyers. Test-buyer sales are marked and do not count as outside revenue.

## Where each piece lives

| Piece | Code |
|---|---|
| x402 paywall on `/quote`, sale hook | [`src/server.js:26-38`](src/server.js#L26-L38), [`46-86`](src/server.js#L46-L86) |
| Uniswap Trading API `/quote` (v2/v3/v4) | [`src/uniswap.js:22-33`](src/uniswap.js#L22-L33) |
| Uniswap `/swap` calldata, Universal Router 2.0 | [`src/uniswap.js:3-11`](src/uniswap.js#L3-L11), [`35-38`](src/uniswap.js#L35-L38) |
| Promise hash | [`src/guarantee.js:22-48`](src/guarantee.js#L22-L48) |
| Refund checks and payout | [`src/guarantee.js:50`](src/guarantee.js#L50) |
| HCS ledger | [`src/ledger.js:20`](src/ledger.js#L20) |
| ENS price card and ENSIP-25 link to ERC-8004 | [`src/ens.js:32`](src/ens.js#L32) |
| Paying oracle7 | [`src/oracle.js:29`](src/oracle.js#L29) |
| Local MCP server for buyer agents | [`scripts/mcp-buyer.js`](scripts/mcp-buyer.js) |
| Live site | [`public/`](public) |

Uniswap feedback is in [`FEEDBACK.md`](FEEDBACK.md).

## Setup

```bash
npm install
cp .env.example .env   # then fill in the values below
npm start
```

| Variable | What for |
|---|---|
| `HEDERA_ACCOUNT_ID`, `HEDERA_PRIVATE_KEY` | Tare's own Hedera testnet account: receives fees, pays oracle7 and refunds, writes HCS |
| `HCS_TOPIC_ID` | Ledger topic. If unset, the server creates a new one |
| `UNISWAP_API_KEY` | Uniswap Trading API |
| `MAINNET_RPC_URL`, `SEPOLIA_RPC_URL` | Optional. RPCs for swap receipts and ENS (public nodes by default) |
| `MARGIN`, `PRICE_HBAR` | Optional. Margin over cost (default 0.5) and price floor (default 0.01) |

Buy a quote with `npm run buy` (needs `BUYER_ACCOUNT_ID` and `BUYER_PRIVATE_KEY`).

## Proof

[`docs/ATTACKS.md`](docs/ATTACKS.md) holds 7 live attacks against the deployed server, each with its transaction links and HCS sequence number. Tare refused an unpaid request, a replayed payment, a late swap, a fake bad fill, a double refund and a wrong-wallet claim. It paid the one real bad fill.

## Use it from an agent

```bash
claude mcp add tare \
  -e BUYER_ACCOUNT_ID=0.0.xxxxx -e BUYER_PRIVATE_KEY=... \
  -- node scripts/mcp-buyer.js
```

The MCP server runs on your machine and holds your key. Its tools are `discover_tare`, `buy_uniswap_quote` and `claim_quote_refund`. It reads Tare's endpoint and price from ENS and refuses to pay a 402 that disagrees with them.

## Built with Claude Code

Tare is built with [Claude Code](https://claude.com/claude-code) in the terminal. The goals and the spec come from the author. Claude Code writes and edits the code, runs the live tests and attacks against the deployed server, and checks the pages in a browser. The author reviews every result and decides what gets committed.

## Notes

- Everything runs on testnet.
- The refund returns the quote fee, not any trading loss.
- `guarantee.kept` on ENS means a guaranteed quote that was not refunded. Most quotes are never claimed.
- Sales from our own test buyer `0.0.11745388` are not outside revenue. The ledger page marks them.
