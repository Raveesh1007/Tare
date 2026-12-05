const API = 'https://trade-api.gateway.uniswap.org/v1';

export async function getQuote({ chainId = 1, tokenIn, tokenOut, amount, swapper, slippage = 0.5 }) {
  const res = await fetch(`${API}/quote`, {
    method: 'POST',
    headers: {
      'x-api-key': process.env.UNISWAP_API_KEY,
      'content-type': 'application/json',
      accept: 'application/json',
      // no permit2 signature needed, so /quote returns ready calldata
      'x-permit2-disabled': 'true',
    },
    body: JSON.stringify({
      type: 'EXACT_INPUT',
      amount: String(amount),
      tokenInChainId: chainId,
      tokenOutChainId: chainId,
      tokenIn,
      tokenOut,
      swapper,
      slippageTolerance: slippage,
      routingPreference: 'BEST_PRICE',
      protocols: ['V2', 'V3', 'V4'],
    }),
  });
  const body = await res.json();
  if (!res.ok) throw Object.assign(new Error(body.detail || body.errorCode || 'uniswap error'), { status: res.status });

  const q = body.quote;
  const out = q.aggregatedOutputs?.find((o) => o.recipient?.toLowerCase() === swapper.toLowerCase()) ?? q.aggregatedOutputs?.[0];
  return {
    chainId,
    blockNumber: q.blockNumber,
    amountIn: q.input.amount,
    amountOut: q.output.amount,
    minOut: out?.minAmount ?? null,
    slippage: q.slippage,
    priceImpactBps: Math.round(q.priceImpact * 100),
    gasFeeUSD: q.gasFeeUSD,
    gasUseEstimate: q.gasUseEstimate,
    route: q.routeString,
    tx: body.swapTransaction ? { to: body.swapTransaction.to, data: body.swapTransaction.data, value: body.swapTransaction.value } : null,
    txFailureReasons: q.txFailureReasons ?? [],
  };
}
