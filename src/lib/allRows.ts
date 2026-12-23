/** The database answers with at most this many rows at a time. */
const PAGE = 1000;

/** Every row of a read, however many there are. `page` must put the rows in one fixed order. Stops at the first error. */
export async function allRows<E>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: E | null }>): Promise<{ data: unknown[]; error: E | null }> {
  const data: unknown[] = [];
  for (;;) {
    const res = await page(data.length, data.length + PAGE - 1);
    if (res.error) return { data: [], error: res.error };
    const rows = (res.data ?? []) as unknown[];
    data.push(...rows);
    if (rows.length < PAGE) return { data, error: null };
  }
}
