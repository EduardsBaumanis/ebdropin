const defaultRandomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

const WORKSHOP_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const BOOKING_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function uniqueId(alphabet, length, prefix, existing, randomBytes) {
  for (;;) {
    const bytes = randomBytes(length);
    let id = prefix;
    for (let i = 0; i < length; i++) id += alphabet[bytes[i] % alphabet.length];
    if (!existing.has(id)) return id;
  }
}

export function newWorkshopId(existing, randomBytes = defaultRandomBytes) {
  return uniqueId(WORKSHOP_ALPHABET, 6, 'w-', existing, randomBytes);
}

export function newBookingId(existing, randomBytes = defaultRandomBytes) {
  return uniqueId(BOOKING_ALPHABET, 5, '', existing, randomBytes);
}

export function newCancelToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(s) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
