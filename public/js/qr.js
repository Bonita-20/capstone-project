/**
 * Vendored pure-JS QR Code encoder (ISO/IEC 18004, Byte mode, ECC Level M, Versions 1-10).
 * Zero dependencies, works in both browser ES modules and Node.js.
 */

// Version capacities for ECC Level M: [totalCodewords, ecCodewordsPerBlock, numBlocks]
const VERSION_INFO_M = [
  null,
  [26, 10, 1],    // v1: 16 data bytes (21x21)
  [44, 16, 1],    // v2: 28 data bytes (25x25)
  [70, 26, 1],    // v3: 44 data bytes (29x29)
  [100, 18, 2],   // v4: 64 data bytes (33x33)
  [134, 24, 2],   // v5: 86 data bytes (37x37)
  [172, 16, 4],   // v6: 108 data bytes (41x41)
  [196, 18, 4],   // v7: 124 data bytes (45x45)
  [242, 22, 4],   // v8: 154 data bytes (49x49)
  [292, 22, 5],   // v9: 182 data bytes (53x53)
  [346, 26, 5],   // v10: 216 data bytes (57x57)
];

// Alignment pattern center coordinates per version (v1..v10)
const ALIGNMENT_POSITIONS = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// Version information bitstrings for versions 7..10
const VERSION_BITS = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
};

// Format info strings for ECC Level M (00) and masks 0..7 (already XOR'd with 0x5412)
const FORMAT_BITS_M = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0,
];

// GF(256) exp/log tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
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
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j += 1) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return rem;
}

function pickVersion(byteLength) {
  for (let v = 1; v < VERSION_INFO_M.length; v += 1) {
    const [totalCw, ecPerBlock, numBlocks] = VERSION_INFO_M[v];
    const dataCw = totalCw - ecPerBlock * numBlocks;
    const countBits = v <= 9 ? 8 : 16;
    const headerBits = 4 + countBits;
    const maxBytes = Math.floor((dataCw * 8 - headerBits) / 8);
    if (byteLength <= maxBytes) {
      return v;
    }
  }
  throw new Error('Data too long for QR encoder (max ~213 bytes)');
}

function encodeDataCodewords(bytes, version) {
  const [totalCw, ecPerBlock, numBlocks] = VERSION_INFO_M[version];
  const dataCw = totalCw - ecPerBlock * numBlocks;
  const bits = [];

  const pushBits = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) {
      bits.push((value >>> i) & 1);
    }
  };

  // Mode indicator: 0100 (Byte)
  pushBits(0b0100, 4);
  // Character count
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  // Payload bytes
  for (const b of bytes) {
    pushBits(b, 8);
  }
  // Terminator (up to 4 zero bits)
  const capacityBits = dataCw * 8;
  const termLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, termLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) {
      val = (val << 1) | bits[i + j];
    }
    codewords.push(val);
  }

  // Pad codewords 0xEC, 0x11 alternating
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < dataCw) {
    codewords.push(padBytes[padIdx % 2]);
    padIdx += 1;
  }

  // Split into blocks (some versions have 2 groups: short and long blocks)
  const shortBlockLen = Math.floor(dataCw / numBlocks);
  const numLongBlocks = dataCw % numBlocks;
  const numShortBlocks = numBlocks - numLongBlocks;

  const dataBlocks = [];
  const eccBlocks = [];
  let offset = 0;
  for (let b = 0; b < numBlocks; b += 1) {
    const len = b < numShortBlocks ? shortBlockLen : shortBlockLen + 1;
    const block = codewords.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(block);
    eccBlocks.push(rsComputeEcc(block, ecPerBlock));
  }

  // Interleave data codewords, then ECC codewords
  const interleaved = [];
  const maxDataLen = shortBlockLen + (numLongBlocks > 0 ? 1 : 0);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) interleaved.push(block[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (const block of eccBlocks) {
      interleaved.push(block[i]);
    }
  }

  return interleaved;
}

