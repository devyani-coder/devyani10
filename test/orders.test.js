import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { validateOrder, priceCents, addDays, localDate } from '../src/orders.js';
import {
  SIZES,
  DELIVERY_FEE_CENTS,
  MIN_LEAD_DAYS,
  MAX_LEAD_DAYS,
  MAX_MESSAGE_LENGTH,
} from '../src/config.js';

const TODAY = '2026-06-15';
const CAKES = {
  1: { id: 1, base_price_cents: 3200, available: 1 },
  2: { id: 2, base_price_cents: 2800, available: 0 },
};
const findCake = (id) => CAKES[id];
const ctx = { findCake, today: TODAY };

const validInput = (overrides = {}) => ({
  cakeId: 1,
  size: '8in',
  message: 'Happy Birthday',
  neededOn: addDays(TODAY, MIN_LEAD_DAYS + 1),
  fulfilment: 'pickup',
  customerName: 'Ada Lovelace',
  email: 'ada@example.com',
  phone: '+1 (555) 123-4567',
  notes: 'No nuts please',
  ...overrides,
});

/** Errors from validating a valid order with some fields overridden (undefined if valid). */
const errorsFor = (overrides) => validateOrder(validInput(overrides), ctx).errors;

describe('localDate', () => {
  test('formats a local date as YYYY-MM-DD with zero padding', () => {
    assert.equal(localDate(new Date(2026, 0, 5, 12, 0)), '2026-01-05');
  });

  test('uses the local calendar day late in the evening', () => {
    assert.equal(localDate(new Date(2026, 11, 31, 23, 59, 59)), '2026-12-31');
  });

  test('uses the local calendar day just after midnight', () => {
    assert.equal(localDate(new Date(2027, 0, 1, 0, 0, 1)), '2027-01-01');
  });
});

describe('addDays', () => {
  const cases = [
    ['2026-06-15', 0, '2026-06-15'],
    ['2026-06-15', 2, '2026-06-17'],
    ['2026-06-30', 1, '2026-07-01'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-02-28', 1, '2026-03-01'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2026-06-15', 90, '2026-09-13'],
  ];
  for (const [start, days, expected] of cases) {
    test(`${start} + ${days} days = ${expected}`, () => {
      assert.equal(addDays(start, days), expected);
    });
  }
});

describe('priceCents', () => {
  for (const size of Object.keys(SIZES)) {
    test(`pickup ${size} = base + size extra`, () => {
      assert.equal(
        priceCents({ basePriceCents: 3000, size, fulfilment: 'pickup' }),
        3000 + SIZES[size].extraCents,
      );
    });
    test(`delivery ${size} = base + size extra + delivery fee`, () => {
      assert.equal(
        priceCents({ basePriceCents: 3000, size, fulfilment: 'delivery' }),
        3000 + SIZES[size].extraCents + DELIVERY_FEE_CENTS,
      );
    });
  }

  test('uses the given base price (not a constant)', () => {
    const a = priceCents({ basePriceCents: 1000, size: '6in', fulfilment: 'pickup' });
    const b = priceCents({ basePriceCents: 2500, size: '6in', fulfilment: 'pickup' });
    assert.equal(b - a, 1500);
  });
});

