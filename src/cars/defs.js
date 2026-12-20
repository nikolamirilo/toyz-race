// Toyz Race — car roster. All names/designs are original.
//
// stats (1..10) are for UI bars; the physics numbers next to them are what the simulation uses and are
// kept consistent with the bars (speed <-> topSpeed, accel <-> acceleration, grip <-> gripFactor, weight <-> mass).
// paints: 4 liveries per car ({ id, name, color, accent, finish }); index 0 ('stock') is the look the car ships with.
// finish: gloss | metallic | pearl | satin | matte (see FINISHES in mesh.js).

export const CARS = [
  {
    id: 'pipsqueak', name: 'Pip Squeak', type: 'kart', class: 'Rookie',
    tagline: 'Tiny go-kart, giant grin. Turns on a coin.',
    color: '#ffd23f', accent: '#e63946',
    stats: { speed: 2, accel: 8, grip: 9, weight: 2 },
    topSpeed: 29, acceleration: 26, gripFactor: 1.15, mass: 0.7, turnRate: 3.1, radius: 0.9,
    paints: [
      { id: 'stock', name: 'Banana Split', color: '#ffd23f', accent: '#e63946', finish: 'gloss' },
      { id: 'bubblegum', name: 'Bubblegum', color: '#ff6fb5', accent: '#ffffff', finish: 'gloss' },
      { id: 'mint-chip', name: 'Mint Chip', color: '#3ddc97', accent: '#1d3557', finish: 'gloss' },
      { id: 'midnight-fizz', name: 'Midnight Fizz', color: '#2b2d42', accent: '#ffd23f', finish: 'metallic' },
    ],
  },
  {
    id: 'hopscotch', name: 'Hopscotch', type: 'buggy', class: 'Rookie',
    tagline: 'Bouncy dune buggy that shrugs off bumps.',
    color: '#ff7b1c', accent: '#1d3557',
    stats: { speed: 4, accel: 6, grip: 7, weight: 4 },
    topSpeed: 31, acceleration: 22, gripFactor: 1.0, mass: 0.9, turnRate: 2.9, radius: 1.0,
    paints: [
      { id: 'stock', name: 'Tangerine', color: '#ff7b1c', accent: '#1d3557', finish: 'gloss' },
      { id: 'lagoon', name: 'Lagoon', color: '#12b5cb', accent: '#ffe066', finish: 'pearl' },
      { id: 'cactus', name: 'Cactus', color: '#6ab04c', accent: '#f6e58d', finish: 'matte' },
      { id: 'grape-soda', name: 'Grape Soda', color: '#8e44ad', accent: '#f1c40f', finish: 'metallic' },
    ],
  },
  {
    id: 'biscuitbus', name: 'Biscuit Bus', type: 'van', class: 'Rookie',
    tagline: 'Slow to wake up, impossible to shove aside.',
    color: '#3db2a5', accent: '#fff3d6',
    stats: { speed: 3, accel: 4, grip: 6, weight: 8 },
    topSpeed: 30, acceleration: 18, gripFactor: 0.95, mass: 1.5, turnRate: 2.6, radius: 1.05,
    paints: [
      { id: 'stock', name: 'Seafoam', color: '#3db2a5', accent: '#fff3d6', finish: 'gloss' },
      { id: 'custard', name: 'Custard', color: '#f7d774', accent: '#8d5524', finish: 'gloss' },
      { id: 'strawberry-jam', name: 'Strawberry Jam', color: '#d7385e', accent: '#fff3d6', finish: 'metallic' },
      { id: 'blueberry', name: 'Blueberry', color: '#4a69bd', accent: '#f8f1e5', finish: 'pearl' },
    ],
  },
  {
    id: 'mudmuffin', name: 'Mud Muffin', type: 'rally', class: 'Amateur',
    tagline: 'Rally hatch that sticks like jam to toast.',
    color: '#2f6fed', accent: '#ffffff',
    stats: { speed: 6, accel: 6, grip: 8, weight: 5 },
    topSpeed: 34, acceleration: 23, gripFactor: 1.1, mass: 1.0, turnRate: 2.9, radius: 1.0,
    paints: [
      { id: 'stock', name: 'Rally Blue', color: '#2f6fed', accent: '#ffffff', finish: 'metallic' },
      { id: 'hot-sauce', name: 'Hot Sauce', color: '#e84118', accent: '#fbc531', finish: 'gloss' },
      { id: 'forest-stage', name: 'Forest Stage', color: '#218c5a', accent: '#f5f6fa', finish: 'metallic' },
      { id: 'gravel-grey', name: 'Gravel Grey', color: '#57606f', accent: '#ff9f1a', finish: 'matte' },
    ],
  },
  {
    id: 'gruffstomper', name: 'Gruff Stomper', type: 'monster', class: 'Amateur',
    tagline: 'Big wheels, bigger attitude. Bullies the pack.',
    color: '#7a3ff2', accent: '#b6ff3b',
    stats: { speed: 5, accel: 5, grip: 5, weight: 10 },
    topSpeed: 33, acceleration: 20, gripFactor: 0.9, mass: 1.8, turnRate: 2.5, radius: 1.15,
    paints: [
      { id: 'stock', name: 'Toxic Plum', color: '#7a3ff2', accent: '#b6ff3b', finish: 'metallic' },
      { id: 'lava-rock', name: 'Lava Rock', color: '#2d3436', accent: '#ff5e3a', finish: 'matte' },
      { id: 'swamp-stomp', name: 'Swamp Stomp', color: '#4b7b2c', accent: '#ffd32a', finish: 'matte' },
      { id: 'ice-breaker', name: 'Ice Breaker', color: '#dfe6e9', accent: '#0984e3', finish: 'pearl' },
    ],
  },
  {
    id: 'brassknuckle', name: 'Brass Knuckle', type: 'muscle', class: 'Amateur',
    tagline: 'All motor, no manners. Loves going sideways.',
    color: '#c1121f', accent: '#f4c95d',
    stats: { speed: 8, accel: 6, grip: 4, weight: 7 },
    topSpeed: 37, acceleration: 21, gripFactor: 0.82, mass: 1.3, turnRate: 2.6, radius: 1.05,
    paints: [
      { id: 'stock', name: 'Cherry Bomb', color: '#c1121f', accent: '#f4c95d', finish: 'metallic' },
      { id: 'blackjack', name: 'Blackjack', color: '#1e1e24', accent: '#e63946', finish: 'gloss' },
      { id: 'electric-lime', name: 'Electric Lime', color: '#a3de1a', accent: '#1e1e24', finish: 'gloss' },
      { id: 'royal-bruiser', name: 'Royal Bruiser', color: '#3c40c6', accent: '#ffffff', finish: 'metallic' },
    ],
  },
  {
    id: 'needlenine', name: 'Needle Nine', type: 'formula', class: 'Pro',
    tagline: 'Open-wheel missile. Fastest thing on the carpet.',
    color: '#f5f5f0', accent: '#ff3d7f',
    stats: { speed: 10, accel: 7, grip: 9, weight: 3 },
    topSpeed: 41, acceleration: 24, gripFactor: 1.2, mass: 0.8, turnRate: 2.8, radius: 1.0,
    paints: [
      { id: 'stock', name: 'Pearl Dart', color: '#f5f5f0', accent: '#ff3d7f', finish: 'pearl' },
      { id: 'papaya-punch', name: 'Papaya Punch', color: '#ff8c1a', accent: '#1b98e0', finish: 'gloss' },
      { id: 'garden-green', name: 'Garden Green', color: '#0b6e4f', accent: '#f7d002', finish: 'metallic' },
      { id: 'ultraviolet', name: 'Ultraviolet', color: '#5f27cd', accent: '#00d2d3', finish: 'metallic' },
    ],
  },
  {
    id: 'ionwisp', name: 'Ion Wisp', type: 'future', class: 'Pro',
    tagline: 'Prototype from next Tuesday. Launches like a spark.',
    color: '#1b1f3b', accent: '#22e6ff',
    stats: { speed: 9, accel: 10, grip: 7, weight: 3 },
    topSpeed: 39, acceleration: 28, gripFactor: 1.0, mass: 0.85, turnRate: 3.0, radius: 1.0,
    paints: [
      { id: 'stock', name: 'Deep Space', color: '#1b1f3b', accent: '#22e6ff', finish: 'metallic' },
      { id: 'solar-flare', name: 'Solar Flare', color: '#f39c12', accent: '#fff200', finish: 'pearl' },
      { id: 'plasma-pink', name: 'Plasma Pink', color: '#2d132c', accent: '#ff2e93', finish: 'metallic' },
      { id: 'ghost-signal', name: 'Ghost Signal', color: '#e8f1f2', accent: '#7cffcb', finish: 'pearl' },
    ],
  },
  // ---- the supercar wing of the garage (original designs, no real makes)
  {
    id: 'picnicrocket', name: 'Picnic Rocket', type: 'roadster', class: 'Rookie',
    tagline: 'Open-top weekend roadster. Wind in the hair, crumbs on the seat.',
    color: '#4fb6e8', accent: '#fff3d6',
    stats: { speed: 5, accel: 7, grip: 8, weight: 3 },
    topSpeed: 33, acceleration: 24, gripFactor: 1.1, mass: 0.8, turnRate: 3.0, radius: 0.95,
    paints: [
      { id: 'stock', name: 'Sunday Sky', color: '#4fb6e8', accent: '#fff3d6', finish: 'gloss' },
      { id: 'cherry-blossom', name: 'Cherry Blossom', color: '#ff9eb5', accent: '#fff3d6', finish: 'pearl' },
      { id: 'mint-julep', name: 'Mint Julep', color: '#8fe3c5', accent: '#3d2b1f', finish: 'gloss' },
      { id: 'butter-toast', name: 'Butter Toast', color: '#f2c14e', accent: '#7b3f00', finish: 'gloss' },
    ],
  },
  {
    id: 'neonnoodle', name: 'Neon Noodle', type: 'drift', class: 'Amateur',
    tagline: 'Widebody drift coupe. Never goes round a corner straight.',
    color: '#ff2e93', accent: '#22e6ff',
    stats: { speed: 7, accel: 7, grip: 4, weight: 4 },
    topSpeed: 35, acceleration: 24, gripFactor: 0.84, mass: 0.9, turnRate: 3.0, radius: 1.0,
    paints: [
      { id: 'stock', name: 'Night Market', color: '#ff2e93', accent: '#22e6ff', finish: 'pearl' },
      { id: 'wasabi', name: 'Wasabi', color: '#8bd450', accent: '#1b1b1b', finish: 'matte' },
      { id: 'ramen-broth', name: 'Ramen Broth', color: '#f5b041', accent: '#c0392b', finish: 'metallic' },
      { id: 'midnight-run', name: 'Midnight Run', color: '#101820', accent: '#ff2e93', finish: 'gloss' },
    ],
  },
  {
    id: 'silversonnet', name: 'Silver Sonnet', type: 'gt', class: 'Amateur',
    tagline: 'Long-bonnet grand tourer. Arrives fast and looks good doing it.',
    color: '#b9c3cc', accent: '#0f5132',
    stats: { speed: 8, accel: 6, grip: 7, weight: 6 },
    topSpeed: 37, acceleration: 22, gripFactor: 1.0, mass: 1.15, turnRate: 2.7, radius: 1.05,
    paints: [
      { id: 'stock', name: 'Quicksilver', color: '#b9c3cc', accent: '#0f5132', finish: 'metallic' },
      { id: 'moss-velvet', name: 'Moss Velvet', color: '#1f5a3a', accent: '#e8d9b0', finish: 'metallic' },
      { id: 'cognac', name: 'Cognac', color: '#7a3b16', accent: '#f1e3c6', finish: 'metallic' },
      { id: 'night-opera', name: 'Night Opera', color: '#1b1d2a', accent: '#c9a96e', finish: 'pearl' },
    ],
  },
  {
    id: 'ironlunchbox', name: 'Iron Lunchbox', type: 'armor', class: 'Amateur',
    tagline: 'Folded-steel wedge truck. Dents other cars, never itself.',
    color: '#8d99a6', accent: '#ffb400',
    stats: { speed: 6, accel: 5, grip: 6, weight: 9 },
    topSpeed: 34, acceleration: 20, gripFactor: 0.95, mass: 1.65, turnRate: 2.5, radius: 1.1,
    paints: [
      { id: 'stock', name: 'Brushed Steel', color: '#8d99a6', accent: '#ffb400', finish: 'satin' },
      { id: 'hazard', name: 'Hazard', color: '#ffb400', accent: '#1b1b1b', finish: 'gloss' },
      { id: 'army-surplus', name: 'Army Surplus', color: '#4b5320', accent: '#d2b48c', finish: 'matte' },
      { id: 'arctic-shell', name: 'Arctic Shell', color: '#eef2f5', accent: '#0984e3', finish: 'matte' },
    ],
  },
  {
    id: 'duskrunner', name: 'Dusk Runner', type: 'proto', class: 'Pro',
    tagline: 'Twenty-four-hour prototype with a shark fin and no off switch.',
    color: '#1b1d26', accent: '#ff6a00',
    stats: { speed: 9, accel: 7, grip: 9, weight: 3 },
    topSpeed: 39, acceleration: 24, gripFactor: 1.18, mass: 0.85, turnRate: 2.8, radius: 1.05,
    paints: [
      { id: 'stock', name: 'Nightfall', color: '#1b1d26', accent: '#ff6a00', finish: 'metallic' },
      { id: 'endurance-white', name: 'Endurance White', color: '#f2f2f2', accent: '#ff6a00', finish: 'gloss' },
      { id: 'sunset-stripe', name: 'Sunset Stripe', color: '#ff6a00', accent: '#14213d', finish: 'gloss' },
      { id: 'teal-dusk', name: 'Teal Dusk', color: '#127c7c', accent: '#ffd23f', finish: 'metallic' },
      { id: 'black-box', name: 'Black Box', color: '#161616', accent: '#e63946', finish: 'matte' },
    ],
  },
  {
    id: 'scarletfang', name: 'Scarlet Fang', type: 'wedge', class: 'Pro',
    tagline: 'Mid-engine supercar with gills and a temper. Corners like it bites.',
    color: '#d0101a', accent: '#1a1a1a',
    stats: { speed: 9, accel: 8, grip: 8, weight: 4 },
    topSpeed: 39, acceleration: 25, gripFactor: 1.1, mass: 0.95, turnRate: 2.8, radius: 1.05,
    paints: [
      { id: 'stock', name: 'Fang Red', color: '#d0101a', accent: '#1a1a1a', finish: 'metallic' },
      { id: 'lemon-zest', name: 'Lemon Zest', color: '#ffcf1a', accent: '#1a1a1a', finish: 'gloss' },
      { id: 'pearl-tooth', name: 'Pearl Tooth', color: '#f4f1ea', accent: '#d0101a', finish: 'pearl' },
      { id: 'bluefin', name: 'Bluefin', color: '#1565c0', accent: '#f4f1ea', finish: 'metallic' },
    ],
  },
  {
    id: 'hornetedge', name: 'Hornet Edge', type: 'blade', class: 'Pro',
    tagline: 'All angles and scissor doors. Looks fast parked, is faster moving.',
    color: '#a6e22e', accent: '#151515',
    stats: { speed: 9, accel: 9, grip: 7, weight: 4 },
    topSpeed: 39, acceleration: 26, gripFactor: 1.0, mass: 0.95, turnRate: 2.8, radius: 1.05,
    paints: [
      { id: 'stock', name: 'Lime Sting', color: '#a6e22e', accent: '#151515', finish: 'pearl' },
      { id: 'hornet-orange', name: 'Hornet Orange', color: '#ff7a00', accent: '#151515', finish: 'metallic' },
      { id: 'stealth-matte', name: 'Stealth Matte', color: '#3a3d42', accent: '#ffd400', finish: 'matte' },
      { id: 'violet-venom', name: 'Violet Venom', color: '#7d3cff', accent: '#151515', finish: 'metallic' },
    ],
  },
  {
    id: 'velvetvortex', name: 'Velvet Vortex', type: 'hyper', class: 'Pro',
    tagline: 'Sixteen-cylinder toy hypercar. The top speed is a rumour.',
    color: '#1d2a5c', accent: '#c8d0dc',
    stats: { speed: 10, accel: 6, grip: 7, weight: 7 },
    topSpeed: 41, acceleration: 21, gripFactor: 1.0, mass: 1.3, turnRate: 2.5, radius: 1.05,
    paints: [
      { id: 'stock', name: 'Midnight Velvet', color: '#1d2a5c', accent: '#c8d0dc', finish: 'metallic' },
      { id: 'champagne', name: 'Champagne', color: '#e8d3a8', accent: '#3b2a1e', finish: 'metallic' },
      { id: 'racing-plum', name: 'Racing Plum', color: '#5b1f4a', accent: '#f2f2f2', finish: 'pearl' },
      { id: 'carbon-sky', name: 'Carbon Sky', color: '#262a30', accent: '#3fa9f5', finish: 'satin' },
    ],
  },
];

export const CAR_BY_ID = Object.fromEntries(CARS.map((c) => [c.id, c]));

export function getCarDef(id) {
  return CAR_BY_ID[id] || CARS[0];
}
