import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { validateCake, CAKE_LIMITS } from '../src/cakes.js';

const MESSAGES = {
  nameRequired: 'Please enter a name.',
  nameTooLong: `Name can be at most ${CAKE_LIMITS.nameMax} characters.`,
  nameTaken: 'Another cake already has this name.',
  descriptionRequired: 'Please enter a description.',
  descriptionTooLong: `Description can be at most ${CAKE_LIMITS.descriptionMax} characters.`,
  flavourRequired: 'Please enter a flavour.',
  flavourTooLong: `Flavour can be at most ${CAKE_LIMITS.flavourMax} characters.`,
  price: 'Please enter a price between ₹1 and ₹1,00,000.',
  available: 'Please choose whether the cake is available.',
};

const validInput = (overrides = {}) => ({
  name: 'Mango Delight',
  description: 'Mango sponge with fresh mango cream.',
  flavour: 'Mango',
  basePriceCents: 87500,
  available: true,
  ...overrides,
});

/** Errors from validating a valid cake with some fields overridden (undefined if valid). */
const errorsFor = (overrides, ctx) => validateCake(validInput(overrides), ctx).errors;

describe('CAKE_LIMITS', () => {
  test('has sane positive limits with min price below max price', () => {
    assert.ok(CAKE_LIMITS.nameMax > 0);
    assert.ok(CAKE_LIMITS.descriptionMax > 0);
    assert.ok(CAKE_LIMITS.flavourMax > 0);
    assert.ok(Number.isInteger(CAKE_LIMITS.minPriceCents) && CAKE_LIMITS.minPriceCents > 0);
    assert.ok(Number.isInteger(CAKE_LIMITS.maxPriceCents));
    assert.ok(CAKE_LIMITS.minPriceCents < CAKE_LIMITS.maxPriceCents);
  });
});

describe('validateCake: valid input', () => {
  test('returns the cake with exactly the saved fields and no errors', () => {
    const result = validateCake(validInput());
    assert.deepEqual(result, {
      cake: {
        name: 'Mango Delight',
        description: 'Mango sponge with fresh mango cream.',
        flavour: 'Mango',
        recipe: '',
        basePriceCents: 87500,
        available: true,
        category: 'cake', // defaults when not sent (2026-12-09)
        vegan: false,
      },
    });
  });

  test('accepts available: false', () => {
    assert.equal(validateCake(validInput({ available: false })).cake.available, false);
  });

  test('trims name, description and flavour', () => {
    const { cake } = validateCake(
      validInput({ name: '  Mango Delight \n', description: '\tMango cream. ', flavour: ' Mango ' }),
    );
    assert.equal(cake.name, 'Mango Delight');
    assert.equal(cake.description, 'Mango cream.');
    assert.equal(cake.flavour, 'Mango');
  });

  test('drops unknown fields such as id, image_url or order_count', () => {
    const { cake } = validateCake(validInput({ id: 99, image_url: 'x.png', order_count: 5 }));
    assert.deepEqual(Object.keys(cake).sort(), ['available', 'basePriceCents', 'category', 'description', 'flavour', 'name', 'recipe', 'vegan']);
  });

  test('keeps unicode text as-is', () => {
    const { cake } = validateCake(validInput({ name: 'Crème Brûlée 🎂', flavour: 'Kesar Pista केसर' }));
    assert.equal(cake.name, 'Crème Brûlée 🎂');
    assert.equal(cake.flavour, 'Kesar Pista केसर');
  });

  test('without options, no name is treated as taken', () => {
    assert.equal(validateCake(validInput()).errors, undefined);
  });
});

