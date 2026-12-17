import React, { useEffect, useRef } from 'react';

/**
 * Holograma pixelado de M.A.C.H.2 en verde zafiro.
 * Todo se dibuja como intensidad sobre una rejilla pequeña; luego se suma un resplandor y se
 * reduce a una paleta corta con tramado (dithering), como en una pantalla antigua.
 * state: 'idle' | 'thinking' | 'speaking' | 'alert'
 */
const TAU = Math.PI * 2;
const SAPPHIRE = ['#04201d', '#06463d', '#097260', '#10a587', '#35dcb4', '#c4fff0'];
const DANGER = ['#260806', '#57120c', '#932013', '#d33a20', '#ff7a4d', '#ffe3d1'];
const LEVELS = [0.1, 0.26, 0.5, 0.85, 1.35, 2.2]; // intensidad mínima de cada color
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);

const MODES = {
  idle: { speed: 1, light: 0.95, jitter: 0.006 },
  thinking: { speed: 3.6, light: 1.2, jitter: 0.026 },
  speaking: { speed: 1.5, light: 1.1, jitter: 0.012 },
  alert: { speed: 2.2, light: 1.1, jitter: 0.02 },
};

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// Azar con semilla: la figura es siempre la misma, no cambia en cada montaje
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildShape(grid) {
  const rnd = seeded(2027);
  const between = (a, b) => a + rnd() * (b - a);
  const amount = grid / 100;
  const many = (n, make) => Array.from({ length: Math.round(n * amount) }, make);
  return {
    // Anillo irregular: se concentra en algunos tramos y deja huecos en otros
    ring: many(430, () => {
      const a = rnd() * TAU;
      const clump = 0.35 + 0.65 * Math.abs(Math.sin(a * 1.5 + 0.6)) * Math.abs(Math.cos(a * 2.5 + 0.2));
      return { a, r: 0.76 + (rnd() - 0.5) * 0.15 * clump + 0.02 * Math.sin(a * 7), len: between(0.01, 0.09), v: clump * between(0.4, 1.4) * (rnd() > 0.88 ? 2.4 : 1), phase: rnd() * TAU };
    }),
    // Barras radiales del borde, en grupos
    bars: many(74, () => {
      const a = between(1.5, 3.7) + (rnd() > 0.72 ? 2.4 : 0);
      const from = between(0.78, 0.9);
      return { a, from, to: from + between(0.04, 0.16), v: between(0.35, 1), phase: rnd() * TAU };
    }),
    // Circuitos horizontales que cruzan el interior
    traces: many(120, () => ({ x: between(-0.62, 0.55), y: between(-0.5, 0.5) * rnd(), len: between(0.03, 0.26), v: between(0.35, 1.3), phase: rnd() * TAU })),
    dust: many(150, () => ({ a: rnd() * TAU, r: Math.sqrt(rnd()) * 0.95, v: between(0.2, 0.7), phase: rnd() * TAU })),
    // Lazos del núcleo
    loops: Array.from({ length: 7 }, () => ({ rx: between(0.1, 0.25), ry: between(0.05, 0.15), tilt: rnd() * TAU, x: between(-0.05, 0.06), y: between(-0.05, 0.06), speed: between(-0.9, 0.9), v: between(0.5, 1) })),
  };
}

