/**
 * Shared compact encoding utilities for Gauss share codes
 * (`GAUSS-RGB1:...`, `GAUSS-PROF1:...`) using base64url + deflate-raw.
 */

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function deflateBytes(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([new Uint8Array(input)])
      .stream()
      .pipeThrough(new CompressionStream('deflate-raw'));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

export async function inflateBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser does not support decompressing share codes');
  }
  const stream = new Blob([new Uint8Array(input)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

export class BinWriter {
  private buf: number[] = [];

  u8(v: number): void {
    this.buf.push(v & 0xff);
  }

  u16(v: number): void {
    this.buf.push(v & 0xff, (v >>> 8) & 0xff);
  }

  u32(v: number): void {
    const u = v >>> 0;
    this.buf.push(u & 0xff, (u >>> 8) & 0xff, (u >>> 16) & 0xff, (u >>> 24) & 0xff);
  }

  varint(v: number): void {
    let u = v >>> 0;
    while (u >= 0x80) {
      this.buf.push((u & 0x7f) | 0x80);
      u >>>= 7;
    }
    this.buf.push(u);
  }

  str(s: string): void {
    const bytes = utf8Encoder.encode(s);
    this.varint(bytes.length);
    for (let i = 0; i < bytes.length; i++) this.buf.push(bytes[i]);
  }

  raw(bytes: ArrayLike<number>): void {
    for (let i = 0; i < bytes.length; i++) this.buf.push(bytes[i] & 0xff);
  }

  finish(): Uint8Array {
    return new Uint8Array(this.buf);
  }
}

export class BinReader {
  private pos = 0;
  constructor(private readonly data: Uint8Array) {}

  get remaining(): number {
    return this.data.length - this.pos;
  }

  u8(): number {
    if (this.pos >= this.data.length) throw new Error('Unexpected end of share code');
    return this.data[this.pos++];
  }

  u16(): number {
    const lo = this.u8();
    const hi = this.u8();
    return lo | (hi << 8);
  }

  u32(): number {
    const b0 = this.u8();
    const b1 = this.u8();
    const b2 = this.u8();
    const b3 = this.u8();
    return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
  }

  varint(): number {
    let result = 0;
    let shift = 0;
    while (shift <= 28) {
      const b = this.u8();
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) return result >>> 0;
      shift += 7;
    }
    throw new Error('Malformed varint in share code');
  }

  str(): string {
    const len = this.varint();
    if (len > this.remaining) throw new Error('Truncated string in share code');
    const slice = this.data.subarray(this.pos, this.pos + len);
    this.pos += len;
    return utf8Decoder.decode(slice);
  }
}
