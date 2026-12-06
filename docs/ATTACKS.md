# Live attack gallery

Run against `https://tare-djha.onrender.com` by `scripts/attack-gallery.js` (2026-12-06 03:37, 2026-12-06 03:51 UTC). Every row below is a real request to the deployed server, with real HBAR payments on Hedera testnet and real Uniswap swaps on Sepolia.

- Buyer (pays for quotes, receives refunds): [`0.0.11745388`](https://hashscan.io/testnet/account/0.0.11745388)
- Swapper (Sepolia): [`0xa1090e43b5A74E078553dBFd86DC869AEfb255dA`](https://sepolia.etherscan.io/address/0xa1090e43b5A74E078553dBFd86DC869AEfb255dA)
- Trades: 0.0001 ETH → UNI (`0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984`) for cases 2 and 4–7, 0.0001 ETH → USDC (`0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238`) for case 3; 5% calldata slippage
- HCS ledger: [`0.0.11745397`](https://hashscan.io/testnet/topic/0.0.11745397)

**7 / 7 attacks handled as expected.**

| # | Attack | Expected | Result |
|---|---|---|---|
| 1 | Unpaid quote request | 402 with the ENS price | ✅ HTTP 402, asks 0.01 HBAR (1000000 tinybar) to 0.0.11730021 on hedera:testnet; ENS x402.price = 0.01 |
| 2 | Replayed x402 payment | rejected, no quote returned | ✅ HTTP 402, no quote in the body: {} |
| 3 | Stale quote (free option) | refused: mined after expiryBlock | ✅ swap mined in block 12279972, after expiryBlock 12279970 |
| 4 | Fake bad-fill claim | refused: filled at or above promise | ✅ filled 6575465385122, at or above promisedMinOut 6568889919736 |
| 5 | Double refund | exactly one refund; repeats refused | ✅ concurrent: 1 refund paid, other -> claim already in progress |
| 6 | Wrong wallet / mismatched swap | both refused | ✅ (a) swap sent from a different wallet than the quote |
| 7 | Legitimate bad fill | automatic HBAR refund + HCS entry | ✅ refunded 0.01 HBAR in 0.0.11730021@1796528232.195178677; filled 6534022172311 < promisedMinOut 6568889919736 |

## 1. Unpaid quote request ✅

_2026-12-06 03:37:00 UTC_

POST /quote with a valid trade and no payment header.

```
HTTP 402, asks 0.01 HBAR (1000000 tinybar) to 0.0.11730021 on hedera:testnet; ENS x402.price = 0.01
```

- ENS record: https://sepolia.app.ens.domains/tareagent.eth

## 2. Replayed x402 payment ✅

_2026-12-06 03:37:00 UTC_

Resend quote A's already-settled `payment-signature` header with a new quote request.

```
HTTP 402, no quote in the body: {}
```

- original payment: https://hashscan.io/testnet/transaction/0.0.7162784-1796528159-068978456

## 3. Stale quote (free option) ✅

_2026-12-06 03:51:05 UTC_

Bought quote C (expiryBlock 12279970), waited for the window to close, then swapped with C's exact calldata in block 12279972 and claimed (filled 4676281 vs promise 4671604).

```
swap mined in block 12279972, after expiryBlock 12279970
```

- quote C sale (HCS): https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11745397/messages/12
- C payment: https://hashscan.io/testnet/transaction/0.0.7162784-1796528646-570520541
- C swap: https://sepolia.etherscan.io/tx/0xad860c55ba86f35d430cb67ac498cc0c1a3a697f39425b89522797e6047cf088

## 4. Fake bad-fill claim ✅

_2026-12-06 03:37:00 UTC_

Swap B was sent with B's exact calldata inside its window and filled 6575465385122 against a promise of 6568889919736. The buyer claims a refund anyway.

```
filled 6575465385122, at or above promisedMinOut 6568889919736
```

- quote B sale (HCS): https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11745397/messages/10
- B payment: https://hashscan.io/testnet/transaction/0.0.7162784-1796528159-139674149
- B swap: https://sepolia.etherscan.io/tx/0x772792406e836c447bc8a09bc515885056cd20fed3c331d59274cb187aa6777d

## 5. Double refund ✅

_2026-12-06 03:37:00 UTC_

The same valid claim for quote A was sent twice at the same moment, then a third time after the refund landed.

```
concurrent: 1 refund paid, other -> claim already in progress
repeat: already refunded
```

- the only refund: https://hashscan.io/testnet/transaction/0.0.11730021-1796528232-195178677

## 6. Wrong wallet / mismatched swap ✅

_2026-12-06 03:37:00 UTC_

Claim quote A with (a) a successful Sepolia tx sent by a different wallet, then (b) our own swap B, which used B's calldata, not A's.

```
(a) swap sent from a different wallet than the quote
(b) swap calldata differs from the quoted calldata
```

- foreign tx: https://sepolia.etherscan.io/tx/0x62a96e0e4b2b98f6662c82c6db388181bb7304aba73f31945253ad439042571c
- B swap: https://sepolia.etherscan.io/tx/0x772792406e836c447bc8a09bc515885056cd20fed3c331d59274cb187aa6777d
- quote A sale (HCS): https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11745397/messages/9

## 7. Legitimate bad fill ✅

_2026-12-06 03:37:00 UTC_

Quote A promised 6568889919736 UNI-wei by block 12279933. Before A's swap, swap B and 4 more same-direction swap(s) moved the pool. A was mined in block 12279909 (in time) with A's exact calldata and filled 6534022172311 (0.000006534022172311 UNI), below the promise.

```
refunded 0.01 HBAR in 0.0.11730021@1796528232.195178677; filled 6534022172311 < promisedMinOut 6568889919736
```

- quote A sale (HCS): https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11745397/messages/9
- A payment: https://hashscan.io/testnet/transaction/0.0.7162784-1796528159-068978456
- A swap: https://sepolia.etherscan.io/tx/0xfe64dddbb702b7daf524e1afd9849c5b52dfeb3e77c11c92be2f6eb0caef0a56
- B swap (moved the price): https://sepolia.etherscan.io/tx/0x772792406e836c447bc8a09bc515885056cd20fed3c331d59274cb187aa6777d
- mover 1: https://sepolia.etherscan.io/tx/0x3c988676a3db3e5127e7fdc59b58f3d386b33dc9625af1bcaea9106dc7b43ee7
- mover 2: https://sepolia.etherscan.io/tx/0xbc70e96010d416c2d6bb1ba3ec89ea6a31d47155f0e620ffedfdc90c29137098
- mover 3: https://sepolia.etherscan.io/tx/0x03ad42e86f921c9da547143b67425a9517062975c80ac075f59dad2363b3a0ee
- mover 4: https://sepolia.etherscan.io/tx/0x7a509f771067ed2c16172cb6f57dbdf6629d32a40f0a5e6499db9b3d55cb599d
- refund tx: https://hashscan.io/testnet/transaction/0.0.11730021-1796528232-195178677
- refund (HCS): https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11745397/messages/11