const Hologram = ({ size, cell = 2, state = 'idle', still = false }) => {
  const canvasRef = useRef(null);
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);
  const grid = Math.round(size / cell);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return undefined;
    canvas.width = grid;
    canvas.height = grid;

    const image = ctx.createImageData(grid, grid);
    const light = new Float32Array(grid * grid);
    const glow = new Float32Array(grid * grid);
    const shape = buildShape(grid);
    const palettes = { normal: SAPPHIRE.map(toRgb), alert: DANGER.map(toRgb) };
    const now = { ...(MODES[stateRef.current] || MODES.idle) };
    let turn = 0;
    let last = 0;
    let frame = null;

    const plot = (x, y, v) => {
      const px = Math.floor((x * 0.5 + 0.5) * grid);
      const py = Math.floor((y * 0.5 + 0.5) * grid);
      if (px >= 0 && py >= 0 && px < grid && py < grid) light[py * grid + px] += v;
    };
    const line = (x0, y0, x1, y1, v) => {
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * grid * 0.5));
      for (let i = 0; i <= steps; i++) plot(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, v);
    };
    const arc = ({ rx, ry = rx, x = 0, y = 0, tilt = 0, from, len, v, fade = false }) => {
      const steps = Math.max(1, Math.ceil(Math.max(rx, ry) * Math.abs(len) * grid * 0.5));
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      for (let i = 0; i <= steps; i++) {
        const a = from + (len * i) / steps;
        const ex = Math.cos(a) * rx;
        const ey = Math.sin(a) * ry;
        plot(x + ex * ct - ey * st, y + ex * st + ey * ct, fade ? v * Math.sin((Math.PI * i) / steps) : v);
      }
    };

    const draw = (time) => {
      const mode = MODES[stateRef.current] || MODES.idle;
      const dt = Math.min(0.1, (time - last) / 1000 || 0.05);
      last = time;
      const ease = still ? 1 : Math.min(1, dt * 4);
      ['speed', 'light', 'jitter'].forEach((k) => { now[k] += (mode[k] - now[k]) * ease; });
      turn += dt * now.speed;
      const t = time / 1000;
      const pulse = stateRef.current === 'speaking' ? Math.abs(Math.sin(t * 7) * Math.sin(t * 3.1)) : 0.5 + 0.5 * Math.sin(t * 1.6);
      const blink = (phase, rate = 2.4) => 0.55 + 0.45 * Math.sin(t * rate + phase);

      light.fill(0);
      const spin = turn * 0.12;

      shape.ring.forEach((k) => {
        const r = k.r + Math.sin(t * 8 + k.phase) * now.jitter;
        arc({ rx: r, from: k.a + spin, len: k.len, v: k.v * blink(k.phase) });
      });
      shape.bars.forEach((k) => {
        const a = k.a + spin;
        line(Math.cos(a) * k.from, Math.sin(a) * k.from, Math.cos(a) * k.to, Math.sin(a) * k.to, k.v * blink(k.phase, 1.7));
      });
      // Contorno exterior roto
      arc({ rx: 0.93, from: 1.5 + spin, len: 2.1, v: 0.6 });
      arc({ rx: 0.9, from: 4.4 + spin, len: 0.8, v: 0.4 });
      arc({ rx: 0.95, from: 5.7 - spin * 0.6, len: 0.5, v: 0.35 });

      // Gran arco en C y sus ecos, alrededor del núcleo
      const sway = Math.sin(turn * 0.35) * 0.22;
      [0, 0.02, 0.045].forEach((d, i) => {
        arc({ rx: 0.43 + d, ry: 0.53 + d * 0.5, x: 0.04, y: 0.03, tilt: -0.35 + sway, from: 1.5, len: 3.1, v: 1.05 - i * 0.28, fade: true });
      });
      arc({ rx: 0.33, ry: 0.36, x: 0.02, y: -0.06, tilt: 0.5 - sway, from: 3.5, len: 2.7, v: 0.95, fade: true });
      arc({ rx: 0.58, ry: 0.5, tilt: sway, from: 4.2 + turn * 0.1, len: 1.3, v: 0.5, fade: true });

      shape.traces.forEach((k) => {
        const v = k.v * Math.max(0, Math.sin(turn * 1.2 + k.phase));
        if (v > 0.05) line(k.x, k.y, k.x + k.len, k.y, v);
      });
      shape.dust.forEach((k) => {
        const a = k.a + spin * 0.6;
        plot(Math.cos(a) * k.r, Math.sin(a) * k.r, k.v * Math.max(0, blink(k.phase, 3)));
      });

      // Núcleo: lazos enredados que respiran
      const grow = 0.94 + pulse * 0.16;
      shape.loops.forEach((k) => {
        arc({ rx: k.rx * grow, ry: k.ry * grow, x: k.x, y: k.y, tilt: k.tilt + turn * k.speed, from: 0, len: TAU, v: k.v });
      });

      // Destello horizontal y centro encendido
      arc({ rx: 0.05, ry: 0.04, from: 0, len: TAU, v: 0.9 + pulse * 0.6 });
      line(0.1, 0.09, 0.42 + pulse * 0.1, 0.07, 0.9);
      line(-0.36, 0.1, -0.08, 0.1, 0.6);

      // Resplandor: promedio de los vecinos, en dos pasadas
      let source = light;
      for (let pass = 0; pass < 2; pass++) {
        const input = pass ? Float32Array.from(source) : source;
        for (let y = 0; y < grid; y++) {
          for (let x = 0; x < grid; x++) {
            let sum = 0;
            for (let oy = -1; oy <= 1; oy++) {
              for (let ox = -1; ox <= 1; ox++) {
                const nx = x + ox;
                const ny = y + oy;
                if (nx >= 0 && ny >= 0 && nx < grid && ny < grid) sum += input[ny * grid + nx];
              }
            }
            glow[y * grid + x] = sum / 9;
          }
        }
        source = glow;
      }

      const palette = stateRef.current === 'alert' ? palettes.alert : palettes.normal;
      for (let i = 0; i < light.length; i++) {
        const x = i % grid;
        const y = (i / grid) | 0;
        const value = (light[i] * 0.8 + glow[i] * 0.75) * now.light;
        const shown = value * (1 + BAYER[(y % 4) * 4 + (x % 4)] * 0.7);
        let level = -1;
        while (level + 1 < LEVELS.length && shown >= LEVELS[level + 1]) level++;
        const o = i * 4;
        if (level < 0) {
          image.data[o + 3] = 0;
        } else {
          [image.data[o], image.data[o + 1], image.data[o + 2]] = palette[level];
          image.data[o + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    };

    if (still) {
      draw(1200);
      return undefined;
    }
    // ~16 cuadros por segundo: suficiente para el efecto retro y liviano para el equipo
    const loop = (time) => {
      if (time - last >= 60) draw(time);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [grid, still, still ? state : null]); // eslint-disable-line react-hooks/exhaustive-deps

  return <canvas ref={canvasRef} aria-hidden="true" style={{ width: grid * cell, height: grid * cell, display: 'block', imageRendering: 'pixelated' }} />;
};

export default Hologram;
