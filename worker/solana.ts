const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function isSolanaAddress(address: unknown): address is string {
  if (typeof address !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return false;

  let value = 0n;
  for (const character of address) {
    value = value * 58n + BigInt(BASE58.indexOf(character));
  }

  const leadingZeros = address.match(/^1*/)?.[0].length ?? 0;
  const decodedBytes = value === 0n ? 0 : Math.ceil(value.toString(16).length / 2);
  return leadingZeros + decodedBytes === 32;
}
