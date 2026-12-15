import React, { useEffect, useState } from 'react';
import { useLimaWeather, describeWeather, limaHour } from '../../../utils/limaWeather';

// Fondo del encabezado de Inicio: el cielo de Lima visto desde la cabina del Concorde.
// El color sigue la hora de Perú y las nubes/lluvia el clima real (Open-Meteo).

// Colores del cielo [arriba, horizonte] por tramo horario (hora decimal de Lima)
const SKY = [
  { from: 0, to: 5, top: '#060b1f', bottom: '#1b2550' },     // noche
  { from: 5, to: 6.5, top: '#27346a', bottom: '#f3a46b' },   // amanecer
  { from: 6.5, to: 9, top: '#5d9be0', bottom: '#fde3b8' },   // mañana
  { from: 9, to: 16.5, top: '#2f84d6', bottom: '#b6dcf7' },  // día
  { from: 16.5, to: 18.2, top: '#46519c', bottom: '#ff9e5e' }, // atardecer
  { from: 18.2, to: 19.4, top: '#1d2150', bottom: '#b5577a' }, // anochecer
  { from: 19.4, to: 24.01, top: '#060b1f', bottom: '#1b2550' } // noche
];

const isNight = (h) => h < 5.6 || h >= 18.6;

// Posición del sol (6:00 → 18:30) o de la luna, en un arco de izquierda a derecha
function bodyPosition(h) {
  let t;
  if (!isNight(h)) t = (h - 5.6) / (18.6 - 5.6);
  else t = (h >= 18.6 ? h - 18.6 : h + 24 - 18.6) / (24 - 18.6 + 5.6);
  const x = 6 + t * 88;
  const y = 78 - Math.sin(Math.PI * t) * 62;
  return { x, y };
}

// Estrellas fijas (no aleatorias, para que no salten en cada render)
const STARS = Array.from({ length: 38 }, (_, i) => ({
  x: (i * 37.3) % 100, y: (i * 19.7) % 70, s: i % 3 === 0 ? 2 : 1, d: (i % 5) * 0.7
}));

const CLOUDS = [
  { top: 8, w: 180, dur: 140, delay: -10, o: 0.95 },
  { top: 38, w: 240, dur: 190, delay: -90, o: 0.85 },
  { top: 18, w: 140, dur: 120, delay: -60, o: 0.9 },
  { top: 55, w: 210, dur: 170, delay: -130, o: 0.8 },
  { top: 2, w: 260, dur: 220, delay: -170, o: 0.75 }
];

function Cloud({ top, w, dur, delay, o, tint }) {
  return (
    <div className="sky-cloud" style={{
      top: `${top}%`, width: `${w}px`, height: `${w * 0.32}px`, opacity: o,
      animationDuration: `${dur}s`, animationDelay: `${delay}s`, '--cloud': tint
    }} />
  );
}

function CockpitSky() {
  const [hour, setHour] = useState(() => limaHour());
  const weather = useLimaWeather();

  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) setHour(limaHour()); }, 60000);
    return () => clearInterval(t);
  }, []);

  const kind = weather && !weather.error ? describeWeather(weather.code).kind : 'clear';
  const band = SKY.find((b) => hour >= b.from && hour < b.to) || SKY[0];
  const night = isNight(hour);
  const body = bodyPosition(hour);
  const overcast = kind === 'cloudy' || kind === 'fog' || kind === 'rain' || kind === 'storm';
  const cloudCount = kind === 'clear' ? 1 : kind === 'partly' ? 3 : 5;
  const cloudTint = night ? '#3a4366' : overcast ? '#d9dde3' : '#ffffff';

  return (
    <div className="cockpit-sky" aria-hidden="true">
      <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(180deg, ${band.top} 0%, ${band.bottom} 100%)`, transition: 'background 2s' }} />

      {night && !overcast && STARS.map((st, i) => (
        <span key={i} className="sky-star" style={{ left: `${st.x}%`, top: `${st.y}%`, width: st.s, height: st.s, animationDelay: `${st.d}s` }} />
      ))}

      {/* Sol o luna (se esconden detrás de un cielo cubierto) */}
      <div style={{
        position: 'absolute', left: `${body.x}%`, top: `${body.y}%`, transform: 'translate(-50%, -50%)',
        width: night ? 26 : 40, height: night ? 26 : 40, borderRadius: '50%',
        background: night ? 'radial-gradient(circle at 35% 35%, #fffbe8, #d9d4bd)' : 'radial-gradient(circle, #fff7d1 0%, #ffd34d 60%, #ffb02e 100%)',
        boxShadow: night ? '0 0 18px 4px rgba(255,250,220,0.35)' : '0 0 40px 14px rgba(255,214,90,0.55)',
        opacity: overcast ? 0.35 : 1
      }} />

      {overcast && <div style={{ position: 'absolute', inset: 0, background: night ? 'rgba(40,46,70,0.45)' : 'rgba(150,160,175,0.45)' }} />}
      {kind === 'fog' && <div className="sky-fog" />}

      {CLOUDS.slice(0, cloudCount).map((c, i) => <Cloud key={i} {...c} tint={cloudTint} />)}

      {(kind === 'rain' || kind === 'storm') && <div className="sky-rain" />}
      {kind === 'storm' && <div className="sky-flash" />}

      {/* Marco de la cabina: tres parabrisas con parantes, como el Concorde */}
      <svg className="cockpit-frame" viewBox="0 0 1000 100" preserveAspectRatio="none">
        <path fillRule="evenodd" fill="#1b1e25" d="
          M0,0 H1000 V100 H0 Z
          M40,9 L326,9 L326,91 L14,91 Z
          M338,6 L662,6 L662,94 L338,94 Z
          M674,9 L960,9 L986,91 L674,91 Z" />
        <path fill="none" stroke="#3a3f4b" strokeWidth="1.2" vectorEffect="non-scaling-stroke" d="
          M40,9 L326,9 L326,91 L14,91 Z M338,6 L662,6 L662,94 L338,94 Z M674,9 L960,9 L986,91 L674,91 Z" />
      </svg>
      {/* Reflejo del vidrio */}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(115deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0) 35%)', pointerEvents: 'none' }} />
    </div>
  );
}

export default CockpitSky;
