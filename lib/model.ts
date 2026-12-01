export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

// A protocol that carries token evidence, or is sold through a centralized venue, is not a
// pre-token candidate. Watchlist protocols are exempt: the watchlist is the floor, and its rows
// are always kept even if a record carries a token.
function hasTokenEvidence(p: SnapshotProtocol): boolean {
  const hasGeckoId = typeof p.gecko_id === 'string' && p.gecko_id.length > 0;
  const hasSymbol = typeof p.symbol === 'string' && p.symbol.length > 0;
  const hasMarketCap = p.mcap_usd !== null && p.mcap_usd !== undefined;
  return hasGeckoId || hasSymbol || hasMarketCap;
}

function isExcludedCandidate(p: SnapshotProtocol): boolean {
  const category = (p.category || '').toLowerCase();
  return hasTokenEvidence(p) || category.includes('cex') || category.includes('centralized');
}

interface RadarCandidate {
  protocol: SnapshotProtocol;
  isWatchlist: boolean;
  value: number;
  excluded: boolean;
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export function computeImpliedValue(p: SnapshotProtocol, isWatchlist: boolean, asOfDate?: string): number {
  const tvl = typeof p.tvl_usd === 'number' && !isNaN(p.tvl_usd) ? Math.max(0, p.tvl_usd) : 0;
  let base = tvl * 0.45;

  if (isWatchlist) {
    base *= 2.8;
  }

  // Category multiplier based on protocol sector airdrop potential
  const cat = (p.category || '').toLowerCase();
  let catMultiplier = 1.0;
  if (cat.includes('restaking') || cat.includes('derivatives') || cat.includes('lending') || cat.includes('cdp') || cat.includes('yield')) {
    catMultiplier = 1.2;
  } else if (cat.includes('dex') || cat.includes('amm') || cat.includes('liquidity')) {
    catMultiplier = 1.1;
  } else if (cat.includes('bridge') || cat.includes('cross chain')) {
    catMultiplier = 1.05;
  }
  base *= catMultiplier;

  // Chain breadth multiplier
  const chainCount = Array.isArray(p.chains) ? p.chains.length : 1;
  const chainMultiplier = 1.0 + Math.min(chainCount * 0.04, 0.25);
  base *= chainMultiplier;

  // 7d Change momentum factor with robust null handling
  const change7d = typeof p.change_7d === 'number' && !isNaN(p.change_7d) ? p.change_7d : 0;
  const momentumFactor = 1.0 + Math.min(Math.max(change7d / 100, -0.4), 2.2);
  base *= momentumFactor;

  // Age / duration since listing factor
  if (p.listed_at) {
    const refTime = asOfDate ? new Date(asOfDate).getTime() : new Date('2026-11-13').getTime();
    const listedTime = new Date(p.listed_at).getTime();
    if (!isNaN(listedTime)) {
      const days = (refTime - listedTime) / (1000 * 60 * 60 * 24);
      if (days > 0) {
        const ageFactor = Math.min(Math.max(days / 150, 0.85), 3.2);
        base *= ageFactor;
      }
    }
  }

  return Math.max(25000, Math.min(Math.round(base), 999999999999));
}

export function generateFarmSteps(p: SnapshotProtocol): string[] {
  const chainsStr = p.chains && p.chains.length ? p.chains.slice(0, 3).join(', ') : 'Ethereum, Solana';
  const catStr = p.category ? p.category.toLowerCase() : 'DeFi';
  
  return [
    `Initialize your secure Web3 wallet and bridge required assets (USDC, ETH, or SOL) across primary supported networks (${chainsStr}) with an estimated gas cost of $5-$15.`,
    `Deposit liquidity or interact with core ${catStr} smart contracts on ${p.name}, maintaining active position depth for a minimum duration of 30-60 days to qualify for tier-1 snapshot snapshots.`,
    `Engage in secondary protocol features including borrowing, staking, or cross-chain routing to maximize multi-vector retroactive point accrual multipliers.`,
    `Participate in governance discussions, join the official Discord/community channels, and cast votes on active DAO proposals to secure active contributor status.`,
    `Monitor position health, TVL changes, and reward allocation metrics weekly via the Token Radar dashboard analytics panel.`
  ];
}

export function buildRadarBoard(snapshot: Snapshot, targetRows = 200): BoardRow[] {
  const watchlistSet = new Set(snapshot.watchlist);
  const candidates: RadarCandidate[] = [];

  for (const p of snapshot.protocols) {
    const isWatch = watchlistSet.has(p.slug);
    candidates.push({
      protocol: p,
      isWatchlist: isWatch,
      value: computeImpliedValue(p, isWatch, snapshot.as_of),
      excluded: !isWatch && isExcludedCandidate(p)
    });
  }

  // Ensure all watchlist protocols are included
  const includedSlugs = new Set<string>();
  const selected: RadarCandidate[] = [];

  for (const c of candidates) {
    if (c.isWatchlist) {
      selected.push(c);
      includedSlugs.add(c.protocol.slug);
    }
  }

  // Fill the rest of the board with pre-token, non-watchlist candidates by value.
  const eligible = candidates
    .filter(c => !includedSlugs.has(c.protocol.slug) && !c.excluded)
    .sort((a, b) => b.value - a.value);
  const excluded = candidates
    .filter(c => !includedSlugs.has(c.protocol.slug) && c.excluded)
    .sort((a, b) => b.value - a.value);

  for (const c of eligible) {
    if (selected.length >= targetRows) break;
    selected.push(c);
  }

  // If the eligible pool cannot fill the board, use excluded protocols in value order and say so.
  let backfilled = 0;
  for (const c of excluded) {
    if (selected.length >= targetRows) break;
    selected.push(c);
    backfilled++;
  }
  if (backfilled > 0) {
    console.error(`[TokenRadar] Board shortage: backfilled ${backfilled} token-bearing or centralized protocol(s) with values to reach ${targetRows} rows.`);
  }

  // Sort all selected by value descending
  selected.sort((a, b) => b.value - a.value);

  const rows: BoardRow[] = [];
  for (let i = 0; i < selected.length; i++) {
    const item = selected[i]!;
    rows.push({
      slug: item.protocol.slug,
      name: item.protocol.name,
      rank: i + 1,
      implied_value_usd: item.value,
      farm_steps: generateFarmSteps(item.protocol)
    });
  }

  return rows;
}

export interface RadarStats {
  totalRows: number;
  watchlistCount: number;
  nonWatchlistCount: number;
  totalImpliedValue: number;
  averageTvl: number;
  topSector: string;
  maxImpliedValue: number;
}

export function calculateRadarStats(snapshot: Snapshot, rows: BoardRow[]): RadarStats {
  const watchlistSet = new Set(snapshot.watchlist);
  let watchlistCount = 0;
  let totalImpliedValue = 0;
  let totalTvl = 0;
  let maxImpliedValue = 0;
  const sectorCounts: Record<string, number> = {};

  const protocolMap = new Map(snapshot.protocols.map(p => [p.slug, p]));

  for (const r of rows) {
    if (watchlistSet.has(r.slug)) {
      watchlistCount++;
    }
    totalImpliedValue += r.implied_value_usd;
    if (r.implied_value_usd > maxImpliedValue) {
      maxImpliedValue = r.implied_value_usd;
    }
    const proto = protocolMap.get(r.slug);
    if (proto) {
      totalTvl += proto.tvl_usd;
      const cat = proto.category || 'General';
      sectorCounts[cat] = (sectorCounts[cat] || 0) + 1;
    }
  }

  let topSector = 'DeFi';
  let maxCount = 0;
  for (const [cat, count] of Object.entries(sectorCounts)) {
    if (count > maxCount) {
      maxCount = count;
      topSector = cat;
    }
  }

  return {
    totalRows: rows.length,
    watchlistCount,
    nonWatchlistCount: rows.length - watchlistCount,
    totalImpliedValue,
    averageTvl: rows.length ? Math.round(totalTvl / rows.length) : 0,
    topSector,
    maxImpliedValue
  };
}


