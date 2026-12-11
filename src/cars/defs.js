// Toyz Race — car roster. All names/designs are original.
//
// stats (1..10) are for UI bars; the physics numbers next to them are what the simulation uses and are
// kept consistent with the bars (speed <-> topSpeed, accel <-> acceleration, grip <-> gripFactor, weight <-> mass).
// paints: 4 liveries per car ({ id, name, color, accent }); index 0 ('stock') is the look the car ships with.

export const CARS = [
  {
    id: 'pipsqueak', name: 'Pip Squeak', type: 'kart', class: 'Rookie',
    tagline: 'Tiny go-kart, giant grin. Turns on a coin.',
    color: '#ffd23f', accent: '#e63946',
    stats: { speed: 2, accel: 8, grip: 9, weight: 2 },
    topSpeed: 29, acceleration: 26, gripFactor: 1.15, mass: 0.7, turnRate: 3.1, radius: 0.9,
    paints: [
      { id: 'stock', name: 'Banana Split', color: '#ffd23f', accent: '#e63946' },
      { id: 'bubblegum', name: 'Bubblegum', color: '#ff6fb5', accent: '#ffffff' },
      { id: 'mint-chip', name: 'Mint Chip', color: '#3ddc97', accent: '#1d3557' },
      { id: 'midnight-fizz', name: 'Midnight Fizz', color: '#2b2d42', accent: '#ffd23f' },
    ],
  },
  {
    id: 'hopscotch', name: 'Hopscotch', type: 'buggy', class: 'Rookie',
    tagline: 'Bouncy dune buggy that shrugs off bumps.',
    color: '#ff7b1c', accent: '#1d3557',
    stats: { speed: 4, accel: 6, grip: 7, weight: 4 },
    topSpeed: 31, acceleration: 22, gripFactor: 1.0, mass: 0.9, turnRate: 2.9, radius: 1.0,
    paints: [
      { id: 'stock', name: 'Tangerine', color: '#ff7b1c', accent: '#1d3557' },
      { id: 'lagoon', name: 'Lagoon', color: '#12b5cb', accent: '#ffe066' },
      { id: 'cactus', name: 'Cactus', color: '#6ab04c', accent: '#f6e58d' },
      { id: 'grape-soda', name: 'Grape Soda', color: '#8e44ad', accent: '#f1c40f' },
    ],
  },
  {
    id: 'biscuitbus', name: 'Biscuit Bus', type: 'van', class: 'Rookie',
    tagline: 'Slow to wake up, impossible to shove aside.',
    color: '#3db2a5', accent: '#fff3d6',
    stats: { speed: 3, accel: 4, grip: 6, weight: 8 },
    topSpeed: 30, acceleration: 18, gripFactor: 0.95, mass: 1.5, turnRate: 2.6, radius: 1.05,
    paints: [
      { id: 'stock', name: 'Seafoam', color: '#3db2a5', accent: '#fff3d6' },
      { id: 'custard', name: 'Custard', color: '#f7d774', accent: '#8d5524' },
      { id: 'strawberry-jam', name: 'Strawberry Jam', color: '#d7385e', accent: '#fff3d6' },
      { id: 'blueberry', name: 'Blueberry', color: '#4a69bd', accent: '#f8f1e5' },
    ],
  },
  {
    id: 'mudmuffin', name: 'Mud Muffin', type: 'rally', class: 'Amateur',
    tagline: 'Rally hatch that sticks like jam to toast.',
    color: '#2f6fed', accent: '#ffffff',
    stats: { speed: 6, accel: 6, grip: 8, weight: 5 },
    topSpeed: 34, acceleration: 23, gripFactor: 1.1, mass: 1.0, turnRate: 2.9, radius: 1.0,
    paints: [
      { id: 'stock', name: 'Rally Blue', color: '#2f6fed', accent: '#ffffff' },
      { id: 'hot-sauce', name: 'Hot Sauce', color: '#e84118', accent: '#fbc531' },
      { id: 'forest-stage', name: 'Forest Stage', color: '#218c5a', accent: '#f5f6fa' },
      { id: 'gravel-grey', name: 'Gravel Grey', color: '#57606f', accent: '#ff9f1a' },
    ],
  },
  {
    id: 'gruffstomper', name: 'Gruff Stomper', type: 'monster', class: 'Amateur',
    tagline: 'Big wheels, bigger attitude. Bullies the pack.',
    color: '#7a3ff2', accent: '#b6ff3b',
    stats: { speed: 5, accel: 5, grip: 5, weight: 10 },
    topSpeed: 33, acceleration: 20, gripFactor: 0.9, mass: 1.8, turnRate: 2.5, radius: 1.15,
    paints: [
      { id: 'stock', name: 'Toxic Plum', color: '#7a3ff2', accent: '#b6ff3b' },
      { id: 'lava-rock', name: 'Lava Rock', color: '#2d3436', accent: '#ff5e3a' },
      { id: 'swamp-stomp', name: 'Swamp Stomp', color: '#4b7b2c', accent: '#ffd32a' },
      { id: 'ice-breaker', name: 'Ice Breaker', color: '#dfe6e9', accent: '#0984e3' },
    ],
  },
  {
    id: 'brassknuckle', name: 'Brass Knuckle', type: 'muscle', class: 'Amateur',
    tagline: 'All motor, no manners. Loves going sideways.',
    color: '#c1121f', accent: '#f4c95d',
    stats: { speed: 8, accel: 6, grip: 4, weight: 7 },
    topSpeed: 37, acceleration: 21, gripFactor: 0.82, mass: 1.3, turnRate: 2.6, radius: 1.05,
    paints: [
      { id: 'stock', name: 'Cherry Bomb', color: '#c1121f', accent: '#f4c95d' },
      { id: 'blackjack', name: 'Blackjack', color: '#1e1e24', accent: '#e63946' },
      { id: 'electric-lime', name: 'Electric Lime', color: '#a3de1a', accent: '#1e1e24' },
      { id: 'royal-bruiser', name: 'Royal Bruiser', color: '#3c40c6', accent: '#ffffff' },
    ],
  },
  {
    id: 'needlenine', name: 'Needle Nine', type: 'formula', class: 'Pro',
    tagline: 'Open-wheel missile. Fastest thing on the carpet.',
    color: '#f5f5f0', accent: '#ff3d7f',
    stats: { speed: 10, accel: 7, grip: 9, weight: 3 },
    topSpeed: 41, acceleration: 24, gripFactor: 1.2, mass: 0.8, turnRate: 2.8, radius: 1.0,
    paints: [
      { id: 'stock', name: 'Pearl Dart', color: '#f5f5f0', accent: '#ff3d7f' },
      { id: 'papaya-punch', name: 'Papaya Punch', color: '#ff8c1a', accent: '#1b98e0' },
      { id: 'garden-green', name: 'Garden Green', color: '#0b6e4f', accent: '#f7d002' },
      { id: 'ultraviolet', name: 'Ultraviolet', color: '#5f27cd', accent: '#00d2d3' },
    ],
  },
  {
    id: 'ionwisp', name: 'Ion Wisp', type: 'future', class: 'Pro',
    tagline: 'Prototype from next Tuesday. Launches like a spark.',
    color: '#1b1f3b', accent: '#22e6ff',
    stats: { speed: 9, accel: 10, grip: 7, weight: 3 },
    topSpeed: 39, acceleration: 28, gripFactor: 1.0, mass: 0.85, turnRate: 3.0, radius: 1.0,
    paints: [
      { id: 'stock', name: 'Deep Space', color: '#1b1f3b', accent: '#22e6ff' },
      { id: 'solar-flare', name: 'Solar Flare', color: '#f39c12', accent: '#fff200' },
      { id: 'plasma-pink', name: 'Plasma Pink', color: '#2d132c', accent: '#ff2e93' },
      { id: 'ghost-signal', name: 'Ghost Signal', color: '#e8f1f2', accent: '#7cffcb' },
    ],
  },
];

export const CAR_BY_ID = Object.fromEntries(CARS.map((c) => [c.id, c]));

export function getCarDef(id) {
  return CAR_BY_ID[id] || CARS[0];
}
