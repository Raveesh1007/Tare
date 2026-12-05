const API = 'https://trade-api.gateway.uniswap.org/v1';

const headers = () => ({
  'x-api-key': process.env.UNISWAP_API_KEY,
  'content-type': 'application/json',
  accept: 'application/json',
  'x-universal-router-version': '2.0',
  // legacy approval path: no Permit2 signature, so /swap returns ready calldata
  'x-permit2-disabled': 'true',
  'x-agent-info': JSON.stringify({ integration_name: 'swap-integration', decision_origin: 'autonomous', version: '1.6.0' }),
});

async function call(path, body) {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw Object.assign(new Error(json.detail || json.errorCode || 'uniswap error'), { status: res.status });
  return json;
}

export async function getQuote({ chainId = 1, tokenIn, tokenOut, amount, swapper, slippage = 0.5 }) {
  // protocols without UNISWAPX keep routing CLASSIC: UniswapX has no price impact or router calldata
  const quoteRes = await call('/quote', {
    type: 'EXACT_INPUT',
    amount: String(amount),
    tokenInChainId: String(chainId),
    tokenOutChainId: String(chainId),
    tokenIn,
    tokenOut,
    swapper,
    slippageTolerance: slippage,
    routingPreference: 'BEST_PRICE',
    protocols: ['V2', 'V3', 'V4'],
  });

  // /swap wants the quote response spread in; no Permit2 -> omit permitData and signature
  const { permitData, permitTransaction, ...cleanQuote } = quoteRes;
  const { swap } = await call('/swap', cleanQuote);
  if (!swap?.data || swap.data === '0x') throw Object.assign(new Error('empty swap calldata, quote expired'), { status: 502 });

  const q = quoteRes.quote;
  const out = q.aggregatedOutputs?.find((o) => o.recipient?.toLowerCase() === swapper.toLowerCase()) ?? q.aggregatedOutputs?.[0];
  return {
    chainId,
    routing: quoteRes.routing,
    blockNumber: q.blockNumber,
    amountIn: q.input.amount,
    amountOut: q.output.amount,
    minOut: out?.minAmount ?? null,
    slippage: q.slippage,
    priceImpactBps: q.priceImpact == null ? null : Math.round(q.priceImpact * 100),
    gasFeeUSD: q.gasFeeUSD,
    gasUseEstimate: q.gasUseEstimate,
    route: q.routeString,
    tx: { to: swap.to, data: swap.data, value: swap.value, gasLimit: swap.gasLimit },
    txFailureReasons: q.txFailureReasons ?? [],
  };
}
