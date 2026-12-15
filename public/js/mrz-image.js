/**
 * Finding and flattening the machine-readable zone in a photograph.
 *
 * A passport photographed by hand is never what a text recogniser wants. It
 * is a few degrees out of square, lit by one tube light that leaves a bright
 * patch across half the page, taken on a desk whose edge is also in frame,
 * and compressed by the phone on the way out. Handing that straight to the
 * recogniser produces a passport number that is wrong rather than missing,
 * which is the worst outcome of the three.
 *
 * So the image is measured before it is read:
 *
 *   - the photograph's own orientation tag is honoured, so a picture taken
 *     in portrait is not read sideways;
 *   - the tilt is measured and undone, because at four degrees the two lines
 *     overlap each other's rows and the recogniser sees one smeared line;
 *   - the two lines are *found* rather than assumed to sit in the bottom
 *     quarter, so it does not matter how much desk is in the frame;
 *   - ink is decided against the brightness of each character's own
 *     neighbourhood, not the average of the whole strip, so a glare patch
 *     stops erasing the characters underneath it.
 *
 * Nothing here is a network call. Every pixel stays on the device.
 */

/** The survey pass works on a small copy; detail is not what it is looking for. */
const SURVEY_WIDTH = 760;
/** A row is part of a line of text once this much of its width is ink. */
const ROW_INK = 0.10;
/** The MRZ spans nearly the whole page; a stray caption does not. */
const MIN_SPAN = 0.55;
/** Tilt is searched over this range, which is more than anyone photographs at. */
const MAX_SKEW = 12;

/**
 * What a canvas may be before a browser quietly refuses it.
 *
 * Safari on iOS is the strict one, and it does not throw -- it hands back a
 * blank canvas. These are comfortably inside every current browser's limit.
 */
const MAX_CANVAS_SIDE = 8192;
const MAX_CANVAS_AREA = 16_000_000;

/** Loads an image, honouring the orientation a phone writes into the file. */
export async function loadImage(source) {
  try {
    return await createImageBitmap(source, { imageOrientation: 'from-image' });
  } catch {
    // Older engines reject the option rather than ignoring it.
    return createImageBitmap(source);
  }
}

/** Draws the image at a working width and returns its grey values. */
export function greyPlane(bitmap, width) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round((bitmap.height / bitmap.width) * w));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const grey = new Uint8ClampedArray(w * h);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    grey[p] = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
  }
  return { grey, w, h };
}

/** Running sums, so the mean of any window costs four lookups. */
function integralOf(grey, w, h) {
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y += 1) {
    let row = 0;
    for (let x = 0; x < w; x += 1) {
      row += grey[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  return sum;
}

/**
 * Marks ink by comparing each pixel with its own neighbourhood.
 *
 * This is the step that survives glare. A single cut taken from the average
 * of the whole strip turns a bright patch entirely white and a shadowed
 * corner entirely black; a local cut keeps the characters in both.
 */
export function localInk(grey, w, h, radius, delta) {
  const sum = integralOf(grey, w, h);
  const ink = new Uint8Array(w * h);
  const stride = w + 1;
  for (let y = 0; y < h; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w, x + radius + 1);
      const area = (y1 - y0) * (x1 - x0);
      const total = sum[y1 * stride + x1] - sum[y0 * stride + x1]
                  - sum[y1 * stride + x0] + sum[y0 * stride + x0];
      ink[y * w + x] = grey[y * w + x] < total / area - delta ? 1 : 0;
    }
  }
  return ink;
}

/** Ink per row when the image is read along a slope — the basis of both steps below. */
function slopedProfile(ink, w, h, tan) {
  const lift = tan < 0 ? Math.ceil(-tan * w) : 0;
  const bins = new Int32Array(h + Math.ceil(Math.abs(tan) * w) + 2);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      if (ink[row + x]) bins[y + lift + Math.round(tan * x)] += 1;
    }
  }
  return bins;
}

/** Lines of text line up best when the row counts are at their most uneven. */
function sharpness(bins) {
  let total = 0;
  for (let i = 0; i < bins.length; i += 1) total += bins[i] * bins[i];
  return total;
}

/**
 * The angle the page is tilted at, in degrees.
 *
 * Coarse first, then a finer sweep around the winner, which is enough to put
 * every character of a line into the same rows without the cost of searching
 * tenths of a degree across the whole range.
 */
