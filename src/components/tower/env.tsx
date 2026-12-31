"use client";
// Estado compartido de la escena: hora, clima y paleta. Se actualiza una vez por cuadro, sin re-render de React.
import { useFrame, useThree } from "@react-three/fiber";
import { createContext, useContext, useEffect, useMemo } from "react";
import * as THREE from "three";

export type Weather = "despejado" | "nublado" | "temporal";
export const WEATHERS: Weather[] = ["despejado", "nublado", "temporal"];
const PRESET: Record<Weather, { cloud: number; rain: number; wind: number }> = {
  despejado: { cloud: 0.3, rain: 0, wind: 0.25 },
  nublado: { cloud: 0.78, rain: 0, wind: 0.5 },
  temporal: { cloud: 1, rain: 1, wind: 1 },
};

export type Env = {
  night: number; target: number; sun: THREE.Vector3; dirty: boolean;
  cloud: number; rain: number; wet: number; wind: number;
  top: THREE.Color; horizon: THREE.Color; glow: THREE.Color; glowAmt: number; lite: boolean;
};
export const makeEnv = (t: number, w: Weather): Env => ({
  night: t, target: t, sun: new THREE.Vector3(0, 50, 50), dirty: true,
  cloud: PRESET[w].cloud, rain: PRESET[w].rain, wet: PRESET[w].rain, wind: PRESET[w].wind,
  top: new THREE.Color(), horizon: new THREE.Color(), glow: new THREE.Color(), glowAmt: 1, lite: false,
});
export const EnvCtx = createContext<Env>(makeEnv(0.6, "despejado"));
export const useEnv = () => useContext(EnvCtx);

export const lerp = THREE.MathUtils.lerp;
export const damp = THREE.MathUtils.damp;
export const smooth = THREE.MathUtils.smoothstep;
export const rand = (seed: number) => { const x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x); };

// ---------- textura de ruido repetible: base de nubes, relieve de materiales, charcos y bruma ----------
// R: ruido suave; G: grano fino; B: ruido suave distinto; A: grano muy fino
function makeNoise(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const layer = (base: number, oct: number, seed: number) => {
    const out = new Float32Array(size * size);
    let amp = 1;
    for (let o = 0; o < oct; o++) {
      const f = base << o;
      if (f > size) break;
      const g = new Float32Array(f * f);
      for (let i = 0; i < g.length; i++) g[i] = rand(i * 1.37 + seed * 91.7 + o * 17.3);
      for (let y = 0; y < size; y++) {
        const fy = (y / size) * f, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty), a = (y0 % f) * f, b = ((y0 + 1) % f) * f;
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * f, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % f;
          const p = g[a + x0] + (g[a + x1] - g[a + x0]) * sx, q = g[b + x0] + (g[b + x1] - g[b + x0]) * sx;
          out[y * size + x] += (p + (q - p) * sy) * amp;
        }
      }
      amp *= 0.52;
    }
    let lo = Infinity, hi = -Infinity;
    for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return out.map((v) => (v - lo) / (hi - lo));
  };
  [layer(4, 6, 1), layer(32, 3, 2), layer(6, 5, 3), layer(96, 2, 4)].forEach((l, c) => { for (let i = 0; i < l.length; i++) data[i * 4 + c] = l[i] * 255; });
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

// farolas: posición de la luz (x, altura, z). El suelo las usa para el charco de luz y su reflejo.
export const LAMP_H = 5.2;
export const LAMPS: [number, number][] = [
  [-70, -31.4], [-50, -31.4], [-30, -31.4], [-10, -31.4], [10, -31.4], [30, -31.4], [50, -31.4], [70, -31.4],
  [-5, 16], [5, 16], [-5, 29], [5, 29], [-17, -5], [-19, 13], [27, -7], [31, 17],
];

