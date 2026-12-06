# Feedback on the Uniswap Trading API

Tare sells Uniswap pre-trade quotes to AI agents. Every quote calls the Trading API twice, `/quote` then `/swap`, on mainnet and Sepolia ([`src/uniswap.js`](src/uniswap.js)). Then it commits to the quoted output and refunds a fill that comes in below it. These notes come from building that against the live API.

## What worked well

- **One API for v2, v3 and v4.** `protocols: ['V2','V3','V4']` returned the best route across all three, with a readable `routeString` we pass on to buyers.
- **`/swap` returns calldata that is ready to send.** With the Universal Router 2.0 header and Permit2 disabled, the buyer's agent only has to sign and send. That is what makes a pre-trade quote something an agent can buy and act on without any SDK.
- **`priceImpact`, `gasFeeUSD` and `aggregatedOutputs[].minAmount`** gave us everything for a quote response in one call.
- **Deterministic receipts.** A swap through the Universal Router leaves standard `Transfer` events, so a refund claim can be checked from the Ethereum receipt alone.

## Friction we hit

1. **`routingPreference: 'CLASSIC'` is rejected.** The docs and the old examples talk about classic routing, but the API only accepts `BEST_PRICE` or `FASTEST`. To stay on CLASSIC routes (UniswapX has no router calldata and no price impact) we pass `BEST_PRICE` with `protocols: ['V2','V3','V4']` and leave `UNISWAPX` out. This should be said plainly in the docs.
2. **`/swap` needs the whole `/quote` response spread into its body.** Without Permit2, `permitData` and `permitTransaction` have to be dropped from that spread. The docs could show this flow end to end.
3. **Headers carry the behavior.** `x-universal-router-version: 2.0` and `x-permit2-disabled: true` change what `/swap` returns. Neither shows up in the quote response, so it is hard to tell which flow you are on. A field in the response saying which router and approval mode was used would help.
4. **Empty calldata is possible.** We guard against `/swap` returning `data: "0x"` (a stale quote) and fail the request instead of selling dead calldata. A clear error status from the API would be safer than relying on every integrator to check.
5. **The deadline is much longer than a quote is good for.** Swap calldata stays valid for about 30 minutes, while the price a quote was based on goes stale in a few blocks. For anything that promises a minimum output, such as ours, the buyer can hold the swap and send it only if the price moves their way (a free option). We close this with an expiry of 30 blocks in the commitment. A `deadline` or `validUntilBlock` parameter on `/swap` would let integrators align the two.
6. **Thin pools move fast on testnet.** A late ETH to UNI swap on Sepolia reverted because the pool had moved, so a test of "late swap" failed for the wrong reason. We moved that test to ETH/USDC. Some documentation on which Sepolia pairs have usable liquidity would save time.
7. **`aggregatedOutputs` is a list.** For one swapper we look up our own recipient in it. A single `minAmount` for the swapper would remove that step.

## What we would add

- A `routingPreference` value that clearly means "CLASSIC only, no UniswapX".
- A `deadline` in blocks on `/swap`.
- A machine-readable list of valid headers and what each one changes.
- A short example of an agent integration: quote, then swap, then send, then verify the fill.

## Where this lives in the code

| Call | Code |
|---|---|
| `/quote` with `BEST_PRICE` and V2/V3/V4 | [`src/uniswap.js:22-33`](src/uniswap.js) |
| `/swap` with the quote spread in | [`src/uniswap.js:35-38`](src/uniswap.js) |
| Headers (Universal Router 2.0, Permit2 off) | [`src/uniswap.js:3-11`](src/uniswap.js) |
| Promise and calldata commitment | [`src/guarantee.js:22-48`](src/guarantee.js) |
| Receipt check for refunds | [`src/guarantee.js:50`](src/guarantee.js) |
