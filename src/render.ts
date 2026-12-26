import type { GameEvent, Item, ItemKind, Phase } from './game.ts';
import { canStart } from './game.ts';
import type { Stroke, Vec } from './geometry.ts';
import type { Hand, Hands } from './hands.ts';

type Palette = { rind: string; pith: string; flesh: string };

const PALETTES: Record<Exclude<ItemKind, 'bomb'>, Palette> = {
  lemon: { rind: '#f7cf1d', pith: '#fff7cf', flesh: '#ffe566' },
  lime: { rind: '#58a51e', pith: '#eef9d2', flesh: '#a5d94a' },
  orange: { rind: '#f28a1c', pith: '#ffecc9', flesh: '#ffab3d' },
  grapefruit: { rind: '#f59a5b', pith: '#ffe6d6', flesh: '#f4576a' },
};

type Moving = { at: Vec; velocity: Vec; age: number; life: number };
type Effect = Moving &
  (
    | { kind: 'half'; item: Item; cut: number; side: 1 | -1; spin: number }
    | { kind: 'drop'; radius: number; colour: string }
    | { kind: 'ring'; radius: number; colour: string }
    | { kind: 'label'; text: string; colour: string }
  );

const EFFECT_GRAVITY: Record<Effect['kind'], number> = { half: 1.3, drop: 1.3, ring: 0, label: 0 };
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function drawCutFace(ctx: CanvasRenderingContext2D, radius: number, { rind, pith, flesh }: Palette) {
  for (const [colour, scale] of [[rind, 1], [pith, 0.9]] as const) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(0, 0, radius * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = flesh;
  ctx.strokeStyle = flesh;
  ctx.lineJoin = 'round';
  ctx.lineWidth = radius * 0.08;
  const segments = 9;
  const wedge = (Math.PI * 2) / segments;
  for (let i = 0; i < segments; i++) {
    const middle = i * wedge;
    ctx.beginPath();
    ctx.moveTo(Math.cos(middle) * radius * 0.2, Math.sin(middle) * radius * 0.2);
    ctx.arc(0, 0, radius * 0.74, middle - wedge * 0.34, middle + wedge * 0.34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawWholeFruit(ctx: CanvasRenderingContext2D, radius: number, { rind }: Palette) {
  ctx.fillStyle = rind;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0000001c';
  for (let i = 0; i < 14; i++) {
    const angle = i * 2.4;
    const out = radius * 0.86 * Math.sqrt((i + 0.5) / 14);
    ctx.beginPath();
    ctx.arc(Math.cos(angle) * out, Math.sin(angle) * out, radius * 0.045, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#3d6b2a';
  ctx.beginPath();
  ctx.ellipse(radius * 0.22, -radius * 0.98, radius * 0.3, radius * 0.13, -0.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawBomb(ctx: CanvasRenderingContext2D, radius: number) {
  ctx.fillStyle = '#ff4a2e';
  ctx.beginPath();
  for (let i = 0; i < 24; i++) {
    const out = radius * (i % 2 ? 1.02 : 1.32);
    ctx.lineTo(Math.cos((i * Math.PI) / 12) * out, Math.sin((i * Math.PI) / 12) * out);
  }
  ctx.fill();
  ctx.fillStyle = '#161616';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ff4a2e';
  ctx.lineCap = 'round';
  ctx.lineWidth = radius * 0.2;
  const arm = radius * 0.4;
  ctx.beginPath();
  ctx.moveTo(-arm, -arm);
  ctx.lineTo(arm, arm);
  ctx.moveTo(arm, -arm);
  ctx.lineTo(-arm, arm);
  ctx.stroke();
}

function drawItem(ctx: CanvasRenderingContext2D, item: Item, scale = 1) {
  ctx.save();
  ctx.translate(item.at.x, item.at.y);
  ctx.rotate(item.angle);
  if (item.kind === 'bomb') drawBomb(ctx, item.radius);
  else drawWholeFruit(ctx, item.radius * scale, PALETTES[item.kind]);
  ctx.restore();
}

function drawHand(ctx: CanvasRenderingContext2D, hand: Hand, time: number) {
  const points = [...hand.trail.filter((p) => time - p.time < 0.16).map((p) => p.at), hand.at];
  ctx.strokeStyle = '#fff4dc';
  ctx.lineCap = 'round';
  for (let i = 1; i < points.length; i++) {
    ctx.lineWidth = 0.022 * (i / points.length);
    ctx.beginPath();
    ctx.moveTo(points[i - 1]!.x, points[i - 1]!.y);
    ctx.lineTo(points[i]!.x, points[i]!.y);
    ctx.stroke();
  }
  ctx.lineWidth = 0.006;
  ctx.fillStyle = '#fff4dc40';
  ctx.beginPath();
  ctx.arc(hand.at.x, hand.at.y, 0.026, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function splitFruit(item: Item, stroke: Stroke): Effect[] {
  if (item.kind === 'bomb') return [];
  const { flesh } = PALETTES[item.kind];
  const cut = Math.atan2(stroke.to.y - stroke.from.y, stroke.to.x - stroke.from.x);
  const apart = { x: -Math.sin(cut) * 0.28, y: Math.cos(cut) * 0.28 };
  const halves = ([1, -1] as const).map((side): Effect => ({
    kind: 'half', item, cut, side, spin: side * 2.5, age: 0, life: 1.4, at: item.at,
    velocity: { x: item.velocity.x + apart.x * side, y: Math.min(item.velocity.y, 0) * 0.4 + apart.y * side - 0.15 },
  }));
  const drops = Array.from({ length: 16 }, (): Effect => {
    const angle = cut + (Math.random() - 0.5) * 1.6;
    const speed = 0.2 + Math.random() * 0.9;
    return {
      kind: 'drop', colour: flesh, radius: 0.004 + Math.random() * 0.009, age: 0, life: 0.5 + Math.random() * 0.4, at: item.at,
      velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed - 0.2 },
    };
  });
  return [...halves, ...drops];
}

const label = (at: Vec, text: string, colour: string): Effect => ({
  kind: 'label', text, colour, at, velocity: { x: 0, y: -0.15 }, age: 0, life: 0.8,
});

export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private effects: Effect[] = [];
  private shake = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  react(event: GameEvent): void {
    switch (event.kind) {
      case 'started':
        this.effects.push(...splitFruit(event.item, event.stroke));
        break;
      case 'sliced':
        this.effects.push(...splitFruit(event.item, event.stroke), label(event.item.at, `+${event.points}`, '#fff4dc'));
        break;
      case 'exploded':
        this.shake = calm.matches ? 0 : 0.35;
        this.effects.push(
          { kind: 'ring', colour: '#ff4a2e', radius: 0.45, at: event.item.at, velocity: { x: 0, y: 0 }, age: 0, life: 0.45 },
          label(event.item.at, '-5 seconds', '#ff8066'),
        );
        break;
    }
  }

  draw(phase: Phase, hands: Hands, time: number, dt: number): void {
    const { canvas, ctx } = this;
    const ratio = Math.min(devicePixelRatio, 2);
    const width = Math.round(innerWidth * ratio);
    const height = Math.round(innerHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    this.shake = Math.max(0, this.shake - dt);
    const jolt = () => (Math.random() - 0.5) * this.shake * 0.08 * height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(height, 0, 0, height, jolt(), jolt());

    if (phase.kind === 'playing') for (const item of phase.items) drawItem(ctx, item);
    else if (canStart(phase)) drawItem(ctx, phase.starter, 1 + Math.sin(time * 4) * 0.04);

    this.effects = this.effects.filter((effect) => (effect.age += dt) < effect.life);
    for (const effect of this.effects) this.drawEffect(effect, dt);

    if (hands.left) drawHand(ctx, hands.left, time);
    if (hands.right) drawHand(ctx, hands.right, time);
  }

  private drawEffect(effect: Effect, dt: number): void {
    const { ctx } = this;
    effect.velocity = { x: effect.velocity.x, y: effect.velocity.y + EFFECT_GRAVITY[effect.kind] * dt };
    effect.at = { x: effect.at.x + effect.velocity.x * dt, y: effect.at.y + effect.velocity.y * dt };
    const remaining = 1 - effect.age / effect.life;

    ctx.save();
    ctx.translate(effect.at.x, effect.at.y);
    ctx.globalAlpha = Math.min(1, remaining * 3);
    switch (effect.kind) {
      case 'half':
        if (effect.item.kind === 'bomb') break;
        ctx.rotate(effect.cut + effect.spin * effect.age);
        ctx.beginPath();
        ctx.arc(0, 0, effect.item.radius * 1.01, 0, Math.PI, effect.side === -1);
        ctx.clip();
        drawCutFace(ctx, effect.item.radius, PALETTES[effect.item.kind]);
        break;
      case 'drop':
        ctx.fillStyle = effect.colour;
        ctx.beginPath();
        ctx.arc(0, 0, effect.radius, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'ring':
        ctx.strokeStyle = effect.colour;
        ctx.lineWidth = 0.05 * remaining;
        ctx.beginPath();
        ctx.arc(0, 0, effect.radius * (1 - remaining ** 3), 0, Math.PI * 2);
        ctx.stroke();
        break;
      case 'label':
        // Canvas fonts misbehave below 1px, so draw large and scale down to stage units.
        ctx.scale(0.001, 0.001);
        ctx.font = "48px 'Bowlby One', system-ui, sans-serif";
        ctx.textAlign = 'center';
        ctx.fillStyle = effect.colour;
        ctx.fillText(effect.text, 0, -70);
        break;
    }
    ctx.restore();
  }
}
