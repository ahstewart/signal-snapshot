/**
 * Legacy "Export dashboard" flow: computes a filtered analytics slice in the worker and hands it to
 * createDashboardHtml. To be replaced by Snapshots v2 (Phase 3).
 */
import type { Filters, IndividualStatsData, User } from '../core/types';
import { getAnalyticsClient } from '../worker/client';
import { createDashboardHtml } from './export';

export async function exportDashboardHtml(
  filters: Filters,
  fileBase: string,
  onProgress: (pct: number, status: string) => void,
): Promise<void> {
  const client = await getAnalyticsClient();
  onProgress(5, 'Analyzing…');
  const analytics = await client.analytics(filters);
  onProgress(30, 'Finding participants…');
  let users: User[] = await client.users(filters);
  if (!filters.conversationIds?.length) {
    // Whole-database export: limit per-person stats to the most active people.
    const top = new Set([...analytics.topUsersByMessageCount, ...analytics.topUsersByReactionCount].map((u) => u.name));
    users = users.filter((u) => top.has(u.name)).slice(0, 50);
  }

  const individualStats: Record<string, IndividualStatsData> = {};
  for (let i = 0; i < users.length; i++) {
    onProgress(30 + Math.floor((i / Math.max(users.length, 1)) * 60), `Analyzing person ${i + 1} of ${users.length}…`);
    individualStats[users[i].id] = await client.individualStats(users[i].id, filters);
  }

  onProgress(95, 'Creating HTML file…');
  const html = createDashboardHtml(analytics, individualStats, users);
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileBase}-analytics.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  onProgress(100, 'Done');
}
