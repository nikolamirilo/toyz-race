import * as THREE from 'three';
import { flipTexX } from '../tracks/util.js';

// Floating name labels above the other cars. Human players get a highlighted tag.
function makeTexture(name, human, frame = null) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = '900 44px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.font = font;
  const text = String(name || '').slice(0, 16);
  const w = Math.ceil(ctx.measureText(text).width) + 44;
  canvas.width = Math.max(96, w);
  canvas.height = 72;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const r = 22;
  ctx.beginPath();
  ctx.roundRect(3, 3, canvas.width - 6, canvas.height - 6, r);
  ctx.fillStyle = human ? 'rgba(20, 24, 52, 0.88)' : 'rgba(20, 24, 52, 0.55)';
  ctx.fill();
  ctx.lineWidth = frame != null ? 7 : 5;
  ctx.strokeStyle = frame != null ? '#' + (frame >>> 0).toString(16).padStart(6, '0') : human ? '#e8b730' : 'rgba(255,255,255,0.35)';
  ctx.stroke();
  ctx.fillStyle = human ? '#f2c94c' : '#d8d8d8';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  flipTexX(tex); // mirror mode: the 3D view is flipped on screen
  return { tex, aspect: canvas.width / canvas.height };
}

/** a speech bubble with a tail, for a reaction */
function bubbleTexture(text, color) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = 'italic 900 52px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.font = font;
  const t = String(text || '').slice(0, 14);
  const w = Math.ceil(ctx.measureText(t).width) + 60;
  canvas.width = Math.max(120, w);
  canvas.height = 104;
  ctx.font = font;
  const H = 78;
  ctx.beginPath();
  ctx.roundRect(4, 4, canvas.width - 8, H - 8, 30);
  ctx.moveTo(canvas.width / 2 - 14, H - 6);
  ctx.lineTo(canvas.width / 2, canvas.height - 6);
  ctx.lineTo(canvas.width / 2 + 14, H - 6);
  ctx.closePath();
  ctx.fillStyle = 'rgba(14, 16, 34, 0.92)';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = color || '#ffd24a';
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color || '#ffd24a';
  ctx.fillText(t, canvas.width / 2, H / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  flipTexX(tex); // mirror mode: the 3D view is flipped on screen
  return { tex, aspect: canvas.width / canvas.height };
}

const BUBBLE_LIFE = 2.6;

export function createNameTags(scene) {
  let tags = [];
  /** @type {{ sprite: THREE.Sprite, car: any, aspect: number, born: number }[]} */
  let bubbles = [];
  const group = new THREE.Group();
  group.name = 'name-tags';
  scene.add(group);

  function dropBubble(b) {
    group.remove(b.sprite);
    b.sprite.material.map.dispose();
    b.sprite.material.dispose();
  }

  function clear() {
    for (const t of tags) {
      group.remove(t.sprite);
      t.sprite.material.map.dispose();
      t.sprite.material.dispose();
    }
    tags = [];
  }

  return {
    /** entries: [{ car, name, human, frame? }] — cars to label (do not include the local player). `frame`: the
     * player's nameplate frame colour (a cosmetic), or nothing for the usual one. */
    set(entries) {
      clear();
      for (const e of entries) {
        const { tex, aspect } = makeTexture(e.name, e.human, e.frame ?? null);
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
        const sprite = new THREE.Sprite(mat);
        sprite.renderOrder = 10;
        group.add(sprite);
        tags.push({ sprite, car: e.car, aspect, human: !!e.human });
      }
    },
    clear() {
      clear();
      for (const b of bubbles) dropBubble(b);
      bubbles = [];
    },
    /** a reaction bubble over `car` for a few seconds (any car, the local one too) */
    react(car, text, color) {
      if (!car) return;
      for (const b of bubbles.filter((x) => x.car === car)) dropBubble(b);
      bubbles = bubbles.filter((x) => x.car !== car);
      const { tex, aspect } = bubbleTexture(text, color);
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false });
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 11;
      group.add(sprite);
      bubbles.push({ sprite, car, aspect, born: performance.now() });
    },
    update(camera, visible = true) {
      group.visible = visible;
      if (!visible) return;
      const now = performance.now();
      bubbles = bubbles.filter((b) => {
        const age = (now - b.born) / 1000;
        if (age > BUBBLE_LIFE) { dropBubble(b); return false; }
        const p = b.car.pos;
        const d = camera.position.distanceTo(p);
        const pop = Math.min(1, age / 0.18);
        const h = Math.min(4.6, Math.max(0.8, d * 0.04)) * (0.6 + 0.4 * pop) * (1 + 0.12 * Math.sin(Math.min(1, age / 0.3) * Math.PI));
        b.sprite.scale.set(h * b.aspect, h, 1);
        b.sprite.position.set(p.x, p.y + 2.6 + h * 0.9 + age * 0.25, p.z);
        b.sprite.material.opacity = Math.min(1, (BUBBLE_LIFE - age) / 0.4);
        return true;
      });
      for (const t of tags) {
        const p = t.car.pos;
        const d = camera.position.distanceTo(p);
        const maxD = t.human ? 160 : 70;
        if (d > maxD || d < 2.5 || (t.car.mesh && !t.car.mesh.visible)) { t.sprite.visible = false; continue; }
        t.sprite.visible = true;
        // Grow with distance so the label stays readable, but not fully constant-size.
        const h = Math.min(4.2, Math.max(0.55, d * 0.034)) * (t.human ? 1.15 : 0.9);
        t.sprite.scale.set(h * t.aspect, h, 1);
        t.sprite.position.set(p.x, p.y + 1.5 + h * 0.6, p.z);
        t.sprite.material.opacity = Math.min(1, (maxD - d) / (maxD * 0.25));
      }
    },
  };
}
