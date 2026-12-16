/* The least of the ZIP format a 3MF package needs: each file stored as it is, with its
 * checksum, and the directory at the end. */

export interface ZipEntry {
  /** ASCII, with `/` between folders. */
  path: string;
  bytes: Uint8Array;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, i) => {
  let value = i;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** 1 January 1980, the earliest date the format states, so a part exports the same bytes every time. */
const DATE = (1 << 5) | 1;

export function zip(entries: ZipEntry[]): Uint8Array<ArrayBuffer> {
  const name = (entry: ZipEntry) => new TextEncoder().encode(entry.path);
  const size = entries.reduce((total, entry) => total + 30 + 46 + 2 * name(entry).length + entry.bytes.length, 22);
  const out = new Uint8Array(size), view = new DataView(out.buffer);
  let at = 0;
  const u16 = (value: number) => { view.setUint16(at, value, true); at += 2; };
  const u32 = (value: number) => { view.setUint32(at, value, true); at += 4; };
  const raw = (bytes: Uint8Array) => { out.set(bytes, at); at += bytes.length; };
  /** The fields a file's own header and its directory entry share. */
  const describe = (entry: ZipEntry, crc: number) => {
    u16(20); u16(0); u16(0); // version needed, flags, stored
    u16(0); u16(DATE);
    u32(crc); u32(entry.bytes.length); u32(entry.bytes.length);
    u16(name(entry).length); u16(0); // no extra field
  };

  const written = entries.map(entry => {
    const offset = at, crc = crc32(entry.bytes);
    u32(0x04034b50);
    describe(entry, crc);
    raw(name(entry));
    raw(entry.bytes);
    return { entry, offset, crc };
  });
  const directory = at;
  for (const { entry, offset, crc } of written) {
    u32(0x02014b50);
    u16(20);
    describe(entry, crc);
    u16(0); u16(0); u16(0); u32(0); // comment, disk, internal and external attributes
    u32(offset);
    raw(name(entry));
  }
  const length = at - directory;
  u32(0x06054b50);
  u16(0); u16(0); u16(entries.length); u16(entries.length);
  u32(length); u32(directory); u16(0);
  return out;
}
