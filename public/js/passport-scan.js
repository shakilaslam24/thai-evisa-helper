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
import { loadImage, surveyImage, cutStrip, binarise, splitLines } from './mrz-image.js';

/** Each line is scaled to about this many pixels tall, which suits OCR-B. */
const LINE_HEIGHT = 46;
/** Line 1 of a passport MRZ carries a name: it can hold no digit at all. */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ<';
/** Line 2 mixes both, but never punctuation or lower case. */
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<';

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
 * Reads one prepared image, holding it to the alphabet it is allowed to use.
 *
 * Restricting the characters is worth more here than any amount of image
 * work: a name line that cannot contain a digit will never return "RAHMAN1",
 * and a number line held to capitals and digits will not return a comma.
 */
async function read(canvas, { whitelist, psm }, onProgress) {
  const worker = await getWorker(onProgress);
  await worker.setParameters({
    tessedit_char_whitelist: whitelist,
    tessedit_pageseg_mode: psm,
    preserve_interword_spaces: '0',
    user_defined_dpi: '300',
  });
  const { data } = await worker.recognize(canvas);
  return data.text || '';
}

/**
 * How much of a reading can be trusted.
 *
 * Every field on the second line carries a check digit, and the last one
 * covers the whole line, so a reading can be marked out of 23 without anyone
 * knowing what the passport actually says. That is what makes it safe to try
 * the image several different ways and keep whichever attempt wins: the
 * scanner is not choosing the answer it likes, it is choosing the only one
 * whose arithmetic holds.
 */
function scoreOf(result) {
  if (!result || !result.lines.length) return 0;
  let score = 2;
  if (result.checks.passport_no) score += 4;
  if (result.checks.dob) score += 4;
  if (result.checks.expiry) score += 4;
  if (result.checks.composite) score += 5;
  if (result.fields.surname) score += 1;
  if (result.fields.given_name) score += 1;
  if (result.fields.gender) score += 1;
  if (/^[A-Z]{3}$/.test(result.fields.nationality_code || '')) score += 1;
  return score;
}
const PERFECT = 23;

/** Reads a strip line by line, which is markedly better than reading the block. */
async function readByLine(strip, onProgress) {
  const parts = splitLines(strip, 2);
  if (!parts) return null;
  const first = await read(parts[0], { whitelist: LETTERS, psm: '7' }, onProgress);
  const second = await read(parts[1], { whitelist: ALNUM, psm: '7' }, onProgress);
  return `${first.trim()}\n${second.trim()}`;
}

/**
 * Reads a passport photograph.
 *
 * The photograph is measured once -- orientation, tilt, where the two lines
 * actually are -- and then read several different ways until one of them
 * satisfies the check digits. A clear photograph is answered by the first
 * attempt; a difficult one costs a few seconds rather than a wrong passport
 * number.
 */
