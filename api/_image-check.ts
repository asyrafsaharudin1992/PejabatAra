// A picture sent as base64 must really be a PNG, JPEG or WebP (not just named like one), and the type stored with it is decided here from
// the file itself, never taken from what the browser says. An HTML or SVG file renamed .png would otherwise be served with its own type.
export function checkImageUpload(name: unknown, base64: unknown, maxBytes: number) {
  const ext = String(name ?? '').toLowerCase().match(/\.(png|jpe?g|webp)$/)?.[1];
  if (!ext || !base64) throw Object.assign(new Error('Use a PNG, JPG or WebP picture.'), { status: 400 });
  const data = String(base64).replace(/^data:[^,]*,/, '');
  if (data.length > Math.ceil(maxBytes * 4 / 3) + 8) throw Object.assign(new Error(`The picture must be ${Math.round(maxBytes / 1048576)} MB or smaller.`), { status: 400 });
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || bytes.byteLength > maxBytes) throw Object.assign(new Error(`The picture must be ${Math.round(maxBytes / 1048576)} MB or smaller.`), { status: 400 });
  const isPng = bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp = bytes.length > 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
  const type = isPng ? 'image/png' : isJpeg ? 'image/jpeg' : isWebp ? 'image/webp' : '';
  if (!type) throw Object.assign(new Error('That file is not a real PNG, JPG or WebP picture.'), { status: 400 });
  return { bytes, type, ext: type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : 'webp' };
}
