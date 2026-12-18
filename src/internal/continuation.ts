import { QTSError } from '../errors';

type NextPage = { _links?: { next?: unknown } };

/** Read the next query from a HAL link, keeping the request on the original endpoint. */
export function continuationQuery<Query>(
  page: NextPage,
  numericFields: readonly string[],
  booleanFields: readonly string[] = [],
): Query | undefined {
  const next = page._links?.next;
  if (typeof next !== 'object' || next === null || !('href' in next)) return undefined;
  const href = next.href;
  if (typeof href !== 'string' || !href) return undefined;
  const params = new URL(href, 'https://api.qtsurfer.invalid').searchParams;
  if (!params.get('cursor')) throw new QTSError('Continuation link has no cursor');
  return Object.fromEntries([...params].map(([key, value]) => {
    if (numericFields.includes(key)) return [key, Number(value)];
    if (booleanFields.includes(key)) return [key, value === 'true'];
    return [key, value];
  })) as Query;
}
