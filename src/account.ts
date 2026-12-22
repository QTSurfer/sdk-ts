import {
  getAccount as apiGetAccount,
  getAccountUsage as apiGetAccountUsage,
  listPlans,
  type Plan,
  type Account,
  type AccountUsage,
} from '@qtsurfer/api-client';
import { QTSError } from './errors';
import { requestFailed } from './internal/requestError';

/** Read the authenticated account's tier, resource/action grants, and limits. Scopes are reported, not enforced. */
export async function getAccount(): Promise<Account> {
  const { data, error, response } = await apiGetAccount();
  if (error) throw requestFailed('get account call', error, response);
  if (!data) throw new QTSError('Empty account response');
  return data;
}

/** Read the authenticated account's current resource and storage usage. */
export async function getAccountUsage(): Promise<AccountUsage> {
  const { data, error, response } = await apiGetAccountUsage();
  if (error) throw requestFailed('get account usage call', error, response);
  if (!data) throw new QTSError('Empty account-usage response');
  return data;
}


/** A plan catalogue snapshot and its HTTP cache metadata. */
export type PlansSnapshot =
  | { notModified: true; etag: string | undefined; cacheControl: string | undefined }
  | { notModified: false; etag: string | undefined; cacheControl: string | undefined; plans: Plan[] };

/** Read the public plan catalogue from smallest to largest. */
export async function getPlans(): Promise<Plan[]> {
  const snapshot = await getPlansConditional();
  if (snapshot.notModified) throw new QTSError('Unexpected 304 for an unconditional plan read');
  return snapshot.plans;
}

/** Read the public plan catalogue or confirm the cached copy still matches its ETag. */
export async function getPlansConditional(ifNoneMatch?: string): Promise<PlansSnapshot> {
  return readPlans(ifNoneMatch);
}

/** @internal */
export async function readPlans(
  ifNoneMatch?: string,
  transport?: { baseUrl: string; fetch?: typeof fetch },
): Promise<PlansSnapshot> {
  const { data, error, response } = await listPlans({
    ...transport,
    headers: {
      Authorization: null,
      ...(ifNoneMatch === undefined ? {} : { 'If-None-Match': ifNoneMatch }),
    },
  });
  const etag = response?.headers?.get('ETag') ?? undefined;
  const cacheControl = response?.headers?.get('Cache-Control') ?? undefined;
  if (response?.status === 304) return { notModified: true, etag, cacheControl };
  if (error || response?.ok === false) throw requestFailed('get plans call', error, response);
  if (!data) throw new QTSError('Empty plans response');
  return { notModified: false, etag, cacheControl, plans: data.plans };
}
