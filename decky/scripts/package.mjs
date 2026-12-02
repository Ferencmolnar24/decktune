// Builds out/DeckTune.zip in the layout Decky installs from ("Install plugin from URL" or from a
// zip): a DeckTune/ folder with dist/index.js, package.json, plugin.json, main.py, README and LICENSE.
// A small zip writer keeps this free of extra tools on any OS.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = ['dist/index.js', 'package.json', 'plugin.json', 'main.py', 'README.md', 'LICENSE'];

const table = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const local = [];
const central = [];
let offset = 0;
const entries = [['DeckTune/', null], ['DeckTune/dist/', null], ...files.map((f) => [`DeckTune/${f}`, readFileSync(join(root, f))])];
for (const [name, data] of entries) {
  const nameBuf = Buffer.from(name, 'utf8');
  const raw = data ?? Buffer.alloc(0);
  const packed = data ? deflateRawSync(raw) : raw;
  const method = data ? 8 : 0;
  const crc = crc32(raw);
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0);
  head.writeUInt16LE(20, 4);
  head.writeUInt16LE(0x0800, 6); // UTF-8 names
  head.writeUInt16LE(method, 8);
  head.writeUInt32LE(0x00210000, 10); // 1980-01-01, so builds are reproducible
  head.writeUInt32LE(crc, 14);
  head.writeUInt32LE(packed.length, 18);
  head.writeUInt32LE(raw.length, 22);
  head.writeUInt16LE(nameBuf.length, 26);
  local.push(head, nameBuf, packed);

  const dir = Buffer.alloc(46);
  dir.writeUInt32LE(0x02014b50, 0);
  dir.writeUInt16LE(0x031e, 4); // made by Unix, so the permissions below apply
  dir.writeUInt16LE(20, 6);
  dir.writeUInt16LE(0x0800, 8);
  dir.writeUInt16LE(method, 10);
  dir.writeUInt32LE(0x00210000, 12);
  dir.writeUInt32LE(crc, 16);
  dir.writeUInt32LE(packed.length, 20);
  dir.writeUInt32LE(raw.length, 24);
  dir.writeUInt16LE(nameBuf.length, 28);
  dir.writeUInt32LE(((data ? 0o100644 : 0o040755) << 16) >>> 0, 38);
  dir.writeUInt32LE(offset, 42);
  central.push(dir, nameBuf);
  offset += head.length + nameBuf.length + packed.length;
}
const centralBuf = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(entries.length, 8);
end.writeUInt16LE(entries.length, 10);
end.writeUInt32LE(centralBuf.length, 12);
end.writeUInt32LE(offset, 16);

mkdirSync(join(root, 'out'), { recursive: true });
const zip = Buffer.concat([...local, centralBuf, end]);
writeFileSync(join(root, 'out', 'DeckTune.zip'), zip);
console.log(`out/DeckTune.zip: ${entries.length} entries, ${zip.length} bytes`);