export async function readPassportImage(file, onProgress) {
  const bitmap = await loadImage(file);
  const survey = surveyImage(bitmap);

  // Ordered so the attempt that usually wins is the one that runs first.
  const plans = [
    { name: 'lines', strip: () => binarise(cutStrip(bitmap, survey, { lineHeight: LINE_HEIGHT }), { radius: 18, delta: 12 }), byLine: true },
    { name: 'block', strip: () => binarise(cutStrip(bitmap, survey, { lineHeight: LINE_HEIGHT }), { radius: 18, delta: 12 }), byLine: false },
    { name: 'faint', strip: () => binarise(cutStrip(bitmap, survey, { lineHeight: LINE_HEIGHT }), { radius: 26, delta: 5 }), byLine: true },
    { name: 'heavy', strip: () => binarise(cutStrip(bitmap, survey, { lineHeight: LINE_HEIGHT }), { radius: 12, delta: 22 }), byLine: true },
    { name: 'grey', strip: () => cutStrip(bitmap, survey, { lineHeight: LINE_HEIGHT }), byLine: true },
    { name: 'large', strip: () => binarise(cutStrip(bitmap, survey, { lineHeight: 68 }), { radius: 26, delta: 12 }), byLine: true },
    // Last resort: ignore where the lines were found and take the bottom of
    // the page, in case the photograph defeated the measurement entirely.
    { name: 'bottom', strip: () => binarise(
      cutStrip(bitmap, { skew: survey.skew, top: 0.68, bottom: 1 }, { lineHeight: LINE_HEIGHT }),
      { radius: 18, delta: 12 }), byLine: false },
  ];

  // Every plan that produces a passport number its own check digit accepts
  // gets a vote. One check digit is one decimal place, so a misread number
  // still satisfies it one time in ten -- "TVN012345" did, off a tilted
  // photograph, and no arithmetic on that line could tell. Two plans that
  // prepared the image differently arriving at the same nine characters is
  // the corroboration the arithmetic cannot give.
  const votes = new Map();
  let best = null;
  let bestStrip = null;
  for (let i = 0; i < plans.length; i += 1) {
    const plan = plans[i];
    let strip;
    try { strip = plan.strip(); } catch { continue; }
    let text = '';
    try {
      text = plan.byLine
        ? (await readByLine(strip, (s, pr) => onProgress?.(s, (i + pr) / plans.length)))
        : await read(strip, { whitelist: ALNUM, psm: '6' },
          (s, pr) => onProgress?.(s, (i + pr) / plans.length));
    } catch { continue; }
    if (text === null) continue;
    const parsed = parseMrz(text);
    if (parsed.checks.passport_no && parsed.fields.passport_no) {
      votes.set(parsed.fields.passport_no, (votes.get(parsed.fields.passport_no) || 0) + 1);
    }
    const score = scoreOf(parsed);
    if (!best || score > best.score) {
      best = { ...parsed, checks: { ...parsed.checks }, problems: [...parsed.problems], score };
      bestStrip = strip;
    }
    // Stopping early is only safe once a second plan has agreed about the
    // number, because nothing inside a single reading can confirm it.
    if (score >= PERFECT && (votes.get(parsed.fields.passport_no) || 0) >= 2) break;
  }

  bitmap.close?.();
  if (!best) {
    return { ok: false, fields: {}, checks: {}, lines: [],
      problems: ['Nothing readable was found in that picture.'], strip: null, survey };
  }
  const number = best.checks.passport_no ? best.fields.passport_no : '';
  if (number && (votes.get(number) || 0) < 2) {
    best.checks.passport_no = false;
    // ok is what the footer button reads from, and it was settled inside the
    // parser before this refusal existed -- leaving it alone offered "Use
    // these details" over a passport number struck through in red.
    best.ok = false;
    best.problems = [...best.problems,
      'Only one reading of the photograph produced this passport number, and a check '
      + 'digit alone cannot confirm it — type it in by hand.'];
  }

  return { ...best, strip: bestStrip, survey };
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
  /**
   * A field that failed its check digit is not offered to the form.
   *
   * This is the whole point of the check digits. A passport number read as
   * BX09I2345 instead of BX0912345 looks entirely reasonable on screen, and
   * is only discovered at an embassy counter weeks later. Where the
   * arithmetic does not agree, the value is shown so it can be compared with
   * the passport by eye, and the form is left empty for it to be typed.
   */
  function review(result, file, raw) {
    const { fields, checks, problems, lines } = result;
    // Coerced, because these three always have an answer: they are the fields
    // with a check digit. Left as undefined when nothing could be read at all,
    // they fell through to the advisory meant for the fields that have no
    // check digit, and a blank passport number was labelled "compare with the
    // passport" as though the scanner had merely declined to vouch for it.
    const verified = {
      passport_no: Boolean(checks.passport_no),
      dob: Boolean(checks.dob),
      passport_expiry: Boolean(checks.expiry),
    };
    const refused = [];

    // A number the parser had to correct is accepted but never presented as
    // simply verified: the arithmetic agrees with the correction, and only a
    // person holding the passport can say whether the correction was right.
    const mended = checks.passport_no_repaired;

    const row = (label, value, key) => {
      const state = key in verified ? verified[key] : undefined;
      if (state === false && value) refused.push(label.toLowerCase());
      const corrected = state === true && key === 'passport_no' && mended;
      return el('div', { class: `scanfield${state === false ? ' scanfield--refused' : ''}` }, [
        el('div', { class: 'scanfield__label', text: label }),
        el('div', { class: 'scanfield__value', text: value || '—' }),
        state === undefined
          ? el('span', { class: 'scanfield__flag scanfield__flag--plain', text: 'compare with the passport' })
          : el('span', { class: `scanfield__flag scanfield__flag--${state ? (corrected ? 'warn' : 'ok') : 'bad'}`,
            text: state
              ? (corrected ? '✓ corrected — check it against the passport' : '✓ check digit agrees')
              : '✗ not confirmed — not filled in' }),
      ]);
    };

    const fieldRows = el('div', { class: 'scanfields' }, [
      row('Given name', fields.given_name),
      row('Surname', fields.surname),
      row('Passport number', fields.passport_no, 'passport_no'),
      row('Date of birth', fields.dob, 'dob'),
      row('Passport expiry', fields.passport_expiry, 'passport_expiry'),
      row('Nationality', fields.nationality),
      row('Gender', fields.gender),
    ]);

    // What the scanner actually looked at. When a read goes wrong this is the
    // one thing that explains why -- a thumb over a line, half the zone out
    // of frame, a reflection straight across the middle.
    let strip = null;
    if (result.strip) {
      strip = el('div', { class: 'scan-strip' },
        el('img', { src: result.strip.toDataURL('image/png'),
          alt: 'The part of the photograph the scanner read' }));
    }

    clear(body).append(el('div', { class: 'stack' }, [
      lines.length ? el('pre', { class: 'mrz-read', text: lines.join('\n') }) : null,
      strip,
      problems.length ? el('div', { class: 'scan-problems' }, problems.map((p) =>
        el('div', { text: `• ${p}` }))) : null,
      fieldRows,
      refused.length
        ? el('p', { class: 'small danger',
          // Not always a failed check digit any more: a number can satisfy its
          // own digit and still be held back when nothing else on the line, and
          // no second reading of the photograph, agrees with it.
          text: `The ${refused.join(' and ')} could not be confirmed, so `
            + `${refused.length > 1 ? 'they are' : 'it is'} shown above but will not be filled `
            + 'in. Photograph the passport again, or type the two lines by hand.' })
        : null,
      el('p', { class: 'small muted',
        text: 'Nothing is saved yet. The name, nationality and sex carry no check digit of '
          + 'their own, so compare those against the passport in the form before saving.' }),
    ]));

    const fillable = Object.fromEntries(Object.entries(fields).filter(([key, value]) => {
      if (!value) return false;
      if (key === 'passport_no') return checks.passport_no;
      if (key === 'dob') return checks.dob;
      if (key === 'passport_expiry') return checks.expiry;
      return true;
    }));
    const anything = Object.keys(fillable).length > 0;

    clear(footer).append(
      el('button', { class: 'btn', text: 'Scan again', onClick: chooseSource }),
      el('button', { class: 'btn', text: 'Edit the two lines', onClick: () => typeMrz(raw || lines.join('\n')) }),
      el('button', {
        class: `btn ${result.ok ? 'btn--primary' : ''}`,
        disabled: anything ? null : 'disabled',
        text: result.ok ? 'Use these details' : 'Use what passed',
        title: result.ok ? '' : 'Only the fields whose check digit agreed will be filled in',
        onClick: () => {
          if (!anything) { toastError(new Error('Nothing was read that can be trusted')); return; }
          closeModal();
          onAccept(fillable);
          toast(result.ok
            ? 'Passport read — check the name against the passport before saving'
            : `Filled in what passed; ${refused.join(' and ')} left empty to type by hand`,
          result.ok ? 'ok' : 'warn', result.ok ? undefined : 9000);
        },
      }),
    );
  }

  chooseSource();
}
