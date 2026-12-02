// ABOUTME: Resolves Kiro API regions and constructs current-service endpoints.
// ABOUTME: Keeps management and runtime host selection independent from request URLs.

const API_REGION_MAP: Record<string, string> = {
  'sa-east-1': 'us-east-1',
  'us-west-1': 'us-east-1',
  'us-west-2': 'us-east-1',
  'us-east-2': 'us-east-1',
  'ap-southeast-1': 'us-east-1',
  'ap-southeast-2': 'us-east-1',
  'ap-northeast-1': 'us-east-1',
  'ap-northeast-2': 'us-east-1',
  'ap-south-1': 'us-east-1',
  'eu-west-1': 'eu-central-1',
  'eu-west-2': 'eu-central-1',
  'eu-west-3': 'eu-central-1',
  'eu-north-1': 'eu-central-1',
  'eu-south-1': 'eu-central-1',
  'eu-south-2': 'eu-central-1',
  'eu-central-2': 'eu-central-1',
};

export interface KiroEndpoints {
  region: string;
  management: string;
  runtime: string;
}

/**
 * AWS region codes are case-insensitive as typed but lower-case in every
 * hostname. Applied wherever a region enters: login input, token files, the
 * web sign-in callback, profile ARNs, and stored credentials. Blank means none.
 */
export function normalizeRegion(region: string | null | undefined): string | undefined {
  const normalized = region?.trim().toLowerCase();
  return normalized && /^[a-z]{2}(?:-[a-z]+)+-\d+$/.test(normalized) ? normalized : undefined;
}

export function resolveApiRegion(ssoRegion: string | undefined): string {
  const region = normalizeRegion(ssoRegion);
  if (!region) return 'us-east-1';
  return Object.hasOwn(API_REGION_MAP, region) ? API_REGION_MAP[region]! : region;
}

export function kiroOidcEndpoint(region: string): string {
  const normalized = normalizeRegion(region);
  if (!normalized) throw new Error('Invalid Kiro SSO region.');
  return `https://oidc.${normalized}.amazonaws.com`;
}

export function getKiroEndpoints(region: string): KiroEndpoints {
  region = resolveApiRegion(region);
  return {
    region,
    management: `https://management.${region}.kiro.dev/`,
    runtime: `https://runtime.${region}.kiro.dev/`,
  };
}

/**
 * A Kiro profile is owned by one region and its ARN carries that region. The
 * runtime API rejects a profile ARN issued in another region with a generic
 * `Improperly formed request.`, so runtime host selection has to follow the
 * profile rather than the SSO-derived region: an Identity Center instance in
 * us-east-1 can own a profile in eu-central-1.
 */
export function getKiroRegionFromProfileArn(profileArn: string | undefined): string | undefined {
  if (!profileArn) return undefined;
  const region = normalizeRegion(profileArn.split(':')[3]);
  return region && /^[a-z]{2}(?:-[a-z]+)+-\d$/.test(region) ? region : undefined;
}

export function getKiroRegionFromEndpoint(endpoint: string): string | undefined {
  try {
    const [service, region, ...suffix] = new URL(endpoint).hostname.split('.');
    const domain = suffix.join('.');
    if ((service === 'management' || service === 'runtime') && domain === 'kiro.dev') return region;
    return undefined;
  } catch {
    return undefined;
  }
}
