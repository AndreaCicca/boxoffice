const BASE_PATH = './data/top50';

/**
 * Fetch the index of synced Cinecittà News Top 50 weekend PDFs.
 * @param {{ signal?: AbortSignal }} options
 * @returns {Promise<Array>}
 */
export async function fetchTop50Index({ signal } = {}) {
  try {
    const res = await fetch(`${BASE_PATH}/index.json`, { signal });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    return [];
  }
}

/**
 * Fetch a single parsed Top 50 weekend JSON by id (e.g. "2026-11-05_2026-11-08").
 * @param {string} id
 * @param {{ signal?: AbortSignal }} options
 * @returns {Promise<object | null>}
 */
export async function fetchTop50Weekend(id, { signal } = {}) {
  const res = await fetch(`${BASE_PATH}/${encodeURIComponent(id)}.json`, { signal });
  if (!res.ok) {
    throw new Error(`Impossibile caricare i dati Top 50 (${res.status})`);
  }
  return res.json();
}

/**
 * Load multiple Top 50 weekend files in chronological order for multi-weekend charts.
 * @param {Array<{ id: string }>} indexItems
 * @param {{ signal?: AbortSignal }} options
 * @returns {Promise<Array>}
 */
export async function fetchTop50Archive(indexItems, { signal } = {}) {
  const ordered = [...indexItems].sort((a, b) => a.to.localeCompare(b.to));
  const payloads = await Promise.all(
    ordered.map((entry) => fetchTop50Weekend(entry.id, { signal }).catch(() => null))
  );
  return payloads.filter(Boolean);
}
