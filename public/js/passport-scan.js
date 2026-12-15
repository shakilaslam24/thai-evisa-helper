/**
 * Reading a passport with the camera.
 *
 * The two lines at the bottom of a passport's photo page hold the name,
 * passport number, nationality, date of birth, sex and expiry. Typing those
 * six fields is where most of the data-entry errors in a visa office come
 * from, and a wrong passport number is the kind of error that is only noticed
 * at the embassy counter.
 *
 * Three things make this safe to rely on:
 *
 *  - The recognition runs inside the browser. The image is never uploaded
 *    anywhere, so photographing a client's passport does not put a copy of it
 *    on a server or send it through anyone's API.
 *  - Every field is verified against its ICAO check digit. A misread
 *    character almost always breaks one, so a wrong value is reported rather
 *    than quietly written onto a client's record.
 *  - Nothing is saved until a person has looked at it. The scan fills a
 *    confirmation screen, not the database.
 *
 * Where the camera will not cooperate -- bad light, a worn passport, a
 * machine with no camera -- the MRZ can be typed or pasted instead, which is
 * still far quicker and safer than retyping six separate fields.
 */
import { el, modal, closeModal, toast, toastError, spinner } from './ui.js';
import { parseMrz } from './mrz.js';

/** The MRZ sits in the bottom quarter of the page; everything above is noise. */
const MRZ_BAND = 0.26;
/** Tesseract reads a tall, narrow strip badly; this width suits OCR-B well. */
const TARGET_WIDTH = 1700;

let workerPromise = null;

/**
 * Starts the recognition engine, once per session.
 *
 * The engine and its language data are served from this office's own server,
 * not a CDN, so the scanner works on a connection that can only reach the
 * office and nothing is requested from a third party while a passport is on
 * screen.
 */
async function getWorker(onProgress) {
  if (workerPromise) return workerPromise;
  workerPromise = (async () => {
    // The engine's ESM build exposes everything on its default export.
    const engine = await import('/vendor/ocr/tesseract.js');
    const createWorker = engine.createWorker || engine.default?.createWorker;
    if (!createWorker) throw new Error('the recognition engine did not load');
    const worker = await createWorker('eng', 1, {
      workerPath: '/vendor/ocr/worker.js',
      corePath: '/vendor/ocr/core.wasm.js',
      langPath: '/vendor/ocr',
      logger: (m) => {
        if (m.status && onProgress) onProgress(m.status, m.progress ?? 0);
      },
    });
    await worker.setParameters({
      // An MRZ uses this alphabet and nothing else. Restricting the character
      // set is what stops "0" being read as "O" half the time.
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
      // The MRZ is a block of uniform text, which is what mode 6 expects.
      tessedit_pageseg_mode: '6',
      preserve_interword_spaces: '0',
    });
    return worker;
  })();
  try {
    return await workerPromise;
  } catch (err) {
    workerPromise = null;
    throw err;
  }
}

/**
 * Crops to the MRZ band and prepares it for recognition.
 *
 * A phone photograph of a passport is far larger than the engine needs and
 * mostly shows things it should ignore. Cropping to the bottom band, scaling
 * to a width OCR-B reads well, and flattening to hard black and white is what
 * turns an unreliable read into a reliable one.
 */
