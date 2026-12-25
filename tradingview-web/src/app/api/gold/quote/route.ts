import { NextResponse } from 'next/server';

const SWISSQUOTE_XAU_URL =
  'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD';

interface SpreadProfilePrice {
  spreadProfile?: string;
  bid?: number;
  ask?: number;
}

interface SwissquoteQuoteEntry {
  spreadProfilePrices?: SpreadProfilePrice[];
  ts?: number;
}

export async function GET() {
  try {
    const res = await fetch(SWISSQUOTE_XAU_URL, {
      cache: 'no-store',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      return NextResponse.json({ error: `Upstream status ${res.status}` }, { status: 502 });
    }

    const entries = (await res.json()) as SwissquoteQuoteEntry[];
    const entry = Array.isArray(entries) ? entries[0] : undefined;
    const profiles = entry?.spreadProfilePrices ?? [];
    if (profiles.length === 0) {
      return NextResponse.json({ error: 'No quote profiles returned' }, { status: 502 });
    }

    const chosen =
      profiles.find((p) => p.spreadProfile?.toLowerCase() === 'prime') ?? profiles[0];
    const bid = Number(chosen.bid ?? 0);
    const ask = Number(chosen.ask ?? 0);
    if (!(bid > 0 && ask > 0)) {
      return NextResponse.json({ error: 'Invalid bid/ask quote' }, { status: 502 });
    }

    const price = Number(((bid + ask) / 2).toFixed(2));
    const ts = Number(entry?.ts ?? Date.now());

    return NextResponse.json(
      { symbol: 'XAUUSD', price, bid, ask, ts },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Gold quote feed unavailable' }, { status: 502 });
  }
}
