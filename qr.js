/* Minimal QR encoder: byte mode, error correction L, versions 1–10, mask 0.
   Any decoder accepts a fixed mask, so no mask scoring is needed. */
(function () {
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

  function genPoly(deg) {
    let p = [1];
    for (let i = 0; i < deg; i++) {
      const q = new Array(p.length + 1).fill(0);
      for (let j = 0; j < p.length; j++) {
        q[j] ^= p[j];
        q[j + 1] ^= mul(p[j], EXP[i]);
      }
      p = q;
    }
    return p;
  }

  function rs(data, ecLen) {
    const g = genPoly(ecLen);
    const res = new Uint8Array(data.length + ecLen);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const f = res[i];
      if (!f) continue;
      for (let j = 0; j < g.length; j++) res[i + j] ^= mul(g[j], f);
    }
    return res.slice(data.length);
  }

  // version: [data codewords, ec per block, block data sizes]
  const SPEC = {
    1: [19, 7, [19]],
    2: [34, 10, [34]],
    3: [55, 15, [55]],
    4: [80, 20, [80]],
    5: [108, 26, [108]],
    6: [136, 18, [68, 68]],
    7: [156, 20, [78, 78]],
    8: [194, 24, [97, 97]],
    9: [232, 30, [116, 116]],
    10: [274, 18, [68, 68, 69, 69]]
  };
  const ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
    6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
  };
  const VERSION_BITS = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };

  function matrix(text) {
    const bytes = new TextEncoder().encode(text);
    let version = 0;
    for (let v = 1; v <= 10; v++) {
      const need = Math.ceil((4 + (v < 10 ? 8 : 16) + bytes.length * 8) / 8);
      if (need <= SPEC[v][0]) { version = v; break; }
    }
    if (!version) throw new Error('Too long for this QR encoder');

    const [dataCw, ecPerBlock, blockSizes] = SPEC[version];
    const size = version * 4 + 17;
    const m = Array.from({ length: size }, () => new Uint8Array(size));
    const used = Array.from({ length: size }, () => new Uint8Array(size));
    const set = (r, c, v) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      m[r][c] = v ? 1 : 0;
      used[r][c] = 1;
    };

    const finder = (r0, c0) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
          set(r0 + r, c0 + c, inside && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)));
        }
      }
    };
    finder(0, 0);
    finder(0, size - 7);
    finder(size - 7, 0);

    for (let i = 8; i < size - 8; i++) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }

    const centers = ALIGN[version];
    for (const r0 of centers) {
      for (const c0 of centers) {
        if ((r0 === 6 && c0 === 6) || (r0 === 6 && c0 === size - 7) || (r0 === size - 7 && c0 === 6)) continue;
        for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) set(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
      }
    }

    // format info: ECC L (01) + mask 0, BCH(15,5) then the fixed XOR mask
    let d = 1 << 3;
    let v = d << 10;
    for (let i = 14; i >= 10; i--) if ((v >> i) & 1) v ^= 0x537 << (i - 10);
    const fmt = ((d << 10) | v) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const bit = (fmt >> i) & 1;
      if (i < 6) set(i, 8, bit);
      else if (i < 8) set(i + 1, 8, bit);
      else set(size - 15 + i, 8, bit);

      if (i < 8) set(8, size - i - 1, bit);
      else if (i < 9) set(8, 15 - i, bit);
      else set(8, 15 - i - 1, bit);
    }
    set(size - 8, 8, 1);

    if (version >= 7) {
      const bits = VERSION_BITS[version];
      for (let i = 0; i < 18; i++) {
        const bit = (bits >> i) & 1;
        const a = Math.floor(i / 3);
        const b = i % 3;
        set(a, size - 11 + b, bit);
        set(size - 11 + b, a, bit);
      }
    }

    // bit stream: mode, length, payload, terminator, padding
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    put(4, 4);
    put(bytes.length, version < 10 ? 8 : 16);
    for (const b of bytes) put(b, 8);
    const cap = dataCw * 8;
    for (let i = 0; i < 4 && bits.length < cap; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      data.push(byte);
    }
    for (let i = 0; data.length < dataCw; i++) data.push(i % 2 ? 0x11 : 0xec);

    const blocks = [];
    const ecBlocks = [];
    let at = 0;
    for (const len of blockSizes) {
      const chunk = Uint8Array.from(data.slice(at, at + len));
      at += len;
      blocks.push(chunk);
      ecBlocks.push(rs(chunk, ecPerBlock));
    }
    const codewords = [];
    const maxLen = Math.max(...blockSizes);
    for (let i = 0; i < maxLen; i++) for (const b of blocks) if (i < b.length) codewords.push(b[i]);
    for (let i = 0; i < ecPerBlock; i++) for (const b of ecBlocks) codewords.push(b[i]);

    // zigzag placement, skipping function modules, with mask 0 ((r + c) even flips)
    let idx = 0;
    const total = codewords.length * 8;
    let col = size - 1;
    let up = true;
    while (col > 0) {
      if (col === 6) col--;
      for (let i = 0; i < size; i++) {
        const row = up ? size - 1 - i : i;
        for (let c = 0; c < 2; c++) {
          const x = col - c;
          if (used[row][x]) continue;
          let bit = 0;
          if (idx < total) bit = (codewords[idx >> 3] >> (7 - (idx & 7))) & 1;
          idx++;
          if ((row + x) % 2 === 0) bit ^= 1;
          m[row][x] = bit;
        }
      }
      up = !up;
      col -= 2;
    }
    return m;
  }

  function draw(canvas, text, px) {
    const m = matrix(text);
    const n = m.length;
    const quiet = 4;
    const scale = Math.max(2, Math.floor(px / (n + quiet * 2)));
    const side = (n + quiet * 2) * scale;
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, side, side);
    ctx.fillStyle = '#000';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (m[r][c]) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
      }
    }
    return m;
  }

  window.QR = { matrix, draw };
})();
