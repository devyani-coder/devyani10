// Shop settings. Prices are in paise (₹1 = 100 paise), the smallest unit of the currency.
// Field names say "cents" because they mean "smallest currency unit".

export const CURRENCY = 'INR';
export const LOCALE = 'en-IN';

export const SIZES = {
  '6in': { label: '6" (serves 8)', extraCents: 0 },
  '8in': { label: '8" (serves 12)', extraCents: 30000 }, // +₹300
  '10in': { label: '10" (serves 20)', extraCents: 60000 }, // +₹600
};

export const DELIVERY_FEE_CENTS = 10000; // ₹100
export const MIN_LEAD_DAYS = 2; // earliest date = today + this many days
export const MAX_LEAD_DAYS = 90;
export const MAX_MESSAGE_LENGTH = 40;

export const ORDER_STATUSES = ['new', 'confirmed', 'ready', 'completed', 'cancelled'];

// Seeded into the database the first time it is created.
// imageUrl points into public/images/. recipe is a short home-style recipe shown on the menu;
// one line per part, starting with "Ingredients:".
export const STARTER_CAKES = [
  {
    name: 'Classic Chocolate', allergens: ['gluten', 'milk', 'egg'],
    description: 'Rich chocolate sponge layered with dark chocolate ganache.',
    flavour: 'Chocolate',
    basePriceCents: 85000, // ₹850
    imageUrl: '/images/classic-chocolate.jpeg',
    recipe: [
      'Ingredients: 175 g flour, 200 g sugar, 50 g cocoa, 2 eggs, 120 ml milk, 100 ml oil, 1 tsp baking soda, 120 ml hot coffee. Ganache: 150 g dark chocolate, 150 ml cream.',
      '1. Whisk the dry ingredients, then mix in the eggs, milk, oil and hot coffee.',
      '2. Bake at 175°C for 30–35 minutes and let it cool.',
      '3. Pour the hot cream over the chocolate and stir until smooth.',
      '4. Layer and cover the sponge with ganache; top with chocolate shavings.',
    ].join('\n'),
  },
  {
    name: 'Vanilla Berry', allergens: ['gluten', 'milk', 'egg'],
    description: 'Light vanilla sponge with fresh berries and whipped cream.',
    flavour: 'Vanilla',
    basePriceCents: 80000, // ₹800
    imageUrl: '/images/vanilla-berry.jpeg',
    recipe: [
      'Ingredients: 175 g butter, 175 g sugar, 3 eggs, 175 g flour, 2 tsp baking powder, 1 tsp vanilla, 300 ml whipping cream, 250 g mixed berries.',
      '1. Cream the butter and sugar, beat in the eggs and vanilla, then fold in the flour and baking powder.',
      '2. Bake at 180°C for 25 minutes and let it cool.',
      '3. Whip the cream with a spoon of sugar.',
      '4. Split the sponge, fill and top with cream and berries.',
    ].join('\n'),
  },
  {
    name: 'Red Velvet', allergens: ['gluten', 'milk', 'egg'],
    description: 'Soft red velvet layers with cream cheese frosting.',
    flavour: 'Red velvet',
    basePriceCents: 95000, // ₹950
    imageUrl: '/images/red-velvet.jpeg',
    recipe: [
      'Ingredients: 250 g flour, 200 g sugar, 2 tbsp cocoa, 2 eggs, 240 ml buttermilk, 180 ml oil, 1 tsp baking soda, 1 tsp vinegar, red food colour. Frosting: 225 g cream cheese, 100 g butter, 250 g icing sugar.',
      '1. Mix the eggs, buttermilk, oil and colour, then stir in the dry ingredients.',
      '2. Add the baking soda mixed with vinegar; bake at 175°C for 30 minutes and cool.',
      '3. Beat the cream cheese, butter and icing sugar until fluffy.',
      '4. Layer and frost the sponge; finish with red crumbs.',
    ].join('\n'),
  },
  {
    name: 'Lemon Drizzle', allergens: ['gluten', 'milk', 'egg'],
    description: 'Zesty lemon sponge soaked in lemon syrup with a sugar glaze.',
    flavour: 'Lemon',
    basePriceCents: 75000, // ₹750
    imageUrl: '/images/lemon-drizzle.jpeg',
    recipe: [
      'Ingredients: 175 g butter, 175 g sugar, 3 eggs, 175 g self-raising flour, zest of 2 lemons. Drizzle: juice of 2 lemons, 100 g sugar.',
      '1. Cream the butter and sugar, beat in the eggs and zest, then fold in the flour.',
      '2. Bake at 180°C for 40 minutes.',
      '3. Mix the lemon juice and sugar and pour it over the warm cake.',
      '4. Let it cool and finish with a thin lemon glaze.',
    ].join('\n'),
  },
  {
    name: 'Carrot & Walnut', allergens: ['gluten', 'milk', 'egg', 'nuts'],
    description: 'Spiced carrot cake with walnuts and cream cheese icing.',
    flavour: 'Carrot',
    basePriceCents: 90000, // ₹900
    imageUrl: '/images/carrot-walnut.jpeg',
    recipe: [
      'Ingredients: 200 g flour, 200 g brown sugar, 3 eggs, 200 ml oil, 250 g grated carrot, 100 g chopped walnuts, 2 tsp cinnamon, 1 tsp baking soda. Icing: cream cheese, butter, icing sugar.',
      '1. Whisk the eggs, sugar and oil, then fold in the flour, cinnamon and baking soda.',
      '2. Stir in the carrot and walnuts.',
      '3. Bake at 170°C for 40 minutes and let it cool.',
      '4. Spread the cream cheese icing and top with walnuts.',
    ].join('\n'),
  },
  {
    name: 'Salted Caramel', allergens: ['gluten', 'milk', 'egg'],
    description: 'Caramel sponge with salted caramel buttercream.',
    flavour: 'Caramel',
    basePriceCents: 99000, // ₹990
    imageUrl: '/images/salted-caramel.jpeg',
    recipe: [
      'Ingredients: 175 g butter, 175 g brown sugar, 3 eggs, 175 g flour, 2 tsp baking powder. Caramel: 200 g sugar, 100 ml cream, 60 g butter, 1 tsp sea salt.',
      '1. Cream the butter and sugar, beat in the eggs, then fold in the flour and baking powder.',
      '2. Bake at 180°C for 25–30 minutes and let it cool.',
      '3. Melt the sugar to amber, then stir in the cream, butter and salt.',
      '4. Layer with caramel buttercream and drizzle caramel on top.',
    ].join('\n'),
  },
];

