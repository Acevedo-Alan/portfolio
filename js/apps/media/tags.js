/*
 * apps/media/tags.js — reads the ID3v2 tag at the start of an MP3 the visitor opens: title, artist,
 * album and the cover picture. Only the tag's bytes are read (not the whole song), all in the
 * browser: nothing is uploaded. Anything that isn't an ID3v2.2–2.4 tag returns null, and the
 * player falls back to the file name.
 */

const MAX_TAG = 8 * 1024 * 1024;              // a tag with a huge picture: read no more than this

const syncsafe = (b, i) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
const plain32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

/** Text in one of ID3's four encodings (0 Latin-1, 1 UTF-16 with BOM, 2 UTF-16BE, 3 UTF-8), up to its terminator. */
function decodeText(bytes, encoding) {
  const label = ['latin1', 'utf-16', 'utf-16be', 'utf-8'][encoding] || 'latin1';
  let end = bytes.length;
  if (encoding === 1 || encoding === 2) {
    for (let i = 0; i + 1 < bytes.length; i += 2) if (bytes[i] === 0 && bytes[i + 1] === 0) { end = i; break; }
  } else {
    const zero = bytes.indexOf(0);
    if (zero >= 0) end = zero;
  }
  return new TextDecoder(label).decode(bytes.subarray(0, end)).replace(/^﻿/, '').trim();
}

/** Where a terminated string in `encoding` ends (the index after its terminator). */
function skipString(bytes, from, encoding) {
  if (encoding === 1 || encoding === 2) {
    for (let i = from; i + 1 < bytes.length; i += 2) if (bytes[i] === 0 && bytes[i + 1] === 0) return i + 2;
    return bytes.length;
  }
  const zero = bytes.indexOf(0, from);
  return zero < 0 ? bytes.length : zero + 1;
}

/** The cover: APIC (v2.3/2.4) or PIC (v2.2) frame -> a Blob, or null. */
function readPicture(body, v22) {
  const encoding = body[0];
  let i, mime;
  if (v22) {
    const format = new TextDecoder('latin1').decode(body.subarray(1, 4)).toLowerCase();
    mime = format === 'png' ? 'image/png' : 'image/jpeg';
    i = 4;
  } else {
    const end = body.indexOf(0, 1);
    if (end < 0) return null;
    mime = new TextDecoder('latin1').decode(body.subarray(1, end)) || 'image/jpeg';
    if (!mime.includes('/')) mime = 'image/' + mime.toLowerCase().replace('jpg', 'jpeg');
    i = end + 1;
  }
  i += 1;                                      // picture type (front cover, back cover, …)
  i = skipString(body, i, encoding);           // description
  return i < body.length ? new Blob([body.subarray(i)], { type: mime }) : null;
}

/**
 * @param {File} file
 * @returns {Promise<null | { title?: string, artist?: string, album?: string, cover?: Blob }>}
 */
export async function readTags(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return null;     // "ID3"
    const version = head[3];
    if (version < 2 || version > 4) return null;
    const size = Math.min(syncsafe(head, 6), MAX_TAG);
    const tag = new Uint8Array(await file.slice(10, 10 + size).arrayBuffer());
    const v22 = version === 2;
    let i = 0;
    if (!v22 && head[5] & 0x40) i = version === 4 ? syncsafe(tag, 0) : plain32(tag, 0) + 4;   // extended header
    const out = {};
    const header = v22 ? 6 : 10;
    while (i + header <= tag.length) {
      const id = new TextDecoder('latin1').decode(tag.subarray(i, i + (v22 ? 3 : 4)));
      if (!/^[A-Z0-9]{3,4}$/.test(id)) break;                                       // padding: the frames are over
      const length = v22 ? (tag[i + 3] << 16) | (tag[i + 4] << 8) | tag[i + 5] : version === 4 ? syncsafe(tag, i + 4) : plain32(tag, i + 4);
      const body = tag.subarray(i + header, i + header + length);
      i += header + length;
      if (!length || body.length < length) break;
      const key = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TALB: 'album', TAL: 'album' }[id];
      if (key && !out[key]) {
        const text = decodeText(body.subarray(1), body[0]);
        if (text) out[key] = text;
      } else if ((id === 'APIC' || id === 'PIC') && !out.cover) {
        out.cover = readPicture(body, v22);
      }
    }
    return Object.keys(out).length ? out : null;
  } catch (e) {
    return null;                               // a damaged tag: the file name will do
  }
}
