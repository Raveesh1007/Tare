// Pricing panel for the ledger page: shows the live inputs of price = max(floor, avg cost per sale x (1 + margin))
// and replays the ledger to draw how the price moved.
import { $, hbar, priceCurve } from '/live.js';

const rows = (pairs) => pairs.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');

export function renderPricing(msgs, s, { margin, floor }) {
  const avg = s.sales.length ? s.cost / s.sales.length : 0;
  const costPrice = avg * (1 + margin);
  const driven = costPrice > floor;
  $('pricing').innerHTML = rows([
    ['costs on the ledger', `${hbar(s.cost)} <span class="muted">(${s.costs.length} entries)</span>`],
    ['sales', s.sales.length],
    ['average cost per sale', hbar(avg)],
    ['margin', `${+(margin * 100).toFixed(1)}%`],
    ['cost-based price', `${hbar(costPrice)} <span class="muted">avg × (1 + margin)</span>`],
    ['price floor', hbar(floor)],
    ['price set', `<b>${hbar(Math.max(floor, costPrice))}</b> ${driven ? '<span class="pos">· driven by costs</span>' : '<span class="neg">· pinned at the floor, costs are below it</span>'}`],
  ]);

  // price after each sale or cost: floor dashed, cost-based price grey, price set orange, cost entries as dots
  const pts = priceCurve(msgs, { margin, floor });
  const W = 560, H = 150, pad = 8;
  const top = Math.max(floor * 1.6, ...pts.map((p) => p.price * 1.15));
  const x = (i) => pad + (pts.length < 2 ? (W - 2 * pad) / 2 : (i * (W - 2 * pad)) / (pts.length - 1));
  const y = (v) => H - pad - (v / top) * (H - 2 * pad);
  const line = (key) => pts.map((p, i) => `${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const dots = pts.map((p, i) => (p.kind === 'cost' ? `<circle cx="${x(i)}" cy="${y(p.price)}" r="4" fill="#ffa24c"/>` : '')).join('');
  $('curve').innerHTML = pts.length
    ? `<line x1="${pad}" x2="${W - pad}" y1="${y(floor)}" y2="${y(floor)}" stroke="#5f5f5f" stroke-dasharray="4 4"/>
       <text x="${W - pad}" y="${y(floor) - 6}" text-anchor="end" fill="#8d8d8d" font-size="11" font-family="monospace">floor ${hbar(floor)}</text>
       <polyline points="${line('costPrice')}" fill="none" stroke="#5f5f5f" stroke-width="1.5"/>
       <polyline points="${line('price')}" fill="none" stroke="#f26b1d" stroke-width="2.5"/>
       ${dots}
       <text x="${pad}" y="14" fill="#8d8d8d" font-size="11" font-family="monospace">orange: price set · grey: cost-based price · dots: cost entries</text>`
    : '<text x="20" y="80" fill="#8d8d8d" font-size="13">no sales yet</text>';
}