// Customer accounts (login for repeat customers). Rules live in src/customers.js.
export const LOGIN_DAYS = 30; // how long a customer stays logged in
export const MAX_LOGIN_ATTEMPTS = 5; // wrong passwords in a row before a username is locked…
export const LOCKOUT_MINUTES = 15; // …for this long

// Special occasions (shown on /specials.html). Each happens every year, either on a fixed
// day ({ month, day }) or on the nth weekday of a month ({ month, weekday: 0=Sun..6=Sat, nth }).
// Their special cakes can only be ordered for the SPECIAL_WINDOW_DAYS before the occasion, up to the day itself.
export const SPECIAL_WINDOW_DAYS = 7;
export const OCCASIONS = [
  { key: 'christmas', name: 'Christmas', emoji: '🎄', month: 12, day: 25,
    blurb: 'Rich, spiced bakes for Christmas tables and family get-togethers.' },
  { key: 'new-year', name: "New Year's Eve", emoji: '🎆', month: 12, day: 31,
    blurb: 'Celebration cakes to ring in the new year.' },
  { key: 'valentines', name: "Valentine's Day", emoji: '❤️', month: 2, day: 14,
    blurb: 'Cakes made for two, with plenty of red and pink.' },
  { key: 'mothers-day', name: "Mother's Day", emoji: '💐', month: 5, weekday: 0, nth: 2,
    blurb: 'Floral, delicate cakes to say thank you, Mum.' },
  { key: 'fathers-day', name: "Father's Day", emoji: '👔', month: 6, weekday: 0, nth: 3,
    blurb: "Bold flavours for Dad's big day." },
  { key: 'thanksgiving', name: 'Thanksgiving', emoji: '🍂', month: 11, weekday: 4, nth: 4,
    blurb: 'Autumn spices, pumpkin and pecans for Thanksgiving.' },
];

