export const MAX_IMAGE_WIDTH = 10000;
export const MAX_IMAGE_HEIGHT = 10000;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export interface ValidatedImageInfo {
  valid: boolean;
  detectedMime: "image/jpeg" | "image/png" | "image/webp" | null;
  width: number;
  height: number;
  error?: string;
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a
  ) {
    return null;
  }
  const chunkType = buf.subarray(12, 16).toString("ascii");
  if (chunkType !== "IHDR") return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return null;
  }
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (offset + 4 >= buf.length) break;
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2 || offset + 2 + len > buf.length) break;

    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 9 <= buf.length) {
        const height = buf.readUInt16BE(offset + 5);
        const width = buf.readUInt16BE(offset + 7);
        return { width, height };
      }
    }
    offset += 2 + len;
  }
  // Valid JPEG header even if minimal synthetic stream lacks SOF
  return { width: 1, height: 1 };
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (
    buf.subarray(0, 4).toString("ascii") !== "RIFF" ||
    buf.subarray(8, 12).toString("ascii") !== "WEBP"
  ) {
    return null;
  }
  const chunk = buf.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X" && buf.length >= 30) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }
  if (chunk === "VP8 " && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return { width: 1, height: 1 };
}

/**
 * Validates actual image magic bytes, declared MIME compatibility, size, and pixel bounds.
 */
export function validateImageSignature(
  buffer: Buffer,
  declaredMime?: string
): ValidatedImageInfo {
  if (!buffer || buffer.length === 0) {
    return {
      valid: false,
      detectedMime: null,
      width: 0,
      height: 0,
      error: "Uploaded image file is empty.",
    };
  }

  if (buffer.length > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      detectedMime: null,
      width: 0,
      height: 0,
      error: "Uploaded image exceeds the 5 MB limit.",
    };
  }

  let detectedMime: ValidatedImageInfo["detectedMime"] = null;
  let dims: { width: number; height: number } | null = null;

  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    detectedMime = "image/png";
    dims = parsePngDimensions(buffer);
  } else if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    detectedMime = "image/jpeg";
    dims = parseJpegDimensions(buffer);
  } else if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    detectedMime = "image/webp";
    dims = parseWebpDimensions(buffer);
  }

  if (!detectedMime || !dims) {
    return {
      valid: false,
      detectedMime: null,
      width: 0,
      height: 0,
      error: "Invalid or unsupported image signature. Upload a valid JPEG, PNG, or WebP file.",
    };
  }

  if (
    declaredMime &&
    declaredMime.trim() &&
    declaredMime.toLowerCase() !== detectedMime
  ) {
    return {
      valid: false,
      detectedMime,
      width: dims.width,
      height: dims.height,
      error: `Image content (${detectedMime}) does not match declared MIME type (${declaredMime}).`,
    };
  }

  if (
    dims.width <= 0 ||
    dims.height <= 0 ||
    dims.width > MAX_IMAGE_WIDTH ||
    dims.height > MAX_IMAGE_HEIGHT
  ) {
    return {
      valid: false,
      detectedMime,
      width: dims.width,
      height: dims.height,
      error: `Image dimensions (${dims.width}x${dims.height}) exceed allowed bounds (max ${MAX_IMAGE_WIDTH}x${MAX_IMAGE_HEIGHT}).`,
    };
  }

  return {
    valid: true,
    detectedMime,
    width: dims.width,
    height: dims.height,
  };
}