describe('validateOrder: happy path', () => {
  test('returns a normalised order with no errors for valid pickup input', () => {
    const result = validateOrder(validInput(), ctx);
    assert.equal(result.errors, undefined);
    assert.deepEqual(result.order, {
      cakeId: 1,
      size: '8in',
      message: 'Happy Birthday',
      neededOn: addDays(TODAY, MIN_LEAD_DAYS + 1),
      fulfilment: 'pickup',
      address: '',
      customerName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+1 (555) 123-4567',
      notes: 'No nuts please',
      design: '', // only "Design your own cake" orders have a design (2026-12-09)
      totalCents: 3200 + SIZES['8in'].extraCents,
    });
  });

  test('delivery order keeps the address and adds the delivery fee', () => {
    const { order, errors } = validateOrder(
      validInput({ fulfilment: 'delivery', address: '1 Cake Lane' }),
      ctx,
    );
    assert.equal(errors, undefined);
    assert.equal(order.address, '1 Cake Lane');
    assert.equal(order.totalCents, 3200 + SIZES['8in'].extraCents + DELIVERY_FEE_CENTS);
  });

  test('trims whitespace from string fields', () => {
    const { order } = validateOrder(
      validInput({
        size: ' 6in ',
        message: '  Hi  ',
        customerName: '  Ada  ',
        email: ' ada@example.com ',
        phone: ' 5551234 ',
        notes: '  x  ',
        fulfilment: ' delivery ',
        address: '  1 Cake Lane  ',
      }),
      ctx,
    );
    assert.deepEqual(
      {
        size: order.size,
        message: order.message,
        customerName: order.customerName,
        email: order.email,
        phone: order.phone,
        notes: order.notes,
        fulfilment: order.fulfilment,
        address: order.address,
      },
      {
        size: '6in',
        message: 'Hi',
        customerName: 'Ada',
        email: 'ada@example.com',
        phone: '5551234',
        notes: 'x',
        fulfilment: 'delivery',
        address: '1 Cake Lane',
      },
    );
  });

  test('accepts a numeric-string cakeId and returns it as a number', () => {
    const { order } = validateOrder(validInput({ cakeId: '1' }), ctx);
    assert.equal(order.cakeId, 1);
  });

  test('optional message and notes may be omitted', () => {
    const { order, errors } = validateOrder(validInput({ message: undefined, notes: undefined }), ctx);
    assert.equal(errors, undefined);
    assert.equal(order.message, '');
    assert.equal(order.notes, '');
  });

  test('ignores a client-supplied total and computes the price server-side', () => {
    const { order } = validateOrder(validInput({ totalCents: 1, size: '6in' }), ctx);
    assert.equal(order.totalCents, 3200 + SIZES['6in'].extraCents);
  });
});

describe('validateOrder: whole-body input', () => {
  const required = ['cakeId', 'customerName', 'email', 'fulfilment', 'neededOn', 'phone', 'size'];
  const cases = [
    ['null', null],
    ['undefined', undefined],
    ['a string', 'hello'],
    ['an empty object', {}],
  ];
  for (const [label, input] of cases) {
    test(`${label} reports every required field and no order`, () => {
      const { errors, order } = validateOrder(input, ctx);
      assert.equal(order, undefined);
      assert.deepEqual(Object.keys(errors).sort(), required);
    });
  }
});

describe('validateOrder: cakeId', () => {
  const cases = [
    ['missing', undefined],
    ['an unknown id', 999],
    ['an unavailable cake', 2],
    ['a non-integer', 1.5],
    ['a non-numeric string', 'abc'],
    ['an object', { id: 1 }],
  ];
  for (const [label, cakeId] of cases) {
    test(`rejects ${label}`, () => {
      assert.deepEqual(errorsFor({ cakeId }), { cakeId: 'Please choose a cake from the menu.' });
    });
  }
});

describe('validateOrder: size', () => {
  for (const size of Object.keys(SIZES)) {
    test(`accepts ${size}`, () => {
      assert.equal(errorsFor({ size }), undefined);
    });
  }
  const bad = [
    ['missing', undefined],
    ['an unknown size', '12in'],
    ['wrong case', '8IN'],
    ['an inherited prototype key', 'toString'],
    ['a number', 8],
  ];
  for (const [label, size] of bad) {
    test(`rejects ${label}`, () => {
      assert.deepEqual(errorsFor({ size }), { size: 'Please choose a size.' });
    });
  }
});

describe('validateOrder: message', () => {
  test(`accepts exactly MAX_MESSAGE_LENGTH (${MAX_MESSAGE_LENGTH}) characters`, () => {
    assert.equal(errorsFor({ message: 'a'.repeat(MAX_MESSAGE_LENGTH) }), undefined);
  });

  test('rejects MAX_MESSAGE_LENGTH + 1 characters', () => {
    assert.deepEqual(errorsFor({ message: 'a'.repeat(MAX_MESSAGE_LENGTH + 1) }), {
      message: `Cake message can be at most ${MAX_MESSAGE_LENGTH} characters.`,
    });
  });

  test('measures length after trimming', () => {
    assert.equal(errorsFor({ message: `  ${'a'.repeat(MAX_MESSAGE_LENGTH)}  ` }), undefined);
  });

  test('keeps unicode text intact', () => {
    const { order } = validateOrder(validInput({ message: 'Joyeux anniversaire, Zoë!' }), ctx);
    assert.equal(order.message, 'Joyeux anniversaire, Zoë!');
  });

  test('treats a non-string message as empty', () => {
    const { order } = validateOrder(validInput({ message: 12345 }), ctx);
    assert.equal(order.message, '');
  });
});