// New launch cakes for the occasions above. Seeded with the starter cakes (and added once to
// databases made before occasions existed). They show on /specials.html, not on the main menu.
export const SPECIAL_CAKES = [
  { occasion: 'christmas', name: 'Christmas Plum Cake', allergens: ['gluten', 'milk', 'egg', 'nuts'], flavour: 'Fruit',
    description: 'Dark, moist fruit cake with rum-soaked raisins, dates and warm spices.', basePriceCents: 110000,
    imageUrl: '/images/christmas-plum-cake.jpeg' },
  { occasion: 'christmas', name: 'Chocolate Yule Log', allergens: ['gluten', 'milk', 'egg'], flavour: 'Chocolate',
    description: 'Chocolate sponge roll filled with cream, finished like a snowy log.', basePriceCents: 125000,
    imageUrl: '/images/chocolate-yule-log.jpeg' },
  { occasion: 'new-year', name: 'Midnight Sparkle Cake', allergens: ['gluten', 'milk', 'egg'], flavour: 'Chocolate',
    description: 'Dark chocolate cake with edible gold shimmer and a champagne-style cream.', basePriceCents: 120000,
    imageUrl: '/images/midnight-sparkle-cake.jpeg' },
  { occasion: 'valentines', name: 'Red Velvet Heart', allergens: ['gluten', 'milk', 'egg'], flavour: 'Red velvet',
    description: 'Heart-shaped red velvet with cream cheese frosting and rose petals.', basePriceCents: 115000,
    imageUrl: '/images/red-velvet-heart.jpeg' },
  { occasion: 'valentines', name: 'Strawberry Love Cake', allergens: ['gluten', 'milk', 'egg'], flavour: 'Strawberry',
    description: 'Vanilla sponge layered with fresh strawberries and pink cream.', basePriceCents: 105000,
    imageUrl: '/images/strawberry-love-cake.jpeg' },
  { occasion: 'mothers-day', name: 'Rose & Pistachio Cake', allergens: ['gluten', 'milk', 'egg', 'nuts'], flavour: 'Pistachio',
    description: 'Pistachio sponge with rose cream and crushed pistachios.', basePriceCents: 115000,
    imageUrl: '/images/rose-pistachio-cake.jpeg' },
  { occasion: 'fathers-day', name: 'Coffee Walnut Cake', allergens: ['gluten', 'milk', 'egg', 'nuts'], flavour: 'Coffee',
    description: 'Espresso sponge with walnuts and coffee buttercream.', basePriceCents: 100000,
    imageUrl: '/images/coffee-walnut-cake.jpeg' },
  { occasion: 'thanksgiving', name: 'Pumpkin Spice Cake', allergens: ['gluten', 'milk', 'egg'], flavour: 'Pumpkin',
    description: 'Pumpkin and cinnamon sponge with maple cream cheese frosting.', basePriceCents: 110000,
    imageUrl: '/images/pumpkin-spice-cake.jpeg' },
  { occasion: 'thanksgiving', name: 'Pecan Caramel Cake', allergens: ['gluten', 'milk', 'egg', 'nuts'], flavour: 'Caramel',
    description: 'Brown sugar sponge with caramel and toasted pecans.', basePriceCents: 120000,
    imageUrl: '/images/pecan-caramel-cake.jpeg' },
];

