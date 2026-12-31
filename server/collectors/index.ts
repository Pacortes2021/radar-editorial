import type { CollectorFeedStatus, FeedConfig, RawCollectedItem, UserProfile } from '../../shared/types.js';
import { buildWatchlistYahooFeedUrl } from '../markets.js';
import { collectSingleFeed } from './rss.js';

async function mapWithConcurrency<T, R>(
  list: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(list.length);
  let cursor = 0;
  async function worker() {
    while (cursor < list.length) {
      const idx = cursor++;
      results[idx] = await fn(list[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, () => worker()));
  return results;
}

export async function collectAllFeeds(
  profile: UserProfile,
  maxItemsPerFeed = 10,
): Promise<{
  items: RawCollectedItem[];
  statuses: CollectorFeedStatus[];
}> {
  const activeFeeds: FeedConfig[] = profile.feeds.filter(
    (feed) => feed.enabled && feed.url.trim() && profile.sections[feed.section]?.enabled,
  );

  // Dynamically include Yahoo Finance RSS for watched US/ADR stocks
  if (profile.sections.bolsa?.enabled && profile.watchlist.length > 0) {
    const yahooUrl = buildWatchlistYahooFeedUrl(profile.watchlist);
    if (yahooUrl && !activeFeeds.some((f) => f.url === yahooUrl)) {
      activeFeeds.push({
        id: 'yahoo-watchlist',
        name: 'Yahoo Finance (Watchlist)',
        url: yahooUrl,
        section: 'bolsa',
        enabled: true,
      });
    }
  }

  if (activeFeeds.length === 0) {
    return { items: [], statuses: [] };
  }

  const results = await mapWithConcurrency(activeFeeds, 8, (feed) =>
    collectSingleFeed(feed, maxItemsPerFeed),
  );

  const items: RawCollectedItem[] = [];
  const statuses: CollectorFeedStatus[] = [];

  for (const res of results) {
    items.push(...res.items);
    statuses.push(res.status);
  }

  return { items, statuses };
}
