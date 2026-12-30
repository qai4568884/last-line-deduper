import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

const name = readdirSync(inputDir).find((f) => f.endsWith(".in"));
if (!name) throw new Error("no .in file in input directory");
const buf = readFileSync(join(inputDir, name));
const n = buf.length;

// Collect line start offsets (line i is buf[starts[i] .. starts[i+1]-1), LF excluded).
// One byte scan beats per-line indexOf calls when lines are short.
let cap = Math.min(Math.max(1024, n >> 2), 2097152);
let starts = new Int32Array(cap + 1);
let lines = 0;
starts[lines++] = 0;
for (let i = 0; i < n; i++) {
  if (buf[i] === 10 && i + 1 < n) {
    if (lines === cap) {
      const bigger = new Int32Array(cap * 2 + 1);
      bigger.set(starts);
      starts = bigger;
      cap *= 2;
    }
    starts[lines++] = i + 1;
  }
}
starts[lines] = n; // sentinel so end = starts[i+1] - 1 works for the last line too

// Open-addressing hash table: slot -> line index + 1 (0 = empty).
let tableSize = 1024;
while (tableSize < lines * 2) tableSize <<= 1;
const mask = tableSize - 1;
const table = new Int32Array(tableSize);

const kept = new Int32Array(lines); // kept line indices, in reverse output order
let keptCount = 0;
let outSize = 0;

for (let i = lines - 1; i >= 0; i--) {
  const start = starts[i];
  const end = starts[i + 1] - 1;
  const len = end - start;

  // cyrb53-style dual hash over the exact bytes.
  let h1 = 0xdeadbeef ^ len;
  let h2 = 0x41c6ce57 ^ len;
  for (let j = start; j < end; j++) {
    const b = buf[j];
    h1 = Math.imul(h1 ^ b, 2654435761);
    h2 = Math.imul(h2 ^ b, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  let slot = (h1 ^ h2) & mask;
  for (;;) {
    const entry = table[slot];
    if (entry === 0) {
      table[slot] = i + 1;
      kept[keptCount++] = i;
      outSize += len + 1;
      break;
    }
    const other = entry - 1;
    const oStart = starts[other];
    if (starts[other + 1] - 1 - oStart === len) {
      let equal = true;
      for (let j = 0; j < len; j++) {
        if (buf[start + j] !== buf[oStart + j]) { equal = false; break; }
      }
      if (equal) break; // duplicate of a later line: drop
    }
    slot = (slot + 1) & mask;
  }
}

const out = Buffer.allocUnsafe(outSize);
let o = 0;
for (let k = keptCount - 1; k >= 0; k--) {
  const i = kept[k];
  const start = starts[i];
  const end = starts[i + 1] - 1;
  for (let j = start; j < end; j++) out[o++] = buf[j]; // manual copy beats buf.copy for short lines
  out[o++] = 10;
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, name.slice(0, -3) + ".out"), out);