describe('validateCake: name', () => {
  const cases = [
    ['missing', { name: undefined }, MESSAGES.nameRequired],
    ['empty', { name: '' }, MESSAGES.nameRequired],
    ['only whitespace', { name: '   \t ' }, MESSAGES.nameRequired],
    ['null', { name: null }, MESSAGES.nameRequired],
    ['a number', { name: 123 }, MESSAGES.nameRequired],
    ['an array', { name: ['Cake'] }, MESSAGES.nameRequired],
    ['one over the limit', { name: 'n'.repeat(CAKE_LIMITS.nameMax + 1) }, MESSAGES.nameTooLong],
  ];
  for (const [label, overrides, message] of cases) {
    test(`rejects a name that is ${label}`, () => {
      assert.deepEqual(errorsFor(overrides), { name: message });
    });
  }

  test('accepts a name of exactly the limit', () => {
    assert.equal(errorsFor({ name: 'n'.repeat(CAKE_LIMITS.nameMax) }), undefined);
  });

  test('accepts a one-character name', () => {
    assert.equal(errorsFor({ name: 'X' }), undefined);
  });

  test('measures length after trimming', () => {
    assert.equal(errorsFor({ name: `  ${'n'.repeat(CAKE_LIMITS.nameMax)}  ` }), undefined);
  });

  test('rejects the name when nameTaken returns true', () => {
    assert.deepEqual(errorsFor({}, { nameTaken: () => true }), { name: MESSAGES.nameTaken });
  });

  test('accepts the name when nameTaken returns false', () => {
    assert.equal(errorsFor({}, { nameTaken: () => false }), undefined);
  });

  test('passes the trimmed name to nameTaken', () => {
    const seen = [];
    validateCake(validInput({ name: '  Red Velvet  ' }), { nameTaken: (n) => (seen.push(n), false) });
    assert.deepEqual(seen, ['Red Velvet']);
  });

  test('reports "required" rather than "taken" for an empty name', () => {
    assert.deepEqual(errorsFor({ name: '' }, { nameTaken: () => true }), { name: MESSAGES.nameRequired });
  });
});

describe('validateCake: description', () => {
  const cases = [
    ['missing', { description: undefined }, MESSAGES.descriptionRequired],
    ['only whitespace', { description: '  ' }, MESSAGES.descriptionRequired],
    ['not a string', { description: 42 }, MESSAGES.descriptionRequired],
    ['one over the limit', { description: 'd'.repeat(CAKE_LIMITS.descriptionMax + 1) }, MESSAGES.descriptionTooLong],
  ];
  for (const [label, overrides, message] of cases) {
    test(`rejects a description that is ${label}`, () => {
      assert.deepEqual(errorsFor(overrides), { description: message });
    });
  }

  test('accepts a description of exactly the limit', () => {
    assert.equal(errorsFor({ description: 'd'.repeat(CAKE_LIMITS.descriptionMax) }), undefined);
  });
});

describe('validateCake: flavour', () => {
  const cases = [
    ['missing', { flavour: undefined }, MESSAGES.flavourRequired],
    ['only whitespace', { flavour: ' ' }, MESSAGES.flavourRequired],
    ['not a string', { flavour: true }, MESSAGES.flavourRequired],
    ['one over the limit', { flavour: 'f'.repeat(CAKE_LIMITS.flavourMax + 1) }, MESSAGES.flavourTooLong],
  ];
  for (const [label, overrides, message] of cases) {
    test(`rejects a flavour that is ${label}`, () => {
      assert.deepEqual(errorsFor(overrides), { flavour: message });
    });
  }

  test('accepts a flavour of exactly the limit', () => {
    assert.equal(errorsFor({ flavour: 'f'.repeat(CAKE_LIMITS.flavourMax) }), undefined);
  });
});

describe('validateCake: basePriceCents', () => {
  const accepted = [
    ['the minimum', CAKE_LIMITS.minPriceCents],
    ['the maximum', CAKE_LIMITS.maxPriceCents],
    ['one above the minimum', CAKE_LIMITS.minPriceCents + 1],
    ['one below the maximum', CAKE_LIMITS.maxPriceCents - 1],
  ];
  for (const [label, basePriceCents] of accepted) {
    test(`accepts ${label} (${basePriceCents})`, () => {
      assert.equal(validateCake(validInput({ basePriceCents })).cake.basePriceCents, basePriceCents);
    });
  }

  const rejected = [
    ['one below the minimum', CAKE_LIMITS.minPriceCents - 1],
    ['one above the maximum', CAKE_LIMITS.maxPriceCents + 1],
    ['zero', 0],
    ['negative', -CAKE_LIMITS.minPriceCents],
    ['a float', CAKE_LIMITS.minPriceCents + 0.5],
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['a numeric string', String(CAKE_LIMITS.minPriceCents)],
    ['an empty string', ''],
    ['null', null],
    ['missing', undefined],
    ['a boolean', true],
    ['an array', [CAKE_LIMITS.minPriceCents]],
  ];
  for (const [label, basePriceCents] of rejected) {
    test(`rejects ${label}`, () => {
      assert.deepEqual(errorsFor({ basePriceCents }), { basePriceCents: MESSAGES.price });
    });
  }
});

