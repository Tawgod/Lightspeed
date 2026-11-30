// Isolated addon candidate only. No provider credentials or production fallback.
// Core/Security must approve exact origin and feature routes before admission.
export const TEST_CONFIG = Object.freeze({
  mode: 'isolated-test',
  origin: null,
  routes: Object.freeze({})
});
export function testDestination(feature, config = TEST_CONFIG) {
  if (config.mode !== 'isolated-test' || !config.origin ||
      !Object.hasOwn(config.routes, feature)) return null;
  const base = new URL(config.origin);
  if (base.protocol !== 'https:' || base.username || base.password ||
      base.href !== base.origin + '/' ||
      /(?:^|[.-])production(?:[.-]|$)/i.test(base.hostname)) return null;
  const path = config.routes[feature];
  if (typeof path !== 'string' || !path.startsWith('/') ||
      path.startsWith('//') || path.includes('\\')) return null;
  const destination = new URL(path, base);
  return destination.origin === base.origin ? destination.href : null;
}
