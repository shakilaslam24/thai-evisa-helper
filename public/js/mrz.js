/**
 * Machine-readable zone of a passport (ICAO 9303, TD3).
 *
 * The two lines across the bottom of a passport's photo page carry the same
 * details the staff member would otherwise retype: name, passport number,
 * nationality, date of birth, sex and expiry. Every one of those fields has a
 * check digit, which is what makes reading a passport by camera safe to do at
 * all -- a misread character almost always breaks its check digit, so a wrong
 * value can be refused rather than silently saved against a client's file.
 *
 * Nothing here talks to a network. Parsing is pure string work and the OCR it
 * is paired with runs inside the browser, so a passport image never leaves the
 * device it was photographed on.
 */

/** Weights repeat 7, 3, 1 across every field ICAO checks. */
const WEIGHTS = [7, 3, 1];

/** '<' counts as zero, digits as themselves, A-Z as 10-35. */
function charValue(ch) {
  if (ch === '<') return 0;
  if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48;
  if (ch >= 'A' && ch <= 'Z') return ch.charCodeAt(0) - 55;
  return -1;
}

/** The ICAO check digit for a field, or null if the field has a bad character. */
export function checkDigit(field) {
  let sum = 0;
  for (let i = 0; i < field.length; i += 1) {
    const value = charValue(field[i]);
    if (value < 0) return null;
    sum += value * WEIGHTS[i % 3];
  }
  return String(sum % 10);
}

/**
 * Characters a camera confuses, in the positions where only digits belong.
 *
 * This is the single most valuable correction in the whole scanner: a date
 * read as "O40101" is not ambiguous to a human and should not be rejected.
 * The correction is only ever applied where the format demands a digit, and
 * the check digit still has to agree afterwards.
 */
const TO_DIGIT = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6', A: '4', T: '7' };
const TO_LETTER = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 8: 'B' };

const digitsOnly = (s) => s.replace(/./g, (c) => (/\d/.test(c) ? c : (TO_DIGIT[c] ?? c)));
const lettersOnly = (s) => s.replace(/./g, (c) => (/[A-Z<]/.test(c) ? c : (TO_LETTER[c] ?? c)));

/**
 * Pulls the two TD3 lines out of whatever the OCR or a paste produced.
 *
 * OCR output arrives with stray spaces, lowercase letters, and sometimes the
 * line above the MRZ. Only the last two lines of 44-ish characters made of MRZ
 * characters are considered.
 */
export function extractLines(raw) {
  if (!raw) return null;
  const candidates = String(raw)
    .toUpperCase()
    .replace(/[«»]/g, '<')
    .replace(/[^A-Z0-9<\n]/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length >= 30);

  // A passport's MRZ is the last two long lines; anything above is print.
  for (let i = candidates.length - 2; i >= 0; i -= 1) {
    const a = candidates[i];
    const b = candidates[i + 1];
    if (a && b && a.startsWith('P')) return [pad(a), alignLine2(b)];
  }
  if (candidates.length >= 2) {
    return [pad(candidates[candidates.length - 2]), alignLine2(candidates[candidates.length - 1])];
  }
  return null;
}

/** TD3 lines are exactly 44 characters; pad or trim to that. */
const pad = (line) => (line.length >= 44 ? line.slice(0, 44) : line.padEnd(44, '<'));

/** The three fields of line 2 that carry their own check digit. */
const CHECKED_FIELDS = [[0, 9], [13, 19], [21, 27]];

/** How many of line 2's three field check digits agree -- 0 to 3. */
function agreement(line) {
  let agreed = 0;
  for (const [from, to] of CHECKED_FIELDS) {
    // The passport number keeps its letters; the dates are numeric throughout.
    const body = from === 0 ? line.slice(from, to) : digitsOnly(line.slice(from, to));
    if (checkDigit(body) === digitsOnly(line.slice(to, to + 1))) agreed += 1;
  }
  return agreed;
}

/**
 * Drops characters the camera invented inside line 2, rather than truncating.
 *
 * A single invented character shifts every field after it, and trimming the
 * line to 44 keeps the shift while quietly losing the composite digit off the
 * end -- which is how one bad photograph produced a passport number that was
 * wrong in three places. The three field check digits are the way out: a
 * deletion that puts the line back in step makes them agree, and a deletion
 * anywhere else does not. Agreement has to actually improve, so a line that is
 * merely long is trimmed as before rather than rearranged on a hunch.
 */