function buildMatrix(version, codewords) {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunction[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (row, col) => {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const r = row + dy;
        const c = col + dx;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = ALIGNMENT_POSITIONS[version];
  for (const rCenter of centers) {
    for (const cCenter of centers) {
      if (isFunction[rCenter][cCenter]) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFunc(rCenter + dy, cCenter + dx, dist !== 1);
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = size - 8; i < size; i += 1) {
    setFunc(8, i, false);
    setFunc(i, 8, false);
  }
  setFunc(size - 8, 8, true); // dark module

  // Version info for v >= 7
  if (version >= 7) {
    const vBits = VERSION_BITS[version];
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place data bits in zig-zag order
  const allBits = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i -= 1) {
      allBits.push((cw >>> i) & 1);
    }
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j += 1) {
        const c = right - j;
        if (!isFunction[r][c]) {
          modules[r][c] = bitIdx < allBits.length ? allBits[bitIdx] : 0;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }

  // Pick best mask (0..7)
  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = null;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = modules.map((row) => row.slice());
    applyMask(candidate, isFunction, mask);
    writeFormatBits(candidate, FORMAT_BITS_M[mask]);
    const score = computePenalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return { size, version, mask: bestMask, modules: bestModules };
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMask(modules, isFunction, mask) {
  const size = modules.length;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!isFunction[r][c] && maskCondition(mask, r, c)) {
        modules[r][c] ^= 1;
      }
    }
  }
}

function writeFormatBits(modules, formatBits) {
  const size = modules.length;
  // Top-left copy (MSB = bit 14)
  for (let i = 0; i <= 5; i += 1) modules[8][i] = (formatBits >>> (14 - i)) & 1;
  modules[8][7] = (formatBits >>> 8) & 1;
  modules[8][8] = (formatBits >>> 7) & 1;
  modules[7][8] = (formatBits >>> 6) & 1;
  for (let i = 0; i <= 5; i += 1) modules[5 - i][8] = (formatBits >>> (5 - i)) & 1;

  // Bottom-left and top-right copy
  for (let i = 0; i <= 6; i += 1) modules[size - 1 - i][8] = (formatBits >>> (14 - i)) & 1;
  for (let i = 0; i <= 7; i += 1) modules[8][size - 8 + i] = (formatBits >>> (7 - i)) & 1;
}

function computePenalty(modules) {
  const size = modules.length;
  let penalty = 0;

  // Rule 1: adjacent modules in row/column of same color
  for (let r = 0; r < size; r += 1) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const color = modules[r][c];
      if (
        color === modules[r][c + 1] &&
        color === modules[r + 1][c] &&
        color === modules[r + 1][c + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 4: dark ratio balance
  let dark = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) dark += 1;
    }
  }
  const total = size * size;
  const deviation = Math.abs(Math.floor((dark * 100) / total) - 50);
  penalty += Math.floor(deviation / 5) * 10;

  return penalty;
}

export function encodeQr(text) {
  const bytes = new TextEncoder().encode(String(text));
  const version = pickVersion(bytes.length);
  const codewords = encodeDataCodewords(bytes, version);
  return buildMatrix(version, codewords);
}

/**
 * Renders a QR code as an SVG DOM element using createElementNS (no innerHTML).
 */
export function renderQrSvg(text, { pixelSize = 180, margin = 4 } = {}) {
  const { size, modules } = encodeQr(text);
  const viewSize = size + margin * 2;
  const svgNs = 'http://www.w3.org/2000/svg';

  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', `0 0 ${viewSize} ${viewSize}`);
  svg.setAttribute('width', String(pixelSize));
  svg.setAttribute('height', String(pixelSize));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Ticket QR code');
  svg.setAttribute('shape-rendering', 'crispEdges');

  const bg = document.createElementNS(svgNs, 'rect');
  bg.setAttribute('width', String(viewSize));
  bg.setAttribute('height', String(viewSize));
  bg.setAttribute('fill', '#ffffff');
  svg.appendChild(bg);

  let d = '';
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c] === 1) {
        d += `M${c + margin},${r + margin}h1v1h-1z`;
      }
    }
  }

  const path = document.createElementNS(svgNs, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#111827');
  svg.appendChild(path);

  return svg;
}