describe('validateCake: available', () => {
  const rejected = [
    ['missing', undefined],
    ['null', null],
    ['1', 1],
    ['0', 0],
    ['"true"', 'true'],
    ['"false"', 'false'],
    ['"on"', 'on'],
  ];
  for (const [label, available] of rejected) {
    test(`rejects ${label}`, () => {
      assert.deepEqual(errorsFor({ available }), { available: MESSAGES.available });
    });
  }
});

describe('validateCake: bad or empty input', () => {
  const allErrors = {
    name: MESSAGES.nameRequired,
    description: MESSAGES.descriptionRequired,
    flavour: MESSAGES.flavourRequired,
    basePriceCents: MESSAGES.price,
    available: MESSAGES.available,
  };
  const inputs = [
    ['an empty object', {}],
    ['undefined', undefined],
    ['null', null],
    ['a string', 'Mango'],
    ['a number', 5],
  ];
  for (const [label, input] of inputs) {
    test(`reports every field at once for ${label}`, () => {
      assert.deepEqual(validateCake(input), { errors: allErrors });
    });
  }

  test('reports several field errors together and no cake', () => {
    const result = validateCake(validInput({ flavour: '', basePriceCents: 1.5 }));
    assert.deepEqual(result, { errors: { flavour: MESSAGES.flavourRequired, basePriceCents: MESSAGES.price } });
  });
});

