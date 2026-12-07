const ALLOWED_CHAIN_IDS = new Set(['solana:devnet', 'solana:mainnet', 'solana:testnet']);

export function normalizeAuthOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('AUTH_ORIGIN must be a valid URL');
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('AUTH_ORIGIN must be a clean origin without credentials, path, query or fragment');
  }
  const localHttp = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  if (url.protocol !== 'https:' && !localHttp) {
    throw new Error('AUTH_ORIGIN must use HTTPS, except localhost or 127.0.0.1 HTTP');
  }
  return url.origin;
}

export function normalizeAuthChainId(value = 'solana:devnet'): string {
  if (!ALLOWED_CHAIN_IDS.has(value)) {
    throw new Error('AUTH_CHAIN_ID must be solana:devnet, solana:mainnet or solana:testnet');
  }
  return value;
}
