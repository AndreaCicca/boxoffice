import type { Top50IndexItem, Top50WeekendPayload } from '../types/boxoffice.ts';

const BASE_PATH = './data/top50';

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'AbortError'
    : err instanceof Error && err.name === 'AbortError';
}

export interface Top50FetchOptions {
  signal?: AbortSignal;
}

/**
 * Fetch the index of synced Cinecittà News Top 50 weekend PDFs.
 */
export async function fetchTop50Index({
  signal
}: Top50FetchOptions = {}): Promise<Top50IndexItem[]> {
  try {
    const res = await fetch(`${BASE_PATH}/index.json`, { signal });
    if (!res.ok) return [];
    const data: unknown = await res.json();
    return Array.isArray(data) ? (data as Top50IndexItem[]) : [];
  } catch (err) {
    if (isAbortError(err)) throw err;
    return [];
  }
}

/**
 * Fetch a single parsed Top 50 weekend JSON by id (e.g. "2026-11-05_2026-11-08").
 */
export async function fetchTop50Weekend(
  id: string,
  { signal }: Top50FetchOptions = {}
): Promise<Top50WeekendPayload> {
  const res = await fetch(`${BASE_PATH}/${encodeURIComponent(id)}.json`, { signal });
  if (!res.ok) {
    throw new Error(`Impossibile caricare i dati Top 50 (${res.status})`);
  }
  return (await res.json()) as Top50WeekendPayload;
}

/**
 * Load multiple Top 50 weekend files in chronological order for multi-weekend charts.
 */
export async function fetchTop50Archive(
  indexItems: Pick<Top50IndexItem, 'id' | 'to'>[],
  { signal }: Top50FetchOptions = {}
): Promise<Top50WeekendPayload[]> {
  const ordered = [...indexItems].sort((a, b) => a.to.localeCompare(b.to));
  const payloads = await Promise.all(
    ordered.map((entry) => fetchTop50Weekend(entry.id, { signal }).catch(() => null))
  );
  return payloads.filter((item): item is Top50WeekendPayload => item !== null);
}
