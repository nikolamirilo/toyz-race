// The main-menu tile pictures: one staged "photo" per mode, each on a different track. Positions are in the track's
// frame at `t`: side (right of the road, metres), ahead (along the road, metres). Camera `cam` / `look` are
// [side, up, ahead] in the same frame. See shot.js for every option.
export const SCENES = {
  // Single Race: the leader drifting out of a corner, the pack right behind
  race: {
    track: 'kitchen', t: 0.2, w: 1200, h: 900, fov: 34, cam: [2.4, 1.9, 6.4], look: [-0.4, -0.6, -2.0], dutch: -0.05, focus: 6.4, blur: 0.5, bloom: 0.12,
    cars: [
      { car: 'scarletfang', side: -0.2, ahead: 0.4, slide: -0.4, steer: 0.55, roll: -0.08, smoke: 0.45 },
      { car: 'needlenine', side: 1.7, ahead: -3.2, slide: -0.15, steer: 0.3 },
      { car: 'pipsqueak', side: -1.9, ahead: -5.2, slide: -0.12, steer: 0.25 },
      { car: 'hornetedge', side: 0.4, ahead: -7.6, slide: -0.08 },
    ],
  },
  // three cars on a 1-2-3 podium, confetti in the air
  champ: {
    track: 'galaxy', t: 0.02, fov: 30, cam: [0, 2.4, 8.4], look: [0, 1.05, 0], dutch: 0, focus: 8.4, blur: 0.5,
    podium: true, confetti: 160,
    cars: [
      { car: 'needlenine', side: 0, ahead: 0, y: 1.1, yaw: -0.35 },
      { car: 'neonnoodle', side: -2.3, ahead: 0, y: 0.75, yaw: 0.35 },
      { car: 'mudmuffin', side: 2.3, ahead: 0, y: 0.45, yaw: -0.45 },
    ],
  },
  // a pack racing; the last car spun out in smoke under a red glow
  elim: {
    track: 'desert', t: 0.12, fov: 32, cam: [-2.4, 1.5, -6.2], look: [0.6, 0.5, 2.2], dutch: 0.04, focus: 5.8, blur: 0.5, exp: 0.85, bloom: 0.1,
    cars: [
      { car: 'scarletfang', side: -1.2, ahead: 7.5, slide: 0.05, steer: 0.2 },
      { car: 'hornetedge', side: 1.4, ahead: 5.2, slide: -0.05, steer: -0.2 },
      { car: 'picnicrocket', side: -0.6, ahead: 3.0, slide: 0.08 },
      { car: 'gruffstomper', side: 1.0, ahead: -0.4, yaw: 2.0, flip: 1.25, knocked: true },
    ],
  },
  // Battery battle: cars squaring up on the table top, their batteries over them, one knocked loose
  battle: {
    track: 'arena-table', t: 0.3, fov: 32, cam: [2.9, 1.25, 6.6], look: [-0.2, 0.95, 0], dutch: -0.04, focus: 6.8, blur: 0.4, bloom: 0.05, exp: 0.62, env: 0.3,
    loose: [[0.35, 1.75, 0.9]],
    cars: [
      { car: 'brassknuckle', side: -1.7, ahead: 0.6, yaw: 0.7, steer: -0.3, cells: 3, smoke: 0.2 },
      { car: 'neonnoodle', side: 1.5, ahead: 0.5, yaw: -1.15, roll: 0.16, steer: 0.4, cells: 1 },
      { car: 'hopscotch', side: -4.6, ahead: -5.2, yaw: 0.3, cells: 2 },
      { car: 'ionwisp', side: 3.2, ahead: -7.4, yaw: -0.4, cells: 3 },
    ],
  },
  // one car chasing its own translucent ghost
  tt: {
    track: 'forest', t: 0.45, fov: 30, cam: [-2.6, 1.2, -4.9], look: [0.4, 0.45, 1.6], dutch: 0.05, focus: 5.4, blur: 0.3,
    cars: [
      { car: 'velvetvortex', side: 1.8, ahead: 2.4, ghost: true, slide: -0.04 },
      { car: 'velvetvortex', side: -1.1, ahead: 0, slide: -0.06, steer: 0.2, smoke: 0.15 },
    ],
  },
  // four cars side by side, wheel to wheel
  mp: {
    track: 'blocky', t: 0.06, fov: 34, cam: [0.3, 1.35, 7.0], look: [0, 0.4, 0], dutch: 0, focus: 7.2, blur: 0.5,
    cars: [
      { car: 'hopscotch', side: -3.4, ahead: 0.4, yaw: 0.06, steer: 0.1 },
      { car: 'biscuitbus', side: -1.15, ahead: -0.2, yaw: -0.03 },
      { car: 'ionwisp', side: 1.15, ahead: 0.3, yaw: 0.02 },
      { car: 'brassknuckle', side: 3.4, ahead: -0.1, yaw: -0.07, steer: -0.1 },
    ],
  },
  // a car under a spotlight with spare wheels and paint tins
  garage: {
    track: 'toyshop', t: 0.04, fov: 30, cam: [2.6, 1.4, 4.4], look: [-0.2, 0.35, 0], dutch: -0.03, focus: 5.2, blur: 0.7, bloom: 0.15,
    spotlight: true, garageProps: true,
    cars: [{ car: 'silversonnet', side: 0, ahead: 0, yaw: 0.9, steer: 0.5, color: '#ff6b1a', accent: '#1a1d2b' }],
  },
  // a photo finish: three cars crossing the line together
  boards: {
    track: 'garden', t: 0.0, fov: 30, cam: [3.6, 0.75, 5.2], look: [0, 0.35, 1.0], dutch: -0.04, focus: 6.0, blur: 0.5, bloom: 0.1, exp: 0.9,
    finishLine: true,
    cars: [
      { car: 'pipsqueak', side: -2.4, ahead: 0.55 },
      { car: 'duskrunner', side: 0, ahead: 0.25 },
      { car: 'ironlunchbox', side: 2.4, ahead: -0.1 },
    ],
  },
  // Split screen: four chase views, one per player, framed in the seat colours
  couch: {
    track: 'garden', t: 0.985, fov: 50, bloom: 0.15,
    seats: ['#ff4d6d', '#3c8dff', '#ffd23f', '#41d67a'],
    cars: [
      { car: 'pipsqueak', side: -1.3, ahead: 6.5, steer: 0.1 },
      { car: 'gruffstomper', side: 1.4, ahead: 3.2, steer: -0.1 },
      { car: 'picnicrocket', side: -1.2, ahead: -0.2, steer: 0.05 },
      { car: 'mudmuffin', side: 1.3, ahead: -3.6 },
    ],
    views: [{ car: 0, lx: 0.3 }, { car: 1, lx: -0.6 }, { car: 2, lx: 0.6 }, { car: 3, lx: -0.8 }],
  },
};
