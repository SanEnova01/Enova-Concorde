import { useEffect, useState } from 'react';

// Clima actual de Lima (Open-Meteo, sin clave). Una sola consulta compartida cada 10 min
// para el reloj (TopBarWidget) y el cielo de la cabina (CockpitSky).
const URL = 'https://api.open-meteo.com/v1/forecast?latitude=-12.0432&longitude=-77.0282&current_weather=true&timezone=America%2FLima';
const TTL_MS = 10 * 60 * 1000;

let pending = null;
let fetchedAt = 0;

export function fetchLimaWeather() {
  if (pending && Date.now() - fetchedAt < TTL_MS) return pending;
  fetchedAt = Date.now();
  pending = fetch(URL)
    .then((res) => res.json())
    .then((data) => {
      const c = data?.current_weather;
      if (!c) throw new Error('Sin datos de clima');
      return { temp: c.temperature, code: c.weathercode, isDay: c.is_day === 1 };
    })
    .catch((err) => { pending = null; throw err; });
  return pending;
}

// Códigos WMO de Open-Meteo → texto y tipo de cielo
export function describeWeather(code) {
  if (code === 0) return { label: 'Despejado', kind: 'clear' };
  if (code === 1) return { label: 'Mayormente despejado', kind: 'clear' };
  if (code === 2) return { label: 'Parcialmente nublado', kind: 'partly' };
  if (code === 3) return { label: 'Nublado', kind: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Neblina', kind: 'fog' };
  if (code >= 51 && code <= 57) return { label: 'Llovizna', kind: 'rain' };
  if (code >= 61 && code <= 67) return { label: 'Lluvia', kind: 'rain' };
  if (code >= 71 && code <= 77) return { label: 'Nieve', kind: 'cloudy' };
  if (code >= 80 && code <= 82) return { label: 'Chubascos', kind: 'rain' };
  if (code >= 95) return { label: 'Tormenta', kind: 'storm' };
  return { label: 'Sin dato', kind: 'partly' };
}

// null mientras carga; { error: true } si falla
export function useLimaWeather() {
  const [weather, setWeather] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetchLimaWeather()
      .then((w) => { if (alive) setWeather(w); })
      .catch(() => { if (alive) setWeather((prev) => prev || { error: true }); });
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, TTL_MS);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  return weather;
}

// Hora decimal en Lima (ej. 18.5 = 6:30 p. m.)
export function limaHour(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
  return get('hour') + get('minute') / 60;
}
