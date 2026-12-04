// Extra boundary and edge cases for src/orders.js (test cycle 2026-12-04).
// Case IDs (ORD-*) match docs/test-reports/2026-12-04-cake-shop.md.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { validateOrder, addDays } from '../src/orders.js';
import { MIN_LEAD_DAYS, MAX_LEAD_DAYS, MAX_MESSAGE_LENGTH } from '../src/config.js';

const TODAY = '2026-12-04';
const CAKES = {
  1: { id: 1, base_price_cents: 85000, available: 1 },
  3: { id: 3, base_price_cents: 95000, available: 1 },
};
const findCake = (id) => CAKES[id];

const validInput = (overrides = {}) => ({
  cakeId: 1,
  size: '6in',
  message: '',
  neededOn: addDays(TODAY, MIN_LEAD_DAYS),
  fulfilment: 'pickup',
  customerName: 'Asha',
  email: 'asha@example.com',
  phone: '+91 98765-43210',
  notes: '',
  ...overrides,
});

const check = (overrides, today = TODAY) => validateOrder(validInput(overrides), { findCake, today });
const errorsFor = (overrides, today) => check(overrides, today).errors;

const MSG_DATE = 'Please choose a date.';
const MSG_FAR = `Orders can be placed up to ${MAX_LEAD_DAYS} days ahead.`;
const tooSoon = (today) =>
  `We need at least ${MIN_LEAD_DAYS} days' notice. The earliest date is ${addDays(today, MIN_LEAD_DAYS)}.`;

describe('ORD-N-03 cakeId must be a number or numeric string', () => {
  // Regression (BUG-01): Number(true) === 1 and Number([3]) === 3, so a boolean or an
  // array used to be accepted as a cake id and the order was saved for that cake.
  const cases = [
    ['true', true],
    ['an array [1]', [1]],
    ['an array ["3"]', ['3']],
    ['null', null],
    ['an empty string', ''],
    ['false', false],
  ];
  for (const [label, cakeId] of cases) {
    test(`rejects cakeId ${label}`, () => {
      assert.deepEqual(errorsFor({ cakeId }), { cakeId: 'Please choose a cake from the menu.' });
    });
  }

  test('still accepts a number and a numeric string', () => {
    assert.equal(check({ cakeId: 3 }).order.cakeId, 3);
    assert.equal(check({ cakeId: '3' }).order.cakeId, 3);
  });
});

describe('ORD-B-04 date window with today = 2026-12-04 (crosses a year end)', () => {
  test('earliest and latest dates are 2026-12-06 and 2027-03-04', () => {
    assert.equal(addDays(TODAY, MIN_LEAD_DAYS), '2026-12-06');
    assert.equal(addDays(TODAY, MAX_LEAD_DAYS), '2027-03-04');
  });
  test('2026-12-05 is too soon', () => {
    assert.deepEqual(errorsFor({ neededOn: '2026-12-05' }), { neededOn: tooSoon(TODAY) });
  });
  test('2026-12-06 is accepted', () => {
    assert.equal(errorsFor({ neededOn: '2026-12-06' }), undefined);
  });
  test('2027-01-01 (next year) is accepted', () => {
    assert.equal(errorsFor({ neededOn: '2027-01-01' }), undefined);
  });
  test('2027-03-04 is accepted', () => {
    assert.equal(errorsFor({ neededOn: '2027-03-04' }), undefined);
  });
  test('2027-03-05 is too far', () => {
    assert.deepEqual(errorsFor({ neededOn: '2027-03-05' }), { neededOn: MSG_FAR });
  });
});

describe('ORD-B-06 latest date lands on a leap day', () => {
  const today = '2027-12-01'; // + 90 days = 2028-02-29
  test('2028-02-29 is accepted', () => {
    assert.equal(errorsFor({ neededOn: '2028-02-29' }, today), undefined);
  });
  test('2028-03-01 is too far', () => {
    assert.deepEqual(errorsFor({ neededOn: '2028-03-01' }, today), { neededOn: MSG_FAR });
  });
});

