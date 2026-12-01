// Timeclock-owned, unmounted pool configuration candidate. No network or DB access.
// Runtime role/privilege verification and transport approval remain commissioning gates.
const deny = () => { throw new Error('Restricted identity database configuration invalid.'); };
function parse(value) {
  if (typeof value !== 'string' || value.trim() !== value) return deny();
  let url;
  try { url = new URL(value); } catch { return deny(); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname ||
      !url.username || !url.password || !/^\/[A-Za-z0-9_-]+$/.test(url.pathname) || url.hash ||
      url.search) return deny();
  let user;
  try { user = decodeURIComponent(url.username); } catch { return deny(); }
  if (!user || user.includes('\0')) return deny();
  return {url, user, database:url.pathname.slice(1), port:url.port || '5432'};
}
// Proposed names; no environment values are installed by this module.
// Only a separately provisioned role on the same canonical DB is accepted.
export function buildRestrictedIdentityPoolOptions(environment = {}) {
  if (environment.HC_SECURE_IDENTITY_ENABLED !== 'true') return null;
  const primary = parse(environment.DATABASE_URL);
  const restricted = parse(environment.HC_SECURE_IDENTITY_DATABASE_URL);
  const ca = environment.HC_SECURE_IDENTITY_DATABASE_CA;
  if (primary.user === restricted.user || primary.database !== restricted.database ||
      primary.url.hostname !== restricted.url.hostname || primary.port !== restricted.port ||
      typeof ca !== 'string' || !ca.startsWith('-----BEGIN CERTIFICATE-----') ||
      !ca.trimEnd().endsWith('-----END CERTIFICATE-----')) return deny();
  // Explicit TLS; no URL query overrides or inheritance from the attendance pool.
  return {connectionString:environment.HC_SECURE_IDENTITY_DATABASE_URL,
    ssl:{ca,rejectUnauthorized:true}, max:2, connectionTimeoutMillis:1000,
    statement_timeout:1000, lock_timeout:500, query_timeout:1000, idleTimeoutMillis:10000,
    application_name:'hc-secure-timeclock-identity'};
}
