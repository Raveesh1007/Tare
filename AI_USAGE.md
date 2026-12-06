# AI usage

Tare was built with Claude Code (Anthropic) as a pair programmer, directed by the author.

**What the AI did:** drafted most of the Express/x402 server, the Uniswap Trading API client, the HCS ledger, the refund guarantee, the ENS/ERC-8004 registration scripts, the MCP buyer server, the dashboard, and the README and docs.

**What the author did:** chose the idea, prize tracks and scope (including cutting the credit line), set the economic model and pricing rule, funded and operated the Hedera/Sepolia accounts, ran every live transaction, reviewed and committed the code, and decided what to cut.

**Verification:** nothing in `docs/ATTACKS.md` is AI-written prose standing in for a result. Each row is produced by `scripts/attack-gallery.js` against the deployed server and links to real transactions (HashScan, Etherscan) and HCS sequence numbers.

**Agent at runtime:** Tare itself does not call an LLM. Pricing, quoting, refunds and ledger writes are deterministic code.