describe('ORD-B-07 earliest date lands on a leap day', () => {
  const today = '2028-02-27';
  test('2028-02-28 is too soon', () => {
    assert.deepEqual(errorsFor({ neededOn: '2028-02-28' }, today), { neededOn: tooSoon(today) });
  });
  test('2028-02-29 is accepted', () => {
    assert.equal(errorsFor({ neededOn: '2028-02-29' }, today), undefined);
  });
});

describe('ORD-B-08 earliest date crosses a month end', () => {
  const today = '2026-01-30';
  test('2026-01-31 is too soon and the message names 2026-02-01', () => {
    assert.deepEqual(errorsFor({ neededOn: '2026-01-31' }, today), { neededOn: tooSoon(today) });
    assert.match(tooSoon(today), /2026-02-01/);
  });
  test('2026-02-01 is accepted', () => {
    assert.equal(errorsFor({ neededOn: '2026-02-01' }, today), undefined);
  });
});

describe('ORD-B-09 message length with non-ASCII text', () => {
  // Agreed earlier: emoji count as 2 characters (same as the browser's maxlength).
  test(`${MAX_MESSAGE_LENGTH / 2} emoji (= ${MAX_MESSAGE_LENGTH} UTF-16 units) is accepted`, () => {
    const message = '🎂'.repeat(MAX_MESSAGE_LENGTH / 2);
    assert.equal(check({ message }).order.message, message);
  });
  test(`${MAX_MESSAGE_LENGTH / 2 + 1} emoji is rejected`, () => {
    assert.deepEqual(errorsFor({ message: '🎂'.repeat(MAX_MESSAGE_LENGTH / 2 + 1) }), {
      message: `Cake message can be at most ${MAX_MESSAGE_LENGTH} characters.`,
    });
  });
  test(`${MAX_MESSAGE_LENGTH} Devanagari letters are accepted`, () => {
    const message = 'क'.repeat(MAX_MESSAGE_LENGTH);
    assert.equal(check({ message }).order.message, message);
  });
});

describe('ORD-E-04..06 whitespace and odd characters', () => {
  test('ORD-E-04 a whitespace-only message is saved as empty', () => {
    const { order, errors } = check({ message: ' \t\n ' });
    assert.equal(errors, undefined);
    assert.equal(order.message, '');
  });

  test('ORD-E-05 non-breaking spaces and tabs around the date and email are trimmed', () => {
    const { order, errors } = check({ neededOn: '\u00A02026-12-06\t', email: '\u00A0asha@example.com\n' });
    assert.equal(errors, undefined);
    assert.equal(order.neededOn, '2026-12-06');
    assert.equal(order.email, 'asha@example.com');
  });

  for (const [label, neededOn] of [
    ['full-width digits', '２０２６-１２-０６'],
    ['a signed year', '+2026-12-06'],
    ['two dates on two lines', '2026-12-06\n2026-12-07'],
    ['an array holding a date', ['2026-12-06']],
  ]) {
    test(`ORD-E-06 rejects ${label} as not a date`, () => {
      assert.deepEqual(errorsFor({ neededOn }), { neededOn: MSG_DATE });
    });
  }

  test('ORD-E-06 an XSS string in the message is kept verbatim (pages insert it as text)', () => {
    const message = '<script>alert(1)</script>';
    assert.equal(check({ message }).order.message, message);
  });
});