// About us and Contact us pages (/about.html, /contact.html). Edit the story and details here.
// Contact fields left empty ('') are simply not shown. Use real details only: they become
// public links (tel:, WhatsApp, Instagram, email) on the live site.
export const SHOP_INFO = {
  name: 'Cake Shop',
  tagline: 'Freshly baked to order, one cake at a time.',
  // One paragraph per line. A starting draft: please rewrite it in your own words.
  story: [
    "Cake Shop began in a small home kitchen with one oven, a handful of family recipes and a lot of flour on the floor.",
    "What started as birthday cakes for friends and neighbours soon turned into weekend orders, then weekday ones too. Every cake is still baked to order, so it reaches you fresh rather than from a display case.",
    "We use real butter, good chocolate and fresh fruit, and we keep the menu short so we can make each cake well. If you have an allergy, a theme or a message in mind, tell us when you order and we'll do our best to make it happen.",
    "Thank you for letting us be part of your celebrations.",
  ].join('\n'),
  contact: {
    phone: '', // shown as a call link, e.g. '+91 98xxx xxxxx'
    whatsapp: '', // number with country code, e.g. '+91 98xxx xxxxx'; opens a WhatsApp chat
    instagram: '', // handle without the @, e.g. 'yourcakeshop'
    email: '', // e.g. 'hello@yourcakeshop.in'
    address: '', // pickup address, one line
    hours: '', // e.g. 'Tue–Sun, 10 am – 7 pm'
  },
};

// ---- Cupcakes (menu section "Cupcakes"; ordered by the box instead of by cake size) ----
// A cupcake's price in the database is for the smallest box; bigger boxes add extraCents.
export const CUPCAKE_SIZES = {
  box6: { label: 'Box of 6', extraCents: 0 },
  box12: { label: 'Box of 12', extraCents: 40000 }, // +₹400
};
// Every size key a saved order can have, for showing labels on order pages.
export const ALL_SIZES = { ...SIZES, ...CUPCAKE_SIZES };

// Seeded with the starter cakes (and added once to databases made before cupcakes existed).
export const STARTER_CUPCAKES = [
  { name: 'Vanilla Sprinkle Cupcakes', allergens: ['gluten', 'milk', 'egg'], flavour: 'Vanilla', basePriceCents: 45000, vegan: false,
    imageUrl: '/images/vanilla-sprinkle-cupcakes.jpeg',
    description: 'Fluffy vanilla cupcakes with vanilla buttercream and rainbow sprinkles.' },
  { name: 'Chocolate Fudge Cupcakes', allergens: ['gluten', 'milk', 'egg'], flavour: 'Chocolate', basePriceCents: 50000, vegan: false,
    imageUrl: '/images/chocolate-fudge-cupcakes.jpeg',
    description: 'Rich chocolate cupcakes with a fudgy chocolate frosting.' },
  { name: 'Red Velvet Cupcakes', allergens: ['gluten', 'milk', 'egg'], flavour: 'Red velvet', basePriceCents: 55000, vegan: false,
    imageUrl: '/images/red-velvet-cupcakes.jpeg',
    description: 'Soft red velvet cupcakes topped with cream cheese frosting.' },
  { name: 'Vegan Chocolate Cupcakes', allergens: ['gluten'], flavour: 'Chocolate', basePriceCents: 55000, vegan: true,
    imageUrl: '/images/vegan-chocolate-cupcakes.jpeg',
    description: 'Plant-based chocolate cupcakes with dark chocolate and coconut-cream frosting. No eggs or dairy.' },
];

// ---- Allergens ----
// The allergens shown on every cake ("Contains: …"), in this order. Each cake stores the keys it contains
// (`allergens` above, editable on /admin/cakes); a designed cake gets them from its choices (DESIGN_OPTIONS).
// Starting values set by Claude from the recipes: the owner should check them against the real recipes.
export const ALLERGENS = [
  { key: 'gluten', label: 'Gluten (wheat)', icon: '🌾' },
  { key: 'milk', label: 'Milk', icon: '🥛' },
  { key: 'egg', label: 'Egg', icon: '🥚' },
  { key: 'nuts', label: 'Nuts', icon: '🥜' },
];
// Shown with the allergens on the menu, specials and the designer.
export const ALLERGEN_NOTE = 'Everything is baked in one kitchen that also uses wheat, milk, egg and nuts, so traces are possible. Tell us about any allergy when you order.';

