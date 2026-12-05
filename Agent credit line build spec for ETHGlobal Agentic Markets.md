# Pay-per-quote agent: build spec for ETHGlobal Agentic Markets

Nov 29, 2026 · @Raveesh

## Pitch

An agent with its own Hedera account sells pre-trade Uniswap analysis over x402: price impact, route quality and ready-to-sign swap calldata for a given trade. It pays its own costs from what it earns, logs every inflow and outflow to an HCS topic, and moves its price up or down with its margin. Its ENS name is its live price card.

- **Changed on 5 Dec:** the credit line and the stop-loss guardian were dropped. WardFi, Mandate and Three Keys already cover the nearby ideas in public repos at this event.
- **Closest past winner:** Tradewise Agentlab (Open Agents) sold Uniswap quotes per call over x402. Our differences must be visible: Hedera settlement, a public P&L that drives the price, and the quote guarantee below.

## Prize tracks

Up to 3 partner prizes per team; a partner's several tracks count as one.

| Track | What we must show |
| --- | --- |
| Hedera, the "pays its own way" agent track | Own Hedera account that earns and spends; revenue from non-builder counterparties; a ledger of revenue and costs checkable on HashScan; README explaining the economic model; video under 5 minutes |
| Uniswap Foundation | Real Uniswap API integration with code pointers in the README; FEEDBACK.md linked in the Uniswap feedback form |
| ENS, best AI agent with ENSv2 | Name resolving on Sepolia, records read live, no hard-coded values, and a link to a working live demo; a video alone does not qualify |

## What it sells

| Endpoint | Returns | Priority |
| --- | --- | --- |
| `POST /quote` | Uniswap API quote for a token pair and size: price impact in basis points, gas estimate, minimum output at the stated slippage, swap calldata | Must ship |
| Signed guarantee on `/quote` | `quoteId`, `promisedMinOut`, `expiryBlock` (current block + 30), signed by the agent. Refund on Hedera only if the buyer's swap mined at or before `expiryBlock` and filled below `promisedMinOut` | Should ship, our main difference |
| `POST /lp-check` | For a Uniswap v3 position ID: value now against holding the two tokens | Only if ahead |

The expiry block stops a buyer from holding a quote as a free option and claiming a refund after the market moves.

Quotes come from mainnet chains through the Uniswap API, read-only, so price impact reflects real liquidity. The guarantee check needs a real fill, so demo it on Sepolia or Base Sepolia, which the Uniswap API also covers.

## Money in, money out

- **In:** buyers pay per call over x402 on Hedera testnet, settled through Blocky402.
- **Out:** at least one explicit outgoing payment per cycle that shows clearly on HashScan, ideally paying another team's Hedera x402 service for data. HCS message fees and refunds are costs too, but HCS fees are tiny.
- **Ledger:** every sale, cost and refund is one HCS message; the dashboard and README total them from the mirror node.
- **Price rule:** price = average cost per call x (1 + target margin), recomputed every N calls; written to ENS only when it moves more than 10%, to save Sepolia gas.
- **Non-builder buyers:** only outside revenue counts. Post the endpoint in the ETHGlobal Discord on Saturday evening and ask teams with x402 buyer agents to call it.

## Identity

- **ERC-8004:** register in the official Identity Registry on Ethereum Sepolia, `0x8004A818BFB912233c491871b3d84c89A494BD9e`. Do not deploy our own.
- **ENSIP-25:** the agent's Sepolia ENS name carries an `agent-registration[<registry>][<agentId>]` record pointing at that entry.

ENS records, read live by buyers and the dashboard:

| Record | Example |
| --- | --- |
| agent endpoint | `https://.../quote` |
| `x402.price` | `0.05 HBAR` |
| `x402.network`, `x402.payTo` | `hedera:testnet`, `0.0.xxxx` |
| `hcs.ledger` | HCS topic ID |
| ENSIP-25 link | ERC-8004 entry on Sepolia |
| `guarantee.kept` | promises kept / made |

## Plan to the deadline (IST)

Submissions close Sunday 6 Dec, 12:00 pm EST, which is 10:30 pm IST. Target submission at 5:30 pm, leaving 5 hours of buffer.

| When | Build | Done when |
| --- | --- | --- |
| Sat 9:30 am to 1 pm | Hedera testnet account, x402 `/quote` through Blocky402, one live Uniswap API mainnet quote with calldata | One paid `/quote` call on HashScan |
| Sat 1 to 5:30 pm | HCS ledger of sales and costs, price rule, Sepolia ENS name with live records | A buyer script resolves ENS, pays over x402, and the sale lands on HCS |
| Sat 5:30 to 9 pm | Public endpoint deployed and posted in Discord; ERC-8004 registration and ENSIP-25 record | First non-builder payment on HashScan |
| Sun 9 am to 1 pm | Live one-page dashboard reading ENS and the HCS mirror node, with a quote tester; signed quote guarantee and Hedera refund | Live URL works end to end; one refund on HashScan |
| Sun 1 to 3 pm | README (architecture, economic model, transaction links, AI use), FEEDBACK.md, spec files committed | Repo complete |
| Sun 3 to 5:30 pm | 2 to 4 minute video in your own voice, Uniswap feedback form, submit | Submitted |

**Cut order if behind:** `/lp-check` first, then the refund guarantee. Never cut the live dashboard (ENS requires a working live demo), the HCS ledger, or outside buyers.

Commit in small steps throughout: large single commits can be disqualified.

## Open questions

- [ ] Exact Hedera track title and wording on the prize page.
- [ ] Uniswap API key and rate limits.
- [ ] Which outside teams will buy quotes, and which other team's x402 service we pay for data.