describe('validateOrder: neededOn', () => {
  const earliest = addDays(TODAY, MIN_LEAD_DAYS);
  const latest = addDays(TODAY, MAX_LEAD_DAYS);

  test(`accepts exactly MIN_LEAD_DAYS (${MIN_LEAD_DAYS}) ahead`, () => {
    assert.equal(errorsFor({ neededOn: earliest }), undefined);
  });

  test(`accepts exactly MAX_LEAD_DAYS (${MAX_LEAD_DAYS}) ahead`, () => {
    assert.equal(errorsFor({ neededOn: latest }), undefined);
  });

  test('rejects one day before the earliest date, naming the earliest date', () => {
    assert.deepEqual(errorsFor({ neededOn: addDays(TODAY, MIN_LEAD_DAYS - 1) }), {
      neededOn: `We need at least ${MIN_LEAD_DAYS} days' notice. The earliest date is ${earliest}.`,
    });
  });

  test('rejects today', () => {
    assert.match(errorsFor({ neededOn: TODAY }).neededOn, /notice/);
  });

  test('rejects a past date', () => {
    assert.match(errorsFor({ neededOn: '2020-01-01' }).neededOn, /notice/);
  });

  test('rejects one day after the latest date', () => {
    assert.deepEqual(errorsFor({ neededOn: addDays(TODAY, MAX_LEAD_DAYS + 1) }), {
      neededOn: `Orders can be placed up to ${MAX_LEAD_DAYS} days ahead.`,
    });
  });

  test('accepts the minimum lead time across a year boundary', () => {
    const today = '2026-12-31';
    const result = validateOrder(validInput({ neededOn: addDays(today, MIN_LEAD_DAYS) }), { findCake, today });
    assert.equal(result.errors, undefined);
    assert.equal(result.order.neededOn, addDays(today, MIN_LEAD_DAYS));
  });

  test('rejects one day short of the minimum lead time across a year boundary', () => {
    const today = '2026-12-31';
    const result = validateOrder(validInput({ neededOn: addDays(today, MIN_LEAD_DAYS - 1) }), { findCake, today });
    assert.match(result.errors.neededOn, /notice/);
  });

  test('accepts Feb 29 in a leap year', () => {
    const result = validateOrder(validInput({ neededOn: '2028-02-29' }), { findCake, today: '2028-02-20' });
    assert.equal(result.errors, undefined);
  });

  const notDates = [
    ['missing', undefined],
    ['an empty string', ''],
    ['Feb 30', '2026-02-30'],
    ['Feb 29 in a non-leap year', '2027-02-29'],
    ['month 13', '2026-13-01'],
    ['day 00', '2026-07-00'],
    ['April 31', '2026-04-31'],
    ['an unpadded date', '2026-7-1'],
    ['US format', '07/01/2026'],
    ['an ISO datetime', '2026-07-01T00:00:00Z'],
    ['a word', 'tomorrow'],
    ['a number', 20260701],
  ];
  for (const [label, neededOn] of notDates) {
    test(`rejects ${label} as not a date`, () => {
      assert.deepEqual(errorsFor({ neededOn }), { neededOn: 'Please choose a date.' });
    });
  }
});

