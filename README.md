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

## Where each piece lives

| Piece | Code |
|---|---|
| x402 payments on Hedera | [`src/server.js`](src/server.js) |
| Uniswap Trading API (v2/v3/v4, Universal Router 2.0) | [`src/uniswap.js`](src/uniswap.js) |
| Promise hash and refunds | [`src/guarantee.js`](src/guarantee.js) |
| HCS ledger | [`src/ledger.js`](src/ledger.js) |
| ENS price card and ENSIP-25 link to ERC-8004 | [`src/ens.js`](src/ens.js) |
| Paying oracle7 | [`src/oracle.js`](src/oracle.js) |
| Local MCP server for buyer agents | [`scripts/mcp-buyer.js`](scripts/mcp-buyer.js) |
| Live site | [`public/`](public) |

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