async function prepareImage(source) {
  const bitmap = await createImageBitmap(source);
  const bandHeight = Math.round(bitmap.height * MRZ_BAND);
  const scale = TARGET_WIDTH / bitmap.width;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bandHeight * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, bitmap.height - bandHeight, bitmap.width, bandHeight,
    0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  // Grey, then a threshold taken from the strip's own average brightness, so
  // it copes with a photo taken under an office tube light and one taken in
  // daylight without either being tuned by hand.
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  let total = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const grey = (pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114);
    pixels[i] = pixels[i + 1] = pixels[i + 2] = grey;
    total += grey;
  }
  const mean = total / (pixels.length / 4);
  const cut = mean * 0.82;
  for (let i = 0; i < pixels.length; i += 4) {
    const value = pixels[i] < cut ? 0 : 255;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Runs OCR over a prepared strip and returns its raw text. */
async function readStrip(canvas, onProgress) {
  const worker = await getWorker(onProgress);
  const { data } = await worker.recognize(canvas);
  return data.text || '';
}

/**
 * Reads a passport image and returns the parsed MRZ.
 *
 * Both the whole bottom band and a slightly taller crop are tried, because
 * how much of the page a phone photograph includes varies, and the first
 * result whose check digits agree is the one to trust.
 */
export async function readPassportImage(file, onProgress) {
  const canvas = await prepareImage(file);
  const text = await readStrip(canvas, onProgress);
  let result = parseMrz(text);
  if (!result.ok) {
    // Second attempt on the raw, unthresholded strip: a dark photograph can
    // lose thin strokes to the threshold, and a worn passport can gain them.
    const bitmap = await createImageBitmap(file);
    const band = Math.round(bitmap.height * (MRZ_BAND + 0.1));
    const scale = TARGET_WIDTH / bitmap.width;
    const plain = document.createElement('canvas');
    plain.width = Math.round(bitmap.width * scale);
    plain.height = Math.round(band * scale);
    plain.getContext('2d').drawImage(bitmap, 0, bitmap.height - band, bitmap.width, band,
      0, 0, plain.width, plain.height);
    bitmap.close?.();
    const second = parseMrz(await readStrip(plain, onProgress));
    if (second.ok || (!result.lines.length && second.lines.length)) result = second;
  }
  return result;
}

/**
 * The scan dialog.
 *
 * @param {(fields: object) => void} onAccept given the confirmed fields.
 */
export function scanPassport(onAccept) {
  const body = el('div', { class: 'stack' });
  const footer = el('div', { class: 'flex' });
  modal({ title: 'Scan a passport', wide: true, body, footer });

  const clear = (node) => { while (node.firstChild) node.firstChild.remove(); return node; };

  // ── Step 1: where the image comes from ─────────────────────────────────
  function chooseSource() {
    clear(footer);
    const camera = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
    const picker = el('input', { type: 'file', accept: 'image/*', hidden: true });
    camera.addEventListener('change', () => camera.files[0] && recognise(camera.files[0]));
    picker.addEventListener('change', () => picker.files[0] && recognise(picker.files[0]));

    clear(body).append(el('div', { class: 'stack' }, [
      el('p', { class: 'muted mt-0',
        text: 'Photograph the page with the photo on it, straight on, with the two lines of '
          + '<<< characters at the bottom fully in the frame. The reading happens on this '
          + 'device — the picture is not uploaded anywhere.' }),
      el('div', { class: 'scan-choices' }, [
        el('button', { class: 'btn btn--primary scan-choice', onClick: () => camera.click() }, [
          el('span', { class: 'scan-choice__icon', text: '📷' }),
          el('span', { text: 'Take a photo' }),
        ]),
        el('button', { class: 'btn scan-choice', onClick: () => picker.click() }, [
          el('span', { class: 'scan-choice__icon', text: '🖼' }),
          el('span', { text: 'Choose a picture' }),
        ]),
        el('button', { class: 'btn scan-choice', onClick: typeMrz }, [
          el('span', { class: 'scan-choice__icon', text: '⌨' }),
          el('span', { text: 'Type the two lines' }),
        ]),
      ]),
      camera, picker,
    ]));
  }

  // ── Step 2: recognition ────────────────────────────────────────────────
  async function recognise(file) {
    clear(footer);
    const label = el('p', { class: 'muted', text: 'Preparing the image…' });
    const bar = el('div', { class: 'scanbar' }, el('div', { class: 'scanbar__fill' }));
    const fill = bar.firstChild;
    clear(body).append(el('div', { class: 'stack' }, [spinner(), label, bar]));

    try {
      const result = await readPassportImage(file, (status, progress) => {
        label.textContent = status === 'recognizing text'
          ? 'Reading the passport…'
          : `${status.charAt(0).toUpperCase()}${status.slice(1)}…`;
        fill.style.width = `${Math.round(progress * 100)}%`;
      });
      review(result, file);
    } catch (err) {
      clear(body).append(el('div', { class: 'stack' }, [
        el('p', { class: 'danger', text: `The scanner could not start: ${err.message}` }),
        el('p', { class: 'muted small',
          text: 'You can still type the two lines from the bottom of the passport by hand.' }),
      ]));
      clear(footer).append(
        el('button', { class: 'btn', text: 'Back', onClick: chooseSource }),
        el('button', { class: 'btn btn--primary', text: 'Type the two lines', onClick: typeMrz }),
      );
    }
  }

  // ── The by-hand path, which is also the fallback ───────────────────────
  function typeMrz(prefill = '') {
    const box = el('textarea', {
      rows: 3, class: 'mrz-input', spellcheck: 'false', autocapitalize: 'characters',
      placeholder: 'P<BGDRAHMAN<<MD<KARIM<<<<<<<<<<<<<<<<<<<<<<<\nA012345678BGD9001153M3106204<<<<<<<<<<<<<<04',
    });
    if (typeof prefill === 'string') box.value = prefill;
    clear(body).append(el('div', { class: 'stack' }, [
      el('p', { class: 'muted mt-0',
        text: 'Type or paste the two lines printed across the very bottom of the passport. '
          + 'Use < for each arrow. The check digits in them are what let the CRM tell a '
          + 'correct reading from a mistyped one.' }),
      box,
    ]));
    clear(footer).append(
      el('button', { class: 'btn', text: 'Back', onClick: chooseSource }),
      el('button', {
        class: 'btn btn--primary', text: 'Read these lines',
        onClick: () => review(parseMrz(box.value), null, box.value),
      }),
    );
    box.focus();
  }

  // ── Step 3: confirmation, which is where a person decides ──────────────
  function review(result, file, raw) {
    const { fields, checks, problems, lines } = result;
    const row = (label, value, trusted) => el('div', { class: 'scanfield' }, [
      el('div', { class: 'scanfield__label', text: label }),
      el('div', { class: 'scanfield__value', text: value || '—' }),
      trusted === undefined ? null
        : el('span', { class: `scanfield__flag scanfield__flag--${trusted ? 'ok' : 'bad'}`,
          text: trusted ? '✓ check digit agrees' : '✗ check digit failed' }),
    ]);

    clear(body).append(el('div', { class: 'stack' }, [
      lines.length ? el('pre', { class: 'mrz-read', text: lines.join('\n') }) : null,
      problems.length ? el('div', { class: 'scan-problems' }, problems.map((p) =>
        el('div', { text: `• ${p}` }))) : null,
      el('div', { class: 'scanfields' }, [
        row('Given name', fields.given_name),
        row('Surname', fields.surname),
        row('Passport number', fields.passport_no, checks.passport_no),
        row('Date of birth', fields.dob, checks.dob),
        row('Passport expiry', fields.passport_expiry, checks.expiry),
        row('Nationality', fields.nationality),
        row('Gender', fields.gender),
      ]),
      el('p', { class: 'small muted',
        text: 'Nothing is saved yet. These details go into the customer form, where you can '
          + 'correct anything before saving.' }),
    ]));

    clear(footer).append(
      el('button', { class: 'btn', text: 'Scan again', onClick: chooseSource }),
      el('button', { class: 'btn', text: 'Edit the two lines', onClick: () => typeMrz(raw || lines.join('\n')) }),
      el('button', {
        class: `btn ${result.ok ? 'btn--primary' : ''}`,
        text: result.ok ? 'Use these details' : 'Use anyway',
        title: result.ok ? '' : 'Some fields failed their check digit — compare them with the passport first',
        onClick: () => {
          const usable = Object.fromEntries(Object.entries(fields).filter(([, v]) => v));
          if (!Object.keys(usable).length) { toastError(new Error('Nothing was read to fill in')); return; }
          closeModal();
          onAccept(usable);
          toast(result.ok ? 'Passport read — check the form before saving'
            : 'Filled in, but some fields failed their check digit — compare them with the passport');
        },
      }),
    );
  }

  chooseSource();
}