export function findSkew(ink, w, h) {
  let best = 0, bestScore = -1;
  for (let a = -MAX_SKEW; a <= MAX_SKEW; a += 1) {
    const score = sharpness(slopedProfile(ink, w, h, Math.tan((a * Math.PI) / 180)));
    if (score > bestScore) { bestScore = score; best = a; }
  }
  for (let a = best - 1; a <= best + 1; a += 0.25) {
    const score = sharpness(slopedProfile(ink, w, h, Math.tan((a * Math.PI) / 180)));
    if (score > bestScore) { bestScore = score; best = a; }
  }
  // The sweep finds the slope that flattens the rows, which is the opposite
  // of the angle the page is lying at. Report the tilt itself, so that every
  // caller straightens by -skew and none of them has to remember this.
  return -best;
}

/**
 * Finds the two machine-readable lines.
 *
 * They are the only thing on the page that is dense, nearly as wide as the
 * page itself, and repeated twice at the same height with a thin gap between.
 * Looking for that shape means it does not matter whether the photograph is
 * of the page alone or of the whole passport lying on a desk.
 *
 * @returns {{top:number, bottom:number, found:boolean}} in rows of the plane given.
 */
export function findBand(ink, w, h) {
  const rows = new Int32Array(h);
  const firstX = new Int32Array(h).fill(w);
  const lastX = new Int32Array(h);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      if (ink[row + x]) {
        rows[y] += 1;
        if (x < firstX[y]) firstX[y] = x;
        if (x > lastX[y]) lastX[y] = x;
      }
    }
  }

  // Contiguous dense rows become candidate lines of text.
  const runs = [];
  let start = -1;
  for (let y = 0; y <= h; y += 1) {
    const dense = y < h && rows[y] >= ROW_INK * w;
    if (dense && start < 0) start = y;
    if (!dense && start >= 0) {
      let left = w, right = 0;
      for (let k = start; k < y; k += 1) { left = Math.min(left, firstX[k]); right = Math.max(right, lastX[k]); }
      runs.push({ top: start, bottom: y, height: y - start, span: (right - left) / w });
      start = -1;
    }
  }

  // The MRZ is the lowest pair of wide runs of similar height sitting close
  // together, and then one more reach upwards. The third run is not there for
  // identity cards -- the parser only reads passports -- but because a page
  // photographed at an angle makes the ink density dip mid-line, so one of the
  // two lines arrives as two runs and the "lowest pair" is really the bottom
  // line cut in half. Reaching up recovers the line above it. Removing this
  // cost a keystoned photograph its surname and nationality, which is how the
  // reason came to light.
  const wide = runs.filter((r) => r.span >= MIN_SPAN && r.height >= 3);
  for (let i = wide.length - 1; i >= 1; i -= 1) {
    const lower = wide[i], upper = wide[i - 1];
    const gap = lower.top - upper.bottom;
    const similar = Math.min(upper.height, lower.height) / Math.max(upper.height, lower.height) > 0.55;
    if (similar && gap >= 0 && gap <= Math.max(upper.height, lower.height) * 1.6) {
      let top = upper.top;
      if (i >= 2) {
        const third = wide[i - 2];
        const gap2 = upper.top - third.bottom;
        if (third.span >= MIN_SPAN
          && Math.min(third.height, upper.height) / Math.max(third.height, upper.height) > 0.55
          && gap2 >= 0 && gap2 <= Math.max(third.height, upper.height) * 1.6) top = third.top;
      }
      const pad = Math.round(lower.height * 0.6);
      return { top: Math.max(0, top - pad), bottom: Math.min(h, lower.bottom + pad), found: true };
    }
  }
  // Nothing convincing: fall back to the bottom third, which is where it is
  // on a passport photographed on its own.
  return { top: Math.round(h * 0.66), bottom: h, found: false };
}

/**
 * Measures a photograph once: orientation, tilt and where the lines are.
 *
 * The result is in fractions of the image, so the same measurement can be
 * applied to the full-resolution picture afterwards.
 */
export function surveyImage(bitmap) {
  const { grey, w, h } = greyPlane(bitmap, Math.min(SURVEY_WIDTH, bitmap.width));
  const ink = localInk(grey, w, h, Math.max(6, Math.round(w / 55)), 10);
  const skew = findSkew(ink, w, h);

  // Look for the band on a deskewed copy, otherwise a tilted MRZ spreads
  // across rows that never reach the density a line of text should.
  let band;
  if (Math.abs(skew) > 0.4) {
    const straight = rotatePlane(grey, w, h, -skew);
    const straightInk = localInk(straight.grey, straight.w, straight.h,
      Math.max(6, Math.round(straight.w / 55)), 10);
    band = findBand(straightInk, straight.w, straight.h);
    return { skew, top: band.top / straight.h, bottom: band.bottom / straight.h, found: band.found };
  }
  band = findBand(ink, w, h);
  return { skew, top: band.top / h, bottom: band.bottom / h, found: band.found };
}

