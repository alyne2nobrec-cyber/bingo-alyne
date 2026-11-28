/**
 * Pure TypeScript RFC 7914 scrypt implementation (zero external dependencies,
 * works synchronously in both HTTP LAN and HTTPS browsers, bit-for-bit
 * compatible with Node.js `crypto.scryptSync(password, salt, dkLen)`).
 */

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function sha256(msg: Uint8Array): Uint8Array {
  const bitLen = msg.length * 8;
  const paddedLen = Math.ceil((msg.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(W[i - 15], 7) ^ rotr32(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr32(W[i - 2], 17) ^ rotr32(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + W[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) {
    outView.setUint32(i * 4, H[i], false);
  }
  return out;
}

function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
  const blockSize = 64;
  const k = key.length > blockSize ? sha256(key) : key;
  const ipad = new Uint8Array(blockSize + data.length);
  const opad = new Uint8Array(blockSize + 32);
  ipad.fill(0x36, 0, blockSize);
  opad.fill(0x5c, 0, blockSize);
  for (let i = 0; i < k.length; i += 1) {
    ipad[i] ^= k[i];
    opad[i] ^= k[i];
  }
  ipad.set(data, blockSize);
  opad.set(sha256(ipad), blockSize);
  return sha256(opad);
}

function pbkdf2Sha256OneIter(
  password: Uint8Array,
  salt: Uint8Array,
  dkLen: number,
): Uint8Array {
  const blocks = Math.ceil(dkLen / 32);
  const out = new Uint8Array(blocks * 32);
  const saltAndIdx = new Uint8Array(salt.length + 4);
  saltAndIdx.set(salt);
  const idxView = new DataView(saltAndIdx.buffer);

  for (let i = 1; i <= blocks; i += 1) {
    idxView.setUint32(salt.length, i, false);
    const u1 = hmacSha256(password, saltAndIdx);
    out.set(u1, (i - 1) * 32);
  }
  return out.subarray(0, dkLen);
}

function rotl32(a: number, b: number): number {
  return (a << b) | (a >>> (32 - b));
}

function salsa20_8(B: Uint32Array, x: Uint32Array): void {
  x.set(B);
  for (let i = 0; i < 8; i += 2) {
    x[4] ^= rotl32((x[0] + x[12]) | 0, 7);
    x[8] ^= rotl32((x[4] + x[0]) | 0, 9);
    x[12] ^= rotl32((x[8] + x[4]) | 0, 13);
    x[0] ^= rotl32((x[12] + x[8]) | 0, 18);

    x[9] ^= rotl32((x[5] + x[1]) | 0, 7);
    x[13] ^= rotl32((x[9] + x[5]) | 0, 9);
    x[1] ^= rotl32((x[13] + x[9]) | 0, 13);
    x[5] ^= rotl32((x[1] + x[13]) | 0, 18);

    x[14] ^= rotl32((x[10] + x[6]) | 0, 7);
    x[2] ^= rotl32((x[14] + x[10]) | 0, 9);
    x[6] ^= rotl32((x[2] + x[14]) | 0, 13);
    x[10] ^= rotl32((x[6] + x[2]) | 0, 18);

    x[3] ^= rotl32((x[15] + x[11]) | 0, 7);
    x[7] ^= rotl32((x[3] + x[15]) | 0, 9);
    x[11] ^= rotl32((x[7] + x[3]) | 0, 13);
    x[15] ^= rotl32((x[11] + x[7]) | 0, 18);

    x[1] ^= rotl32((x[0] + x[3]) | 0, 7);
    x[2] ^= rotl32((x[1] + x[0]) | 0, 9);
    x[3] ^= rotl32((x[2] + x[1]) | 0, 13);
    x[0] ^= rotl32((x[3] + x[2]) | 0, 18);

    x[6] ^= rotl32((x[5] + x[4]) | 0, 7);
    x[7] ^= rotl32((x[6] + x[5]) | 0, 9);
    x[4] ^= rotl32((x[7] + x[6]) | 0, 13);
    x[5] ^= rotl32((x[4] + x[7]) | 0, 18);

    x[11] ^= rotl32((x[10] + x[9]) | 0, 7);
    x[8] ^= rotl32((x[11] + x[10]) | 0, 9);
    x[9] ^= rotl32((x[8] + x[11]) | 0, 13);
    x[10] ^= rotl32((x[9] + x[8]) | 0, 18);

    x[12] ^= rotl32((x[15] + x[14]) | 0, 7);
    x[13] ^= rotl32((x[12] + x[15]) | 0, 9);
    x[14] ^= rotl32((x[13] + x[12]) | 0, 13);
    x[15] ^= rotl32((x[14] + x[13]) | 0, 18);
  }
  for (let i = 0; i < 16; i += 1) {
    B[i] = (B[i] + x[i]) >>> 0;
  }
}

function blockMix(
  B: Uint32Array,
  bOffset: number,
  Y: Uint32Array,
  yOffset: number,
  r: number,
  X: Uint32Array,
  scratch: Uint32Array,
): void {
  const twoR = 2 * r;
  X.set(B.subarray(bOffset + (twoR - 1) * 16, bOffset + twoR * 16));
  for (let i = 0; i < twoR; i += 1) {
    const srcOff = bOffset + i * 16;
    for (let k = 0; k < 16; k += 1) {
      X[k] ^= B[srcOff + k];
    }
    salsa20_8(X, scratch);
    const dstBlock = (i & 1) === 0 ? i >> 1 : r + (i >> 1);
    Y.set(X, yOffset + dstBlock * 16);
  }
}

function roMix(
  B: Uint32Array,
  bOffset: number,
  r: number,
  N: number,
  V: Uint32Array,
  Y: Uint32Array,
  X: Uint32Array,
  scratch: Uint32Array,
): void {
  const blockWords = 32 * r;
  Y.set(B.subarray(bOffset, bOffset + blockWords));

  for (let i = 0; i < N; i += 1) {
    V.set(Y.subarray(0, blockWords), i * blockWords);
    blockMix(Y, 0, Y, blockWords, r, X, scratch);
    Y.set(Y.subarray(blockWords, 2 * blockWords), 0);
  }

  for (let i = 0; i < N; i += 1) {
    const j = (Y[blockWords - 16] >>> 0) & (N - 1);
    const vOff = j * blockWords;
    for (let k = 0; k < blockWords; k += 1) {
      Y[k] ^= V[vOff + k];
    }
    blockMix(Y, 0, Y, blockWords, r, X, scratch);
    Y.set(Y.subarray(blockWords, 2 * blockWords), 0);
  }

  B.set(Y.subarray(0, blockWords), bOffset);
}

export function syncScrypt(
  password: Uint8Array,
  salt: Uint8Array,
  N = 16384,
  r = 8,
  p = 1,
  dkLen = 64,
): Uint8Array {
  const blockBytes = 128 * r;
  const BBytes = pbkdf2Sha256OneIter(password, salt, p * blockBytes);
  const BView = new DataView(BBytes.buffer, BBytes.byteOffset, BBytes.byteLength);
  const BWords = new Uint32Array(p * 32 * r);
  for (let i = 0; i < BWords.length; i += 1) {
    BWords[i] = BView.getUint32(i * 4, true);
  }

  const V = new Uint32Array(N * 32 * r);
  const Y = new Uint32Array(64 * r);
  const X = new Uint32Array(16);
  const scratch = new Uint32Array(16);

  for (let i = 0; i < p; i += 1) {
    roMix(BWords, i * 32 * r, r, N, V, Y, X, scratch);
  }

  for (let i = 0; i < BWords.length; i += 1) {
    BView.setUint32(i * 4, BWords[i], true);
  }

  return pbkdf2Sha256OneIter(password, BBytes, dkLen);
}
