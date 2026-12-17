import React, { useEffect, useRef } from 'react';

/**
 * Holograma de M.A.C.H.2: esfera dorada de partículas, anillos segmentados y un núcleo en espiral.
 * state: 'idle' | 'thinking' | 'speaking' | 'alert'
 * Se dibuja en canvas a ~30 cuadros por segundo y se detiene con la pestaña oculta.
 */
const GOLD = [255, 178, 56];
const HOT = [255, 236, 190];
const AMBER = [255, 122, 24];
const RED = [255, 72, 40];
const TAU = Math.PI * 2;

const MODES = {
  idle: { speed: 1, light: 0.85, jitter: 0.004 },
  thinking: { speed: 3.4, light: 1.15, jitter: 0.016 },
  speaking: { speed: 1.5, light: 1.05, jitter: 0.008 },
  alert: { speed: 2.2, light: 1.1, jitter: 0.02 },
};

// Azar con semilla: la figura es siempre la misma, no cambia en cada montaje
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildShape(detail) {
  const rnd = seeded(2027);
  const between = (a, b) => a + rnd() * (b - a);
  const nPoints = Math.round(420 * detail);
  const nTicks = Math.round(96 * detail);
  return {
    // Puntos sobre una esfera (reparto de Fibonacci con algo de ruido)
    points: Array.from({ length: nPoints }, (_, i) => {
      const y = 1 - (i / (nPoints - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996 + rnd() * 0.5;
      return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, k: between(0.8, 1.02), size: between(0.5, 1.5), phase: rnd() * TAU };
    }),
    arcs: Array.from({ length: Math.round(22 * detail) }, () => ({
      r: between(0.3, 0.97), start: rnd() * TAU, len: between(0.2, 1.7), speed: between(-0.35, 0.35), width: between(0.5, 1.7), hot: rnd() > 0.72,
    })),
    ticks: Array.from({ length: nTicks }, (_, i) => ({
      a: (i / nTicks) * TAU, inner: between(0.84, 0.91), outer: between(0.94, 1.02), on: rnd() > 0.2,
    })),
    // Anillo denso de chispas, irregular, como metal soldándose
    sparks: Array.from({ length: Math.round(230 * detail) }, () => ({
      a: rnd() * TAU, r: between(0.7, 0.84) + (rnd() > 0.85 ? between(-0.1, 0.1) : 0), len: between(0.02, 0.13), width: between(0.8, 2.6), phase: rnd() * TAU, hot: rnd() > 0.55,
    })),
    // Arcos grandes y elípticos que cruzan la esfera
    sweeps: [
      { rx: 0.52, ry: 0.56, start: 1.2, len: 3.9, tilt: 0.3, speed: 0.22, width: 2.4 },
      { rx: 0.62, ry: 0.4, start: 3.6, len: 3.1, tilt: -0.5, speed: -0.17, width: 1.7 },
      { rx: 0.4, ry: 0.62, start: 0.2, len: 2.6, tilt: 0.9, speed: 0.3, width: 1.4 },
    ],
    traces: Array.from({ length: Math.round(46 * detail) }, () => ({
      x: between(-0.72, 0.72), y: between(-0.72, 0.72), len: between(0.06, 0.34), vertical: rnd() > 0.68, phase: rnd() * TAU,
    })),
  };
}

const Hologram = ({ size, state = 'idle', still = false }) => {
  const canvasRef = useRef(null);
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return undefined;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const small = size < 100;
    const shape = buildShape(small ? 0.55 : 1);
    // Copia reducida del dibujo: al ampliarla encima da el resplandor (funciona en todos los navegadores)
    const bloom = document.createElement('canvas');
    bloom.width = bloom.height = Math.max(12, Math.round(size / 5));
    const bloomCtx = bloom.getContext('2d');
    const R = size * 0.46;
    const unit = Math.max(0.7, size / 150);
    const now = { ...MODES[stateRef.current] || MODES.idle, red: 0 };
    let turn = 0;
    let last = 0;
    let frame = null;

    const draw = (time) => {
      const mode = MODES[stateRef.current] || MODES.idle;
      const dt = Math.min(0.1, (time - last) / 1000 || 0.033);
      last = time;
      // Transición suave entre estados
      const ease = still ? 1 : Math.min(1, dt * 4);
      ['speed', 'light', 'jitter'].forEach((k) => { now[k] += (mode[k] - now[k]) * ease; });
      now.red += ((stateRef.current === 'alert' ? 1 : 0) - now.red) * ease;
      turn += dt * now.speed;

      const t = time / 1000;
      const pulse = stateRef.current === 'speaking' ? 0.5 + 0.5 * Math.abs(Math.sin(t * 7) * Math.sin(t * 3.1)) : 0.5 + 0.5 * Math.sin(t * 1.6);
      const color = (c, a) => {
        const m = c.map((v, i) => Math.round(v + (RED[i] - v) * now.red * 0.75));
        return `rgba(${m[0]},${m[1]},${m[2]},${Math.max(0, Math.min(1, a * now.light))})`;
      };

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, size, size);
      ctx.translate(size / 2, size / 2);

      // Fondo oscuro: el brillo dorado necesita contraste sobre páginas claras
      const base = ctx.createRadialGradient(0, 0, 0, 0, 0, size / 2);
      base.addColorStop(0, 'rgba(44,22,6,.97)');
      base.addColorStop(0.8, 'rgba(14,9,6,.95)');
      base.addColorStop(0.97, 'rgba(10,7,5,.85)');
      base.addColorStop(1, 'rgba(10,7,5,0)');
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.arc(0, 0, size / 2, 0, TAU);
      ctx.fill();

      ctx.globalCompositeOperation = 'lighter';

      // Corona de barras radiales
      ctx.lineWidth = 1.5 * unit;
      shape.ticks.forEach((k) => {
        if (!k.on) return;
        const a = k.a + turn * 0.06;
        const glow = 0.5 + 0.5 * Math.max(0, Math.sin(a * 1.5 - turn * 0.5));
        ctx.strokeStyle = color(AMBER, glow);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * R * k.inner, Math.sin(a) * R * k.inner);
        ctx.lineTo(Math.cos(a) * R * k.outer, Math.sin(a) * R * k.outer);
        ctx.stroke();
      });

      // Arcos concéntricos
      shape.arcs.forEach((k) => {
        const a = k.start + turn * k.speed;
        ctx.lineWidth = k.width * unit;
        ctx.strokeStyle = color(k.hot ? HOT : GOLD, k.hot ? 0.85 : 0.6);
        ctx.beginPath();
        ctx.arc(0, 0, R * k.r, a, a + k.len);
        ctx.stroke();
      });

      // Anillo de chispas
      shape.sparks.forEach((k) => {
        const a = k.a + turn * 0.13;
        const flicker = 0.45 + 0.55 * Math.abs(Math.sin(t * 2.3 + k.phase));
        const rr = R * (k.r + Math.sin(t * 8 + k.phase) * now.jitter);
        ctx.lineWidth = k.width * unit;
        ctx.strokeStyle = color(k.hot ? HOT : GOLD, flicker);
        ctx.beginPath();
        ctx.arc(0, 0, rr, a, a + k.len);
        ctx.stroke();
      });

      // Arcos grandes
      shape.sweeps.forEach((k) => {
        const a = k.start + turn * k.speed;
        ctx.lineWidth = k.width * unit;
        ctx.strokeStyle = color(GOLD, 0.85);
        ctx.beginPath();
        ctx.ellipse(0, 0, R * k.rx, R * k.ry, k.tilt, a, a + k.len);
        ctx.stroke();
      });

      // Trazos de circuito que aparecen y se apagan
      ctx.lineWidth = 0.8 * unit;
      shape.traces.forEach((k) => {
        const glow = Math.max(0, Math.sin(turn * 1.3 + k.phase)) * 0.8;
        if (glow < 0.04 || Math.hypot(k.x, k.y) > 0.8) return;
        ctx.strokeStyle = color(GOLD, glow);
        ctx.beginPath();
        ctx.moveTo(k.x * R, k.y * R);
        ctx.lineTo((k.x + (k.vertical ? 0 : k.len)) * R, (k.y + (k.vertical ? k.len : 0)) * R);
        ctx.stroke();
      });

      // Esfera de partículas
      const ry = turn * 0.35;
      const rx = 0.42;
      shape.points.forEach((p) => {
        const x1 = p.x * Math.cos(ry) + p.z * Math.sin(ry);
        const z1 = p.z * Math.cos(ry) - p.x * Math.sin(ry);
        const y2 = p.y * Math.cos(rx) - z1 * Math.sin(rx);
        const z2 = p.y * Math.sin(rx) + z1 * Math.cos(rx);
        const k = p.k + Math.sin(t * 9 + p.phase) * now.jitter * 3;
        const depth = (z2 + 1) / 2;
        const s = p.size * unit * (0.5 + depth * 0.8);
        ctx.fillStyle = color(depth > 0.8 ? HOT : GOLD, 0.25 + depth * 0.7);
        ctx.fillRect(x1 * R * 0.86 * k - s / 2, y2 * R * 0.86 * k - s / 2, s, s);
      });

      // Núcleo en espiral
      const coreR = R * (0.2 + pulse * 0.035);
      const core = ctx.createRadialGradient(0, 0, 0, 0, 0, coreR * 1.9);
      core.addColorStop(0, color(HOT, 0.75 + pulse * 0.2));
      core.addColorStop(0.28, color(GOLD, 0.42));
      core.addColorStop(1, color(AMBER, 0));
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(0, 0, coreR * 1.9, 0, TAU);
      ctx.fill();
      ctx.lineWidth = 1.1 * unit;
      for (let arm = 0; arm < 3; arm++) {
        ctx.strokeStyle = color(HOT, 0.5);
        ctx.beginPath();
        for (let i = 0; i <= 26; i++) {
          const f = i / 26;
          const a = arm * (TAU / 3) + f * 4.2 - turn * 0.9;
          const r = coreR * (0.18 + f * 1.25);
          if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.82);
          else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r * 0.82);
        }
        ctx.stroke();
      }

      // Resplandor
      bloomCtx.clearRect(0, 0, bloom.width, bloom.height);
      bloomCtx.drawImage(canvas, 0, 0, bloom.width, bloom.height);
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.485, 0, TAU);
      ctx.clip();
      ctx.globalAlpha = small ? 0.9 : 0.75;
      ctx.drawImage(bloom, -size / 2, -size / 2, size, size);
      ctx.restore();
    };

    if (still) {
      draw(1200);
      return undefined;
    }
    const loop = (time) => {
      if (time - last >= 32) draw(time);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [size, still, still ? state : null]); // eslint-disable-line react-hooks/exhaustive-deps

  return <canvas ref={canvasRef} aria-hidden="true" style={{ width: size, height: size, display: 'block' }} />;
};

export default Hologram;