// ---- Design your own cake ----
// The "Design your own cake" item on the menu (price is for a 6" cake; the usual size extras apply).
export const CUSTOM_CAKE = {
  name: 'Design your own cake',
  flavour: 'Your choice',
  basePriceCents: 70000, // ₹700
  description: 'Pick the sponge, flour, filling and topping, and choose regular, eggless or vegan.',
};

// Choices for a designed cake, in the order shown. extraCents is added to the price.
// vegan: the choice can be part of a vegan cake (all flours are plant-based; fillings and toppings
// with dairy, egg or sprinkles that may contain animal products are not).
// note: allergen or other note shown with the choice.
export const DESIGN_OPTIONS = {
  diet: {
    label: 'Recipe',
    choices: [
      { key: 'regular', label: 'Regular', extraCents: 0, vegan: false, allergens: ['milk', 'egg'] },
      { key: 'eggless', label: 'Eggless', extraCents: 5000, vegan: false, allergens: ['milk'] },
      { key: 'vegan', label: 'Vegan (no eggs or dairy)', extraCents: 15000, vegan: true, allergens: [] },
    ],
  },
  sponge: {
    label: 'Sponge',
    choices: [
      { key: 'vanilla', label: 'Vanilla', extraCents: 0, vegan: true, allergens: [] },
      { key: 'chocolate', label: 'Chocolate', extraCents: 0, vegan: true, allergens: [] },
      { key: 'red-velvet', label: 'Red velvet', extraCents: 5000, vegan: true, allergens: [] },
      { key: 'lemon', label: 'Lemon', extraCents: 0, vegan: true, allergens: [] },
      { key: 'coffee', label: 'Coffee', extraCents: 0, vegan: true, allergens: [] },
    ],
  },
  flour: {
    label: 'Flour',
    choices: [
      { key: 'regular', label: 'Regular (refined wheat)', extraCents: 0, vegan: true, allergens: ['gluten'] },
      { key: 'whole-wheat', label: 'Whole wheat', extraCents: 5000, vegan: true, allergens: ['gluten'] },
      { key: 'ragi', label: 'Ragi (finger millet)', extraCents: 10000, vegan: true, allergens: [] },
      { key: 'oat', label: 'Oat flour', extraCents: 8000, vegan: true, allergens: ['gluten'] },
      { key: 'almond', label: 'Almond flour', extraCents: 20000, vegan: true, note: 'contains nuts', allergens: ['nuts'] },
    ],
  },
  filling: {
    label: 'Filling',
    choices: [
      { key: 'vanilla-buttercream', label: 'Vanilla buttercream', extraCents: 0, vegan: false, allergens: ['milk'] },
      { key: 'chocolate-ganache', label: 'Chocolate ganache', extraCents: 5000, vegan: false, allergens: ['milk'] },
      { key: 'cream-cheese', label: 'Cream cheese', extraCents: 8000, vegan: false, allergens: ['milk'] },
      { key: 'salted-caramel', label: 'Salted caramel', extraCents: 6000, vegan: false, allergens: ['milk'] },
      { key: 'strawberry-compote', label: 'Strawberry compote', extraCents: 5000, vegan: true, allergens: [] },
      { key: 'coconut-ganache', label: 'Dark chocolate & coconut cream', extraCents: 8000, vegan: true, allergens: [] },
    ],
  },
  topping: {
    label: 'Topping',
    choices: [
      { key: 'none', label: 'No topping', extraCents: 0, vegan: true, allergens: [] },
      { key: 'fresh-fruit', label: 'Fresh fruit', extraCents: 10000, vegan: true, allergens: [] },
      { key: 'dark-chocolate', label: 'Dark chocolate shavings', extraCents: 6000, vegan: true, allergens: [] },
      { key: 'sprinkles', label: 'Rainbow sprinkles', extraCents: 3000, vegan: false, allergens: [] },
      { key: 'toasted-almonds', label: 'Toasted almonds', extraCents: 8000, vegan: true, note: 'contains nuts', allergens: ['nuts'] },
    ],
  },
};