describe('validateOrder: fulfilment and address', () => {
  const bad = [
    ['missing', undefined],
    ['an unknown value', 'shipping'],
    ['wrong case', 'Pickup'],
  ];
  for (const [label, fulfilment] of bad) {
    test(`rejects fulfilment that is ${label}`, () => {
      assert.deepEqual(errorsFor({ fulfilment }), { fulfilment: 'Please choose pickup or delivery.' });
    });
  }

  test('delivery without an address is rejected', () => {
    assert.deepEqual(errorsFor({ fulfilment: 'delivery' }), { address: 'Please enter a delivery address.' });
  });

  test('delivery with a whitespace-only address is rejected', () => {
    assert.deepEqual(errorsFor({ fulfilment: 'delivery', address: '   ' }), {
      address: 'Please enter a delivery address.',
    });
  });

  test('delivery accepts an address of exactly 300 characters', () => {
    assert.equal(errorsFor({ fulfilment: 'delivery', address: 'a'.repeat(300) }), undefined);
  });

  test('delivery rejects an address of 301 characters', () => {
    assert.deepEqual(errorsFor({ fulfilment: 'delivery', address: 'a'.repeat(301) }), {
      address: 'Address is too long.',
    });
  });

  test('pickup ignores and discards any address, even an over-long one', () => {
    const { order, errors } = validateOrder(validInput({ fulfilment: 'pickup', address: 'a'.repeat(1000) }), ctx);
    assert.equal(errors, undefined);
    assert.equal(order.address, '');
  });

  test('pickup does not charge the delivery fee', () => {
    const { order } = validateOrder(validInput({ fulfilment: 'pickup', address: '1 Cake Lane' }), ctx);
    assert.equal(order.totalCents, 3200 + SIZES['8in'].extraCents);
  });

  test('an invalid fulfilment does not also demand an address', () => {
    assert.deepEqual(errorsFor({ fulfilment: 'shipping', address: '' }), {
      fulfilment: 'Please choose pickup or delivery.',
    });
  });
});

describe('validateOrder: customerName', () => {
  test('accepts exactly 100 characters', () => {
    assert.equal(errorsFor({ customerName: 'a'.repeat(100) }), undefined);
  });

  test('rejects 101 characters', () => {
    assert.deepEqual(errorsFor({ customerName: 'a'.repeat(101) }), { customerName: 'Name is too long.' });
  });

  const bad = [
    ['missing', undefined],
    ['empty', ''],
    ['whitespace only', '   '],
    ['not a string', 42],
  ];
  for (const [label, customerName] of bad) {
    test(`rejects a name that is ${label}`, () => {
      assert.deepEqual(errorsFor({ customerName }), { customerName: 'Please enter your name.' });
    });
  }
});

describe('validateOrder: email', () => {
  const domain = '@example.com';

  test('accepts an email of exactly 200 characters', () => {
    const email = 'a'.repeat(200 - domain.length) + domain;
    assert.equal(errorsFor({ email }), undefined);
  });

  test('rejects an email of 201 characters', () => {
    const email = 'a'.repeat(201 - domain.length) + domain;
    assert.deepEqual(errorsFor({ email }), { email: 'Please enter a valid email address.' });
  });

  const bad = [
    ['missing', undefined],
    ['empty', ''],
    ['without @', 'ada.example.com'],
    ['without a dot in the domain', 'ada@example'],
    ['with an inner space', 'ada lovelace@example.com'],
    ['with two @', 'ada@@example.com'],
  ];
  for (const [label, email] of bad) {
    test(`rejects an email ${label}`, () => {
      assert.deepEqual(errorsFor({ email }), { email: 'Please enter a valid email address.' });
    });
  }
});

describe('validateOrder: phone', () => {
  const good = ['1234567', '1'.repeat(20), '+44 (20) 7946-0958'];
  for (const phone of good) {
    test(`accepts ${JSON.stringify(phone)}`, () => {
      assert.equal(errorsFor({ phone }), undefined);
    });
  }

  const bad = [
    ['missing', undefined],
    ['6 characters long', '123456'],
    ['21 characters long', '1'.repeat(21)],
    ['containing letters', '555-CAKE-123'],
    ['a number type', 5551234567],
  ];
  for (const [label, phone] of bad) {
    test(`rejects a phone ${label}`, () => {
      assert.deepEqual(errorsFor({ phone }), { phone: 'Please enter a valid phone number.' });
    });
  }
});

describe('validateOrder: notes', () => {
  test('accepts exactly 500 characters', () => {
    assert.equal(errorsFor({ notes: 'a'.repeat(500) }), undefined);
  });

  test('rejects 501 characters', () => {
    assert.deepEqual(errorsFor({ notes: 'a'.repeat(501) }), { notes: 'Notes can be at most 500 characters.' });
  });
});

describe('validateOrder: multiple errors', () => {
  test('reports every invalid field at once and returns no order', () => {
    const result = validateOrder(validInput({ size: 'huge', email: 'nope', phone: 'x' }), ctx);
    assert.equal(result.order, undefined);
    assert.deepEqual(Object.keys(result.errors).sort(), ['email', 'phone', 'size']);
  });
});