/** Rotates a grey plane, used only while measuring. */
function rotatePlane(grey, w, h, degrees) {
  const canvas = document.createElement('canvas');
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
  canvas.width = Math.ceil(w * cos + h * sin);
  canvas.height = Math.ceil(w * sin + h * cos);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const src = new ImageData(w, h);
  for (let p = 0; p < grey.length; p += 1) {
    src.data[p * 4] = src.data[p * 4 + 1] = src.data[p * 4 + 2] = grey[p];
    src.data[p * 4 + 3] = 255;
  }
  const hold = document.createElement('canvas');
  hold.width = w; hold.height = h;
  hold.getContext('2d').putImageData(src, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(hold, -w / 2, -h / 2);
  const out = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const plane = new Uint8ClampedArray(canvas.width * canvas.height);
  for (let p = 0; p < plane.length; p += 1) plane[p] = out.data[p * 4];
  return { grey: plane, w: canvas.width, h: canvas.height };
}

/**
 * Cuts the measured band out of the photograph, straightened and scaled.
 *
 * @param {ImageBitmap} bitmap   the photograph at full resolution
 * @param {object} survey        what surveyImage measured
 * @param {object} options       lineHeight: how tall each line should end up
 */
export function cutStrip(bitmap, survey, { lineHeight = 46, lines = 2, pad = 0.12 } = {}) {
  const rad = (-survey.skew * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const rotW = Math.abs(bitmap.width * cos) + Math.abs(bitmap.height * sin);
  const rotH = Math.abs(bitmap.width * sin) + Math.abs(bitmap.height * cos);

  const topPx = survey.top * rotH;
  const botPx = survey.bottom * rotH;
  const bandPx = Math.max(8, botPx - topPx);
  const padPx = bandPx * pad;

  // Scale so each line lands near the height the recogniser was trained for.
  let scale = Math.min(6, Math.max(1, (lineHeight * (lines + 0.8)) / bandPx));

  // A 48-megapixel phone photograph with a thin band asks for a canvas wider
  // than a browser will give, and a browser over its limit returns a blank
  // canvas instead of an error -- the scan would simply find nothing and no
  // one would know why. A slightly smaller strip reads worse; a blank one does
  // not read at all.
  const stripH = bandPx + padPx * 2;
  const bySide = MAX_CANVAS_SIDE / Math.max(rotW, stripH);
  const byArea = Math.sqrt(MAX_CANVAS_AREA / (rotW * stripH));
  scale = Math.max(0.2, Math.min(scale, bySide, byArea));

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(rotW * scale);
  canvas.height = Math.round(stripH * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(0, -(topPx - padPx));
  ctx.translate(rotW / 2, rotH / 2);
  ctx.rotate(rad);
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  ctx.restore();
  return canvas;
}

/** Replaces a canvas's pixels with hard black and white, decided locally. */
export function binarise(canvas, { radius = 18, delta = 12 } = {}) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const w = canvas.width, h = canvas.height;
  const grey = new Uint8ClampedArray(w * h);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    grey[p] = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
  }
  const ink = localInk(grey, w, h, radius, delta);
  for (let p = 0; p < ink.length; p += 1) {
    const v = ink[p] ? 0 : 255;
    data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = v;
    data[p * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Splits a prepared strip into its separate lines.
 *
 * Reading one line at a time is markedly more accurate than reading the block:
 * the recogniser stops trying to find columns that are not there, and each
 * line can be held to the alphabet that line is allowed to contain.
 */
export function splitLines(canvas, want = 2) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const w = canvas.width, h = canvas.height;
  const rows = new Int32Array(h);
  for (let y = 0; y < h; y += 1) {
    let count = 0;
    for (let x = 0; x < w; x += 1) if (data[(y * w + x) * 4] < 128) count += 1;
    rows[y] = count;
  }
  const runs = [];
  let start = -1;
  for (let y = 0; y <= h; y += 1) {
    const dense = y < h && rows[y] >= 0.06 * w;
    if (dense && start < 0) start = y;
    if (!dense && start >= 0) { runs.push([start, y]); start = -1; }
  }
  const real = runs.filter(([a, b]) => b - a >= 6);
  if (real.length < want) return null;
  return real.slice(-want).map(([top, bottom]) => {
    const pad = Math.round((bottom - top) * 0.3);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = Math.min(h, bottom + pad) - Math.max(0, top - pad);
    out.getContext('2d').drawImage(canvas, 0, Math.max(0, top - pad), w, out.height,
      0, 0, w, out.height);
    return out;
  });
}
