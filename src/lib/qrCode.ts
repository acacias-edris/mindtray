/**
 * Compact zero-dependency offline QR Code matrix encoder (Byte mode, ECC Level L).
 * Ensures `/r/:roomId#<seed>` QR sheets never touch external image APIs or leak
 * Referer headers. Supports Versions 1–6 (up to 134 UTF-8 bytes — plenty for
 * room invite links like `https://mindtray.app/r/<22-char>#<22-char>`).
 */

export interface QrMatrix {
  size: number;
  modules: boolean[][];
}

// Capacity & RS parameters for ECC Level L, Versions 1..6
const QR_VERSIONS: ReadonlyArray<{
  version: number;
  size: number;
  dataCodewords: number;
  ecCodewords: number;
  numBlocks: number;
  alignmentCenters: readonly number[];
}> = [
  { version: 1, size: 21, dataCodewords: 19, ecCodewords: 7, numBlocks: 1, alignmentCenters: [] },
  { version: 2, size: 25, dataCodewords: 34, ecCodewords: 10, numBlocks: 1, alignmentCenters: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, ecCodewords: 15, numBlocks: 1, alignmentCenters: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, ecCodewords: 20, numBlocks: 1, alignmentCenters: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, ecCodewords: 26, numBlocks: 1, alignmentCenters: [6, 30] },
  { version: 6, size: 41, dataCodewords: 136, ecCodewords: 18, numBlocks: 2, alignmentCenters: [6, 34] },
];

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const msg = new Uint8Array(data.length + ecCount);
  msg.set(data);

  for (let i = 0; i < data.length; i += 1) {
    const coef = msg[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) {
        msg[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return msg.slice(data.length);
}

function pushBits(bits: number[], value: number, length: number): void {
  for (let i = length - 1; i >= 0; i -= 1) {
    bits.push((value >>> i) & 1);
  }
}

function encodeDataCodewords(bytes: Uint8Array, dataCodewords: number): Uint8Array {
  const bits: number[] = [];
  // Byte mode indicator: 0100
  pushBits(bits, 0b0100, 4);
  // Character count (8 bits for versions 1-9 in byte mode)
  pushBits(bits, bytes.length, 8);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bits, bytes[i], 8);
  }
  const maxBits = dataCodewords * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(bits, 0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(dataCodewords);
  let idx = 0;
  for (let i = 0; i < bits.length && idx < dataCodewords; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) {
      byte = (byte << 1) | bits[i + b];
    }
    codewords[idx] = byte;
    idx += 1;
  }

  let padToggle = true;
  while (idx < dataCodewords) {
    codewords[idx] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
    idx += 1;
  }
  return codewords;
}

function interleaveBlocks(
  data: Uint8Array,
  ecCodewords: number,
  numBlocks: number,
): Uint8Array {
  if (numBlocks === 1) {
    const ecc = rsComputeEcc(data, ecCodewords);
    const out = new Uint8Array(data.length + ecc.length);
    out.set(data, 0);
    out.set(ecc, data.length);
    return out;
  }

  const blockLen = Math.floor(data.length / numBlocks);
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  for (let b = 0; b < numBlocks; b += 1) {
    const slice = data.slice(b * blockLen, (b + 1) * blockLen);
    dataBlocks.push(slice);
    eccBlocks.push(rsComputeEcc(slice, ecCodewords));
  }

  const out = new Uint8Array(data.length + ecCodewords * numBlocks);
  let pos = 0;
  for (let i = 0; i < blockLen; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) {
      out[pos++] = dataBlocks[b][i];
    }
  }
  for (let i = 0; i < ecCodewords; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) {
      out[pos++] = eccBlocks[b][i];
    }
  }
  return out;
}

function placeFinder(
  modules: boolean[][],
  isFunction: boolean[][],
  row: number,
  col: number,
): void {
  const size = modules.length;
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const r = row + dy;
      const c = col + dx;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
      const onBorder = inOuter && (dy === 0 || dy === 6 || dx === 0 || dx === 6);
      const inCore = dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4;
      modules[r][c] = onBorder || inCore;
      isFunction[r][c] = true;
    }
  }
}

function placeAlignment(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number,
): void {
  if (isFunction[centerRow][centerCol]) return;
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const r = centerRow + dy;
      const c = centerCol + dx;
      const isEdge = Math.abs(dy) === 2 || Math.abs(dx) === 2;
      const isCenter = dy === 0 && dx === 0;
      modules[r][c] = isEdge || isCenter;
      isFunction[r][c] = true;
    }
  }
}

function computeFormatBits(maskId: number): number {
  // ECC Level L = 01
  const data = (0b01 << 3) | maskId;
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function writeFormatInfo(
  modules: boolean[][],
  isFunction: boolean[][],
  maskId: number,
): void {
  const size = modules.length;
  const bits = computeFormatBits(maskId);

  const bit = (i: number) => ((bits >>> i) & 1) === 1;

  for (let i = 0; i <= 5; i += 1) {
    modules[8][i] = bit(14 - i);
    isFunction[8][i] = true;
  }
  modules[8][7] = bit(8);
  isFunction[8][7] = true;
  modules[8][8] = bit(7);
  isFunction[8][8] = true;
  modules[7][8] = bit(6);
  isFunction[7][8] = true;
  for (let i = 9; i <= 14; i += 1) {
    modules[14 - i][8] = bit(14 - i);
    isFunction[14 - i][8] = true;
  }

  for (let i = 0; i <= 6; i += 1) {
    modules[size - 1 - i][8] = bit(14 - i);
    isFunction[size - 1 - i][8] = true;
  }
  modules[size - 8][8] = true; // dark module
  isFunction[size - 8][8] = true;
  for (let i = 7; i <= 14; i += 1) {
    modules[8][size - 15 + i] = bit(14 - i);
    isFunction[8][size - 15 + i] = true;
  }
}

export function encodeQrMatrix(text: string): QrMatrix | null {
  const bytes = new TextEncoder().encode(text);
  const spec = QR_VERSIONS.find((v) => bytes.length <= v.dataCodewords - 2);
  if (!spec) return null;

  const { size, dataCodewords, ecCodewords, numBlocks, alignmentCenters } = spec;
  const data = encodeDataCodewords(bytes, dataCodewords);
  const stream = interleaveBlocks(data, ecCodewords, numBlocks);

  const modules: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );

  // Finder patterns
  placeFinder(modules, isFunction, 0, 0);
  placeFinder(modules, isFunction, 0, size - 7);
  placeFinder(modules, isFunction, size - 7, 0);

  // Alignment patterns
  for (const r of alignmentCenters) {
    for (const c of alignmentCenters) {
      placeAlignment(modules, isFunction, r, c);
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    modules[6][i] = dark;
    isFunction[6][i] = true;
    modules[i][6] = dark;
    isFunction[i][6] = true;
  }

  // Reserve format info area using mask 0 (fixed clean checkerboard-friendly mask)
  const maskId = 0;
  writeFormatInfo(modules, isFunction, maskId);

  // Place data bits in zig-zag columns from bottom-right
  const totalBits = stream.length * 8;
  let bitIdx = 0;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (isFunction[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          const byte = stream[bitIdx >>> 3];
          dark = ((byte >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx += 1;
        }
        // Mask 0: (r + c) % 2 === 0
        if ((r + c) % 2 === 0) dark = !dark;
        modules[r][c] = dark;
      }
    }
    upward = !upward;
  }

  return { size, modules };
}