// ---------------------------------------------------------------- fix verification 2026-12-04: BUG-03 invisible characters
describe('Fix verification (BUG-03): invisible characters in cake text', () => {
  // Characters with no visible glyph and no use in a cake name. Regression: BUG-09
  // (only U+200B-U+200D, U+2060 and U+FEFF were removed, so these made invisible names).
  const INVISIBLE_FORMAT = {
    'U+00AD soft hyphen': '\u00AD',
    'U+034F combining grapheme joiner': '\u034F',
    'U+180E Mongolian vowel separator': '\u180E',
    'U+2061 function application': '\u2061',
    'U+2062 invisible times': '\u2062',
    'U+2063 invisible separator': '\u2063',
    'U+2064 invisible plus': '\u2064',
  };
  const ALREADY_STRIPPED = ['\u200B', '\u2060', '\uFEFF'];

  for (const [label, ch] of Object.entries(INVISIBLE_FORMAT)) {
    test(`CAK-E-10 a name, flavour and description of only ${label} count as empty`, () => {
      assert.deepEqual(errorsFor({ name: ch + ch, flavour: ` ${ch} `, description: ch }), {
        name: MESSAGES.nameRequired,
        flavour: MESSAGES.flavourRequired,
        description: MESSAGES.descriptionRequired,
      });
    });

    test(`CAK-E-11 ${label} is removed before the duplicate check and before saving`, () => {
      const seen = [];
      const result = validateCake(validInput({ name: `Red${ch} Velvet${ch}` }), {
        nameTaken: (n) => (seen.push(n), n === 'Red Velvet'),
      });
      assert.deepEqual(seen, ['Red Velvet']);
      assert.deepEqual(result.errors, { name: MESSAGES.nameTaken });
    });
  }

  test('CAK-E-11b a soft hyphen inside a word is removed from the saved name', () => {
    assert.equal(validateCake(validInput({ name: 'Choco\u00ADlate Truffle' })).cake.name, 'Chocolate Truffle');
  });

  test('CAK-E-16 invisible characters mixed with spaces at both ends are all removed', () => {
    const { cake } = validateCake(validInput({ name: '\u00A0\u200B Mango \uFEFF\u00AD\u00A0', flavour: '\u2060 Mango\u034F ' }));
    assert.equal(cake.name, 'Mango');
    assert.equal(cake.flavour, 'Mango');
  });

  const all = [...ALREADY_STRIPPED, ...Object.values(INVISIBLE_FORMAT)].join('');
  for (const [field, max, tooLong] of [
    ['name', CAKE_LIMITS.nameMax, MESSAGES.nameTooLong],
    ['flavour', CAKE_LIMITS.flavourMax, MESSAGES.flavourTooLong],
    ['description', CAKE_LIMITS.descriptionMax, MESSAGES.descriptionTooLong],
  ]) {
    test(`CAK-B-02 ${field}: ${max} visible characters plus invisible ones is accepted and saved as ${max}`, () => {
      const { cake, errors } = validateCake(validInput({ [field]: `${all}${'a'.repeat(max)}${all}` }));
      assert.equal(errors, undefined);
      assert.equal(cake[field], 'a'.repeat(max));
    });

    test(`CAK-B-02 ${field}: ${max + 1} visible characters plus invisible ones is too long`, () => {
      assert.deepEqual(errorsFor({ [field]: `${'a'.repeat(max + 1)}${all}` }), { [field]: tooLong });
    });
  }

  test('CAK-P-02 visible Unicode text is saved unchanged', () => {
    for (const name of ['Crème Brûlée', 'मावा केक', '🎂 Party Cake', 'Café au lait', 'Ras Malai – Kesar']) {
      assert.equal(validateCake(validInput({ name })).cake.name, name);
    }
  });

  // ---- BUG-10..12 (decided by the owner 2026-12-04) ----
  // Direction marks and ZWNJ/ZWJ are kept as typed (real Arabic, Hebrew and Indian-script text needs
  // them) but ignored for the empty and duplicate checks. Blank "letters" are removed.
  for (const [label, ch] of [
    ['U+200E left-to-right mark', '\u200E'],
    ['U+200F right-to-left mark', '\u200F'],
    ['U+202A left-to-right embedding', '\u202A'],
    ['U+202E right-to-left override', '\u202E'],
    ['U+2066 left-to-right isolate', '\u2066'],
    ['U+2069 pop directional isolate', '\u2069'],
  ]) {
    test(
      `CAK-E-13 a name of only ${label} counts as empty`,
      () => {
        assert.deepEqual(errorsFor({ name: ch + ch }), { name: MESSAGES.nameRequired });
      },
    );
  }

  test(
    'CAK-E-13b "Red Velvet" with a trailing left-to-right mark is a duplicate',
    () => {
      const result = validateCake(validInput({ name: 'Red Velvet\u200E' }), { nameTaken: (n) => n === 'Red Velvet' });
      assert.deepEqual(result.errors, { name: MESSAGES.nameTaken });
    },
  );

  for (const [label, ch] of [
    ['U+3164 Hangul filler', '\u3164'],
    ['U+115F Hangul choseong filler', '\u115F'],
    ['U+2800 Braille blank', '\u2800'],
  ]) {
    test(
      `CAK-E-14 a name of only ${label} counts as empty`,
      () => {
        assert.deepEqual(errorsFor({ name: ch + ch }), { name: MESSAGES.nameRequired });
      },
    );
  }

  test(
    'CAK-E-15 a zero-width joiner after a virama in a Hindi name is kept (it changes how the letters join)',
    () => {
      const name = 'क्\u200Dष केक';
      assert.equal(validateCake(validInput({ name })).cake.name, name);
    },
  );

  test('CAK-E-13c a Hebrew name with a right-to-left mark is saved unchanged', () => {
    const name = 'עוגת שוקולד\u200F';
    assert.equal(validateCake(validInput({ name })).cake.name, name);
  });

  test('CAK-E-13d the duplicate check gets the name without direction marks or joiners', () => {
    const seen = [];
    validateCake(validInput({ name: '\u2066Red\u200C Velvet\u2069' }), { nameTaken: (n) => (seen.push(n), false) });
    assert.deepEqual(seen, ['Red Velvet']);
  });

  test('CAK-E-15b a name, flavour and description of only joiners and direction marks count as empty', () => {
    const blank = '\u200C\u200D \u200E';
    assert.deepEqual(errorsFor({ name: blank, flavour: blank, description: blank }), {
      name: MESSAGES.nameRequired,
      flavour: MESSAGES.flavourRequired,
      description: MESSAGES.descriptionRequired,
    });
  });

  test('CAK-E-15c a Hindi name with a zero-width non-joiner is saved unchanged', () => {
    const name = 'क्\u200Cष केक';
    assert.equal(validateCake(validInput({ name })).cake.name, name);
  });
});
