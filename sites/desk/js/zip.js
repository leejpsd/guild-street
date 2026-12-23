// A store-only zip writer (T28 part D, "Move to my own address"): no compression, CRC-32,
// UTF-8 file names, no library. Pure: bytes in, bytes out, so Node tests read the result back
// (tests/t28d.test.mjs). The format is PKWARE's APPNOTE.TXT: for each file a local header and
// the bytes, then the central directory and its end record. No ZIP64: the shop's site is
// about 2 MB, far under the 4 GiB and 65,535-file limits, which are refused, not worked round.

/**
 * Writes zip archives that store their files as they are.
 */
export class Zip {
  /**
   * The CRC-32 table (polynomial 0xEDB88320), made once.
   */
  static TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  /**
   * General purpose flag bit 11: the name is UTF-8.
   */
  static UTF8 = 0x0800;

  /**
   * The CRC-32 of some bytes.
   *
   * :param bytes: A Uint8Array.
   * :return: The CRC, an unsigned 32-bit number.
   */
  static crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = Zip.TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  /**
   * A moment as MS-DOS time and date (local time, two-second steps, 1980 to 2107).
   *
   * :param when: A Date.
   * :return: {time, date}.
   */
  static dosTime(when) {
    const year = Math.min(Math.max(when.getFullYear(), 1980), 2107);
    return {
      time: (when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2),
      date: ((year - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(),
    };
  }

  /**
   * Make an archive that stores these files.
   *
   * :param entries: [{name, data}]: a path with "/" separators (no leading "/", no "..", no
   *   backslash), and a string (written as UTF-8) or a Uint8Array.
   * :param when: The Date every file is stamped with.
   * :return: The archive, a Uint8Array.
   * :raises Error: For a bad or repeated name, or an archive too big for a plain zip.
   */
  static store(entries, when) {
    const encoder = new TextEncoder();
    const {time, date} = Zip.dosTime(when);
    const seen = new Set();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const entry of entries) {
      const name = String(entry.name);
      if (!name || name.startsWith("/") || name.includes("\\") || name.split("/").some((part) => part === "" || part === "." || part === "..") || seen.has(name)) {
        throw new Error(`The zip cannot hold a file named "${name}".`);
      }
      seen.add(name);
      const nameBytes = encoder.encode(name);
      const data = typeof entry.data === "string" ? encoder.encode(entry.data) : entry.data;
      const crc = Zip.crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034B50, true);
      local.setUint16(4, 10, true);
      local.setUint16(6, Zip.UTF8, true);
      local.setUint16(8, 0, true);
      local.setUint16(10, time, true);
      local.setUint16(12, date, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true);
      local.setUint16(28, 0, true);
      const head = new DataView(new ArrayBuffer(46));
      head.setUint32(0, 0x02014B50, true);
      head.setUint16(4, 20, true);
      head.setUint16(6, 10, true);
      head.setUint16(8, Zip.UTF8, true);
      head.setUint16(10, 0, true);
      head.setUint16(12, time, true);
      head.setUint16(14, date, true);
      head.setUint32(16, crc, true);
      head.setUint32(20, data.length, true);
      head.setUint32(24, data.length, true);
      head.setUint16(28, nameBytes.length, true);
      head.setUint32(42, offset, true);
      parts.push(new Uint8Array(local.buffer), nameBytes, data);
      central.push(new Uint8Array(head.buffer), nameBytes);
      offset += 30 + nameBytes.length + data.length;
      if (offset > 0xFFFFFFFF) {
        throw new Error("The files are too big for one zip.");
      }
    }
    if (seen.size > 0xFFFF) {
      throw new Error("There are too many files for one zip.");
    }
    const size = central.reduce((total, part) => total + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054B50, true);
    end.setUint16(8, seen.size, true);
    end.setUint16(10, seen.size, true);
    end.setUint32(12, size, true);
    end.setUint32(16, offset, true);
    const out = new Uint8Array(offset + size + 22);
    let at = 0;
    for (const part of [...parts, ...central, new Uint8Array(end.buffer)]) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }
}