function alignLine2(line) {
  let text = line;
  while (text.length > 44) {
    let best = text.slice(0, 44);
    let bestScore = agreement(best);
    if (bestScore === 3) return best;
    for (let i = 0; i < text.length; i += 1) {
      const candidate = text.slice(0, i) + text.slice(i + 1);
      const score = agreement(pad(candidate));
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    if (best.length === text.length) break;
    text = best;
  }

  // An invented character and a swallowed one cancel out in the length, so a
  // line of exactly 44 can still be shifted in the middle. Three check digits
  // that all start agreeing after one deletion is around a thousand to one
  // against coincidence, so that -- and only that -- is taken as proof.
  const padded = pad(text);
  if (agreement(padded) >= 2) return padded;
  for (let i = 0; i < padded.length; i += 1) {
    const candidate = pad(padded.slice(0, i) + padded.slice(i + 1));
    if (agreement(candidate) === 3) return candidate;
  }
  return padded;
}

/**
 * Turns a two-digit MRZ year into a four-digit one.
 *
 * A passport holder born in '58 was born in 1958, and one expiring in '31
 * expires in 2031. The rule that gets both right is to pick the century that
 * puts the date inside the window the field can sensibly occupy.
 */
function expandYear(yy, kind) {
  const n = Number(yy);
  if (!Number.isInteger(n)) return null;
  const thisYear = new Date().getFullYear();
  const century = Math.floor(thisYear / 100) * 100;
  if (kind === 'birth') {
    // Nobody applying for a visa was born in the future.
    return century + n > thisYear ? century - 100 + n : century + n;
  }
  // An expiry is at most ten years out and may be a few years past.
  return century + n < thisYear - 15 ? century + 100 + n : century + n;
}

/** YYMMDD → YYYY-MM-DD, or null when it is not a real date. */
function mrzDate(six, kind) {
  if (!/^\d{6}$/.test(six)) return null;
  const year = expandYear(six.slice(0, 2), kind);
  const month = Number(six.slice(2, 4));
  const day = Number(six.slice(4, 6));
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * MRZ name fields use < for spaces and << between surname and given names.
 *
 * Everything after the given names is filler, and a camera reading filler off
 * a creased or glared page will sometimes see letters in it. Those letters
 * cannot be part of a name, because ICAO separates name components with a
 * single <, never a run of them -- so the given names stop at the first gap.
 * Joining across the gap instead is how "MOHAMMAD RAKIB" became
 * "MOHAMMAD RAKIB CC" on a photograph taken in the dark.
 */
function readName(field) {
  const [surnamePart, ...rest] = field.split('<<');
  const tidy = (s) => s.replace(/</g, ' ').replace(/\s+/g, ' ').trim();
  const given = [];
  for (const part of rest) {
    if (!part) break;
    given.push(part);
  }
  return {
    surname: tidy(surnamePart || ''),
    given_name: tidy(given.join(' ')),
  };
}

/**
 * Puts line 1 back in step when the camera invented or dropped a character
 * before the document code.
 *
 * Line 1 carries no check digit, so a single stray character at its start
 * shifts the whole name one place and there is nothing in line 1 itself to
 * notice it by -- a photograph tilted five degrees read "JP<BGDHOSSAIN" and
 * gave the surname as "DHOSSAIN". Line 2 carries the evidence instead: its
 * nationality is the issuing state for all but a handful of passports, and
 * although that field has no check digit of its own it is wedged between the
 * passport number and the birth date, which both do -- so when those agree the
 * three letters are at least known to be in the right place. A shift is then
 * accepted only when it makes the document code a P *and* lines the issuing
 * state up with that nationality: four characters that have to fall in
 * together, which stray noise will not manage.
 */
function alignLine1(line1, nationality) {
  const fits = (text) => text[0] === 'P' && text.slice(2, 5) === nationality;
  if (!/^[A-Z]{3}$/.test(nationality) || fits(line1)) return line1;
  for (const shift of [1, 2]) {
    const candidate = pad(line1.slice(shift));
    if (fits(candidate)) return candidate;
  }
  // A dropped character is the same fault seen from the other side. Only the
  // document code can be put back, because that is the one character of line 1
  // whose value is known in advance.
  const restored = pad(`P${line1}`);
  return fits(restored) ? restored : line1;
}

/**
 * How the nationality field is already filled in by hand across this database
 * -- "Bangladeshi", not "Bangladesh". A scan that wrote the country name would
 * leave two spellings of the same nationality in the same column.
 */
const DEMONYMS = {
  BGD: 'Bangladeshi', IND: 'Indian', PAK: 'Pakistani', NPL: 'Nepali', LKA: 'Sri Lankan',
  MMR: 'Burmese', BTN: 'Bhutanese', MDV: 'Maldivian', THA: 'Thai', MYS: 'Malaysian',
  SGP: 'Singaporean', IDN: 'Indonesian', PHL: 'Filipino', VNM: 'Vietnamese', CHN: 'Chinese',
  JPN: 'Japanese', KOR: 'South Korean', ARE: 'Emirati', SAU: 'Saudi', QAT: 'Qatari',
  KWT: 'Kuwaiti', OMN: 'Omani', BHR: 'Bahraini', JOR: 'Jordanian', EGY: 'Egyptian',
  TUR: 'Turkish', GBR: 'British', USA: 'American', CAN: 'Canadian', AUS: 'Australian',
  NZL: 'New Zealander', ZAF: 'South African', RUS: 'Russian',
};

/** ISO 3166 alpha-3 codes a Bangladeshi agency meets, for a readable label. */
const COUNTRIES = {
  BGD: 'Bangladesh', IND: 'India', PAK: 'Pakistan', NPL: 'Nepal', LKA: 'Sri Lanka',
  MMR: 'Myanmar', BTN: 'Bhutan', MDV: 'Maldives', THA: 'Thailand', MYS: 'Malaysia',
  SGP: 'Singapore', IDN: 'Indonesia', PHL: 'Philippines', VNM: 'Vietnam', CHN: 'China',
  JPN: 'Japan', KOR: 'South Korea', ARE: 'United Arab Emirates', SAU: 'Saudi Arabia',
  QAT: 'Qatar', KWT: 'Kuwait', OMN: 'Oman', BHR: 'Bahrain', JOR: 'Jordan', EGY: 'Egypt',
  TUR: 'Turkey', GBR: 'United Kingdom', USA: 'United States', CAN: 'Canada',
  AUS: 'Australia', NZL: 'New Zealand', ZAF: 'South Africa', RUS: 'Russia',
};

/**
 * Repairs a field whose check digit disagrees, by undoing the character
 * confusions a camera makes.
 *
 * Only characters that have a known look-alike are touched, at most two of
 * them, and the result is accepted only when exactly one reading satisfies the
 * check digit. Where two different readings both fit, the field is left as it
 * was and reported as unreliable: a passport number guessed wrong is worse
 * than one typed by hand, because it silently attaches a client's file to
 * somebody else's document.
 */
function repairField(field, want) {
  if (checkDigit(field) === want) return { value: field, ok: true, repaired: false };

  // Two readings can both satisfy a check digit -- "AO1234567" and "4O1234567"
  // genuinely do, and the composite digit cannot separate them either. So the
  // candidates are ranked by how a passport number is actually made up. Most
  // issuing states leave O, Q, D, I and L out of passport numbers for exactly
  // this reason, so one of those letters almost certainly started life as a
  // digit; a letter like A or T may well belong there; and a reading that puts
  // a letter where the camera saw a digit is the least likely of all.
  const TIERS = [
    { O: '0', Q: '0', D: '0', I: '1', L: '1' },
    { S: '5', B: '8', G: '6', Z: '2', U: '0', A: '4', T: '7' },
    TO_LETTER,
  ];

  const put = (text, changes) => {
    const chars = text.split('');
    for (const [i, alt] of changes) chars[i] = alt;
    return chars.join('');
  };

  for (const tier of TIERS) {
    const swaps = [];
    for (let i = 0; i < field.length; i += 1) {
      const alt = tier[field[i]];
      if (alt) swaps.push([i, alt]);
    }

    const matches = new Set();
    for (const swap of swaps) {
      const candidate = put(field, [swap]);
      if (checkDigit(candidate) === want) matches.add(candidate);
    }
    if (!matches.size) {
      for (let a = 0; a < swaps.length; a += 1) {
        for (let b = a + 1; b < swaps.length; b += 1) {
          const candidate = put(field, [swaps[a], swaps[b]]);
          if (checkDigit(candidate) === want) matches.add(candidate);
        }
      }
    }
    if (matches.size === 1) return { value: [...matches][0], ok: true, repaired: true };
    if (matches.size > 1) return { value: field, ok: false, repaired: false, ambiguous: true };
  }

  return { value: field, ok: false, repaired: false };
}

/**
 * Reads a TD3 machine-readable zone.
 *
 * @returns {{ok: boolean, fields: object, checks: object, problems: string[], lines: string[]}}
 *   `fields` is what would go on the customer form, `checks` says which check
 *   digits agreed, and `problems` is written for the person holding the
 *   passport, not for a developer.
 */
export function parseMrz(raw) {
  const lines = extractLines(raw);
  if (!lines) {
    return { ok: false, fields: {}, checks: {}, lines: [], problems: ['No machine-readable lines found.'] };
  }

  const [line1, line2] = lines;
  const problems = [];
  const checks = {};

  // ── Line 1: document type, issuing state, name ──────────────────────────
  const aligned = alignLine1(line1, lettersOnly(line2.slice(10, 13)));
  const documentCode = aligned.slice(0, 2).replace(/</g, '');
  if (!documentCode.startsWith('P')) problems.push('This does not look like a passport page.');
  const issuer = lettersOnly(aligned.slice(2, 5));
  const { surname, given_name } = readName(aligned.slice(5, 44));

  // ── Line 2: the fields with check digits ───────────────────────────────
  // The passport number may legitimately contain letters, so it keeps them;
  // every other field here is numeric and gets the digit correction.
  let passportNo = line2.slice(0, 9);
  let passportCheck = digitsOnly(line2.slice(9, 10));
  const nationality = lettersOnly(line2.slice(10, 13));
  let birth = digitsOnly(line2.slice(13, 19));
  const birthCheck = digitsOnly(line2.slice(19, 20));
  const sexChar = line2.slice(20, 21);
  let expiry = digitsOnly(line2.slice(21, 27));
  const expiryCheck = digitsOnly(line2.slice(27, 28));
  const optional = line2.slice(28, 42);
  const optionalCheck = digitsOnly(line2.slice(42, 43));
  const compositeCheck = digitsOnly(line2.slice(43, 44));

  // A passport number mixes letters and digits, so it cannot simply be forced
  // to digits the way a date can; "AO1234567" must become "A01234567" without
  // the leading A being turned into a 4. The repair below is deliberate about
  // that, and refuses rather than guesses when more than one reading fits.
  const repaired = repairField(passportNo, passportCheck);
  passportNo = repaired.value;
  checks.passport_no = repaired.ok;
  if (repaired.ambiguous) problems.push('The passport number could be read more than one way — check it against the passport.');

  /** The composite digit implied by a given reading of the number and its digit. */
  const compositeFor = (number, numberCheck) => checkDigit(number + numberCheck
    + digitsOnly(line2.slice(13, 19)) + digitsOnly(line2.slice(19, 20))
    + digitsOnly(line2.slice(21, 27)) + digitsOnly(line2.slice(27, 28))
    + line2.slice(28, 42) + digitsOnly(line2.slice(42, 43)));

  // Worth knowing, because it is tempting to assume otherwise: the composite
  // digit cannot adjudicate the passport number. ICAO's composite weights the
  // nine characters 7,3,1,7,3,1,7,3,1 -- exactly the weights the number's own
  // check digit uses -- and then weights that digit by 7. So two readings that
  // satisfy the same field digit differ by a multiple of ten there, and their
  // composites are congruent too. Whenever the field digit is satisfied the
  // composite follows, by construction. It genuinely does check the dates,
  // whose weights are rotated by their position in the line, and it catches a
  // line that has slipped out of step; it says nothing extra about these nine
  // characters. The only independent witness for them is a second reading of
  // the photograph, which is why the scanner asks two of them to agree.
  // A check digit is arithmetic, and arithmetic is happy to agree about
  // "3M3269" -- which is what a shifted line puts where the expiry belongs.
  // Agreeing is therefore necessary but not sufficient: the field also has to
  // be a value of the right shape, or the scanner would show a tick beside a
  // blank box.
  checks.dob = checkDigit(birth) === birthCheck && Boolean(mrzDate(birth, 'birth'));
  checks.expiry = checkDigit(expiry) === expiryCheck && Boolean(mrzDate(expiry, 'expiry'));
  checks.optional = optional.replace(/</g, '') === '' || checkDigit(optional) === optionalCheck;
  if (!passportNo.replace(/</g, '')) checks.passport_no = false;

  // Checked against the values actually believed rather than the raw pixels, so
  // that a date read as "88O412" and corrected to "880412" is judged on the
  // correction. What it is good for is the line as a whole: it spans both dates
  // and the optional data with their weights rotated, so a line that has
  // slipped out of step cannot satisfy it.
  checks.composite = compositeFor(passportNo, passportCheck) === compositeCheck;

  // A number read straight off the page and agreeing with its own check digit
  // is evidence. A number that only agrees because characters were *changed* is
  // a guess, and on a line the camera mangled it is a guess built on nothing --
  // which is how a badly lit photograph once produced a confident "88X689123".
  // The composite cannot referee this, for the reason set out above, so the
  // test is whether the rest of the line read cleanly: both dates agreeing
  // means the characters around the number were legible and in place.
  checks.passport_no_repaired = repaired.repaired;
  if (repaired.repaired && !(checks.dob && checks.expiry)) {
    checks.passport_no = false;
    problems.push('The passport number needed correcting and the rest of the line did not read cleanly — type it in by hand.');
  }
  if (repaired.repaired && !checks.composite) {
    checks.passport_no = false;
    problems.push('The passport number needed correcting and nothing else on the line agrees with the correction — type it in by hand.');
  }

  const dob = mrzDate(birth, 'birth');
  const passportExpiry = mrzDate(expiry, 'expiry');

  // Only when the arithmetic itself disagreed, and only when nothing more
  // specific has been said already: two notices about one field read as two
  // separate faults.
  if (!repaired.ok && !repaired.ambiguous) {
    problems.push('The passport number did not pass its check digit — type it in by hand.');
  }
  if (!checks.dob || !dob) problems.push('The date of birth did not pass its check digit.');
  if (!checks.expiry || !passportExpiry) problems.push('The expiry date did not pass its check digit.');
  if (!surname && !given_name) problems.push('No name could be read.');

  // Nationality has no check digit, so a misread goes unnoticed by the
  // arithmetic -- and "B6D" is not a country. Three capitals is the least a
  // country code can be, and when the field does not manage even that, line 1's
  // issuing state stands in: for all but a handful of passports it is the same
  // three letters, and it is a second place on the page to have read them from.
  const code = (c) => (/^[A-Z]{3}$/.test(c) ? c : '');
  const nationalityCode = code(nationality) || code(issuer);
  const issuerCode = code(issuer) || code(nationality);

  const fields = {
    given_name,
    surname,
    passport_no: passportNo.replace(/</g, ''),
    nationality: DEMONYMS[nationalityCode] || COUNTRIES[nationalityCode] || nationalityCode || null,
    nationality_code: nationalityCode || null,
    nationality_country: COUNTRIES[nationalityCode] || nationalityCode || null,
    issuing_country: COUNTRIES[issuerCode] || issuerCode || null,
    dob,
    passport_expiry: passportExpiry,
    gender: sexChar === 'M' ? 'Male' : sexChar === 'F' ? 'Female' : null,
  };

  // Expired or nearly expired passports are the single most common reason an
  // application is refused, so say so while the passport is still in hand.
  if (passportExpiry) {
    const days = Math.round((new Date(passportExpiry) - new Date()) / 86400000);
    if (days < 0) problems.push(`This passport expired on ${passportExpiry}.`);
    else if (days < 180) problems.push(`This passport expires in ${days} days — most embassies want six months.`);
  }

  // "ok" means every field a form would be filled from can be trusted.
  const ok = checks.passport_no && checks.dob && checks.expiry && Boolean(dob && passportExpiry);
  return { ok, fields, checks, lines, problems };
}