// uniforms compartidos por todos los materiales (un solo objeto: se actualizan una vez)
export const U = {
  uNoise: { value: null as THREE.Texture | null },
  uTime: { value: 0 }, uNight: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 }, uWind: { value: 0.3 }, uFlash: { value: 0 },
  uLampOn: { value: 0 }, uMist: { value: 0 },
  uHorizon: { value: new THREE.Color() },
  uLamps: { value: LAMPS.map(([x, z]) => new THREE.Vector3(x, LAMP_H, z)) },
};

const C = (s: string) => new THREE.Color(s);
const PAL = {
  top: [C("#2f74bd"), C("#3f5a8e"), C("#040814")], hor: [C("#c6dcea"), C("#f3b88f"), C("#121b30")],
  sTop: [C("#5b6771"), C("#2f3b4c"), C("#05080d")], sHor: [C("#a3adb2"), C("#7f7d80"), C("#141920")],
  glow: [C("#fff0d0"), C("#ff8a45")],
};
const tmp = new THREE.Color();
const mix3 = (out: THREE.Color, k: THREE.Color[], a: number, b: number) => out.copy(k[0]).lerp(k[1], a).lerp(k[2], b);

export function EnvDriver({ t, weather, sheltered }: { t: number; weather: Weather; sheltered: boolean }) {
  const env = useEnv();
  const { scene } = useThree();
  useMemo(() => { U.uNoise.value ??= makeNoise(); }, []);
  const calm = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const bolt = useMemo(() => ({ next: 6, v: 0 }), []);
  useEffect(() => { env.target = t; }, [t, env]);
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1), w = PRESET[weather];
    const prev = env.night;
    env.night = damp(env.night, env.target, 2.5, dt);
    if (Math.abs(env.night - prev) > 1e-4) env.dirty = true;
    env.cloud = damp(env.cloud, w.cloud, 1.1, dt);
    env.rain = damp(env.rain, w.rain * (sheltered ? 0.3 : 1), 1.3, dt);
    env.wet = damp(env.wet, w.rain, w.rain ? 0.9 : 0.35, dt); // se moja rápido y se seca lento
    env.wind = damp(env.wind, w.wind, 1, dt);

    const n = env.night, a = smooth(n, 0.35, 0.7), b = smooth(n, 0.76, 0.98), storm = smooth(env.cloud, 0.45, 1);
    // el sol baja hacia el mar: al atardecer queda detrás de la torre
    const elev = lerp(0.68, -0.14, n), az = lerp(-0.6, -2.9, n);
    env.sun.set(Math.cos(elev) * Math.sin(az), Math.sin(elev), Math.cos(elev) * Math.cos(az)).multiplyScalar(100);
    mix3(env.top, PAL.top, a, b).lerp(mix3(tmp, PAL.sTop, a, b), storm);
    mix3(env.horizon, PAL.hor, a, b).lerp(mix3(tmp, PAL.sHor, a, b), storm);
    env.glow.copy(PAL.glow[0]).lerp(PAL.glow[1], a);
    env.glowAmt = (1 - b) * (1 - storm * 0.85);

    // relámpago suave y espaciado (nunca parpadea); se desactiva con movimiento reducido
    if (env.rain > 0.8 && !calm && clock.elapsedTime > bolt.next) { bolt.v = 1; bolt.next = clock.elapsedTime + 9 + Math.random() * 12; }
    bolt.v = damp(bolt.v, 0, 3.2, dt);

    U.uTime.value = clock.elapsedTime; U.uNight.value = n; U.uWet.value = env.wet; U.uRain.value = env.rain; U.uWind.value = env.wind; U.uFlash.value = bolt.v;
    const dark = Math.max(smooth(n, 0.55, 0.8), smooth(n, 0.25, 0.5) * storm);
    U.uLampOn.value = dark;
    U.uMist.value = dark * (env.lite ? 0.5 : 1) * (0.35 + 0.65 * storm);
    U.uHorizon.value.copy(env.horizon);
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(env.horizon);
      scene.fog.near = lerp(150, 70, storm); scene.fog.far = lerp(1500, lerp(900, 520, env.rain), storm);
    }
  }, -1);
  return null;
}
