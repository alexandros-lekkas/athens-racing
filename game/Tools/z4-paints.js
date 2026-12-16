// Real BMW Z4 (G29) factory paints, shared by every car in the game (owner,
// 16 December: "these need to be realistic Z4 colors"). One list for the
// rivals lane (AI grid), the garage lane (the player's paint) and the
// multiplayer lane (room paints), to be reconciled at merge.
//
// Names: BMW Group press releases (Z4 model year 2023: Thundernight,
// Portimao Blue and Skyscraper Grey metallic added; Frozen Grey metallic as a
// BMW Individual matt finish), BMW Ireland's Z4 brochure (Alpine White
// non-metallic, San Francisco Red metallic) and the 2018 launch range (Mineral
// White, Glacier Silver, Mediterranean Blue metallic). BMW publishes no RGB
// values: `hex` is a close sRGB approximation of each paint's mid-tone as it
// appears in BMW's own press photos, not a measured value. See LICENSING.md.
//
// finish: 'metallic' (flake under clearcoat), 'solid' (non-metallic under
// clearcoat) or 'matt' (BMW Individual Frozen, no clearcoat gloss).
export const Z4_PAINTS = Object.freeze([
  {id: 'san-francisco-red', name: 'San Francisco Red', short: 'Red', hex: '#9b1b1e', finish: 'metallic'},
  {id: 'portimao-blue', name: 'Portimao Blue', short: 'Portimao', hex: '#1d5ba8', finish: 'metallic'},
  {id: 'thundernight', name: 'Thundernight', short: 'Thundernight', hex: '#3b2645', finish: 'metallic'},
  {id: 'skyscraper-grey', name: 'Skyscraper Grey', short: 'Skyscraper', hex: '#6f757e', finish: 'metallic'},
  {id: 'glacier-silver', name: 'Glacier Silver', short: 'Silver', hex: '#b8bcc0', finish: 'metallic'},
  {id: 'mineral-white', name: 'Mineral White', short: 'White', hex: '#e4e2dc', finish: 'metallic'},
  {id: 'mediterranean-blue', name: 'Mediterranean Blue', short: 'Mediterranean', hex: '#22354f', finish: 'metallic'},
  {id: 'misano-blue', name: 'Misano Blue', short: 'Misano', hex: '#255c9e', finish: 'metallic'},
  {id: 'black-sapphire', name: 'Black Sapphire', short: 'Black', hex: '#0e0f12', finish: 'metallic'},
  {id: 'alpine-white', name: 'Alpine White', short: 'Alpine', hex: '#f1f1ee', finish: 'solid'},
  {id: 'frozen-grey', name: 'Frozen Grey', short: 'Frozen Grey', hex: '#5e6266', finish: 'matt'},
  {id: 'frozen-deep-green', name: 'Frozen Deep Green', short: 'Frozen Green', hex: '#2f3e35', finish: 'matt'},
].map(Object.freeze));

// The race grid: seven metallics that stay distinguishable side by side and
// at a distance (red, bright blue, purple, mid grey, silver, white, navy).
// The player keeps their own paint.
export const GRID = Object.freeze(['san-francisco-red', 'portimao-blue', 'thundernight', 'skyscraper-grey', 'glacier-silver', 'mineral-white', 'mediterranean-blue']
  .map(id => Z4_PAINTS.find(p => p.id === id)));
export const paintHex = paint => parseInt(paint.hex.slice(1), 16);