describe('ORD-E-07 phone must look like a phone number (regression: BUG-02)', () => {
  // BUG-02: the regex used \s and had no digit count, so '-------' or a line break passed.
  // Rule now: 7-20 characters of digits, spaces (incl. non-breaking) and + ( ) -, with >= 7 digits.
  for (const [label, phone] of [
    ['no digits at all', '-------'],
    ['only brackets and plus signs', '+()+()+'],
    ['a line break inside', '98765\n43210'],
    ['a tab inside', '98765\t43210'],
    ['only 6 digits padded to 7+ characters', '+1 (23) 456'],
  ]) {
    test(`rejects a phone with ${label}`, () => {
      assert.deepEqual(errorsFor({ phone }), { phone: 'Please enter a valid phone number.' });
    });
  }

  for (const [label, phone] of [
    ['exactly 7 digits', '5551234'],
    ['a non-breaking space from copy-paste', '98765\u00A043210'],
    ['Indian format with country code', '+91 98765-43210'],
  ]) {
    test(`accepts a phone with ${label}`, () => {
      assert.equal(errorsFor({ phone }), undefined);
    });
  }
});

// ---------------------------------------------------------------- fix verification 2026-12-04: BUG-02 phone
describe('Fix verification (BUG-02): phone boundaries and odd characters', () => {
  const BAD = { phone: 'Please enter a valid phone number.' };

  test('ORD-P-06 accepts exactly 20 characters using every allowed symbol', () => {
    const phone = '+91 (98765) 43210-00';
    assert.equal(phone.length, 20);
    assert.equal(check({ phone }).order.phone, phone);
  });

  test('ORD-P-06b accepts exactly 20 characters with a non-breaking space inside', () => {
    const phone = '+91\u00A0(98765) 43210-00';
    assert.equal(phone.length, 20);
    assert.equal(check({ phone }).order.phone, phone);
  });

  for (const [label, phone] of [
    ['7 characters but only 6 digits', '123-456'],
    ['7 characters, 6 digits and a non-breaking space', '123\u00A0456'],
    ['21 characters with symbols', '+91 (98765) 43210-001'],
    ['21 digits', '1'.repeat(21)],
    ['20 characters but only 6 digits', '+(1)-(2)-(3)-(4)(5)6'],
  ]) {
    test(`ORD-B-10 rejects ${label}`, () => {
      assert.deepEqual(errorsFor({ phone }), BAD);
    });
  }

  for (const [label, phone, saved] of [
    ['plain spaces around 20 digits', `  ${'1'.repeat(20)}  `, '1'.repeat(20)],
    ['non-breaking and ideographic spaces around 7 digits', '\u00A0\u30005551234\u3000\u00A0', '5551234'],
    ['a tab and a line break around the number', '\t+91 98765-43210\n', '+91 98765-43210'],
  ]) {
    test(`ORD-B-11 trims ${label} before counting`, () => {
      assert.equal(check({ phone }).order.phone, saved);
    });
  }

  for (const [label, phone] of [
    ['an array holding a valid number', ['5551234']],
    ['an object', { phone: '5551234' }],
    ['null', null],
    ['true', true],
    ['an empty string', ''],
    ['only spaces', '       '],
  ]) {
    test(`ORD-N-05 rejects ${label}`, () => {
      assert.deepEqual(errorsFor({ phone }), BAD);
    });
  }

  for (const [label, phone] of [
    ['full-width digits', '５５５１２３４'],
    ['Devanagari digits', '५५५१२३४'],
    ['Arabic-Indic digits', '٥٥٥١٢٣٤'],
    ['dots', '98765.43210'],
    ['a slash', '98765/43210'],
    ['an extension', '5551234 x12'],
    ['a star', '*5551234'],
    ['a zero-width space inside', '98765\u200B43210'],
    ['an ideographic space inside', '98765\u300043210'],
  ]) {
    test(`ORD-N-06 rejects a phone with ${label}`, () => {
      assert.deepEqual(errorsFor({ phone }), BAD);
    });
  }

  for (const [label, phone] of [
    ['a narrow no-break space (U+202F) inside', '98765\u202F43210'],
    ['a figure space (U+2007) inside', '98765\u200743210'],
  ]) {
    test(
      `ORD-E-09 accepts ${label}, like U+00A0`,
      () => {
        assert.equal(errorsFor({ phone }), undefined);
      },
    );
  }
});
