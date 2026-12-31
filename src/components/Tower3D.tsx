"use client";
// Torre 3D del Edificio Playa Serena: ciclo día/noche, pisos que se levantan para mostrar
// cada área común y cámara cinematográfica. Todo es geometría procedural (sin modelos externos).
import { CameraControls, Html, RoundedBox } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, DepthOfField, EffectComposer, HueSaturation, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { BlendFunction, ToneMappingMode } from "postprocessing";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Backdrop } from "./tower/backdrop";
import { damp, EnvCtx, EnvDriver, lerp, makeEnv, rand, smooth, U, useEnv, type Weather } from "./tower/env";
import { Rain } from "./tower/rain";
import { Ocean } from "./tower/sea";
import { SkyDome } from "./tower/sky";
import { surf } from "./tower/surface";
import { UI_SPACES, type UiSpaceId } from "@/lib/spaces-ui";

// ---------- medidas ----------
const W = 14, D = 10, FH = 1.6, LOBBY = 3.2, FLOORS = 13;
const floorY = (n: number) => (n <= 0 ? 0 : LOBBY + (n - 1) * FH);
const ROOF = floorY(FLOORS + 1);
const AMENITY: Record<number, UiSpaceId[]> = { 9: ["kitchen"], 10: ["lounge"], 13: ["quincho", "bar"] };

// punto de foco de la cámara: el desenfoque de fondo se calcula respecto a él
const FOCUS = new THREE.Vector3(0, 13, 0);

function Lights() {
  const env = useEnv();
  const mats = useMats();
  const sun = useRef<THREE.DirectionalLight>(null), hemi = useRef<THREE.HemisphereLight>(null), moon = useRef<THREE.DirectionalLight>(null);
  const warm = useMemo(() => new THREE.Color("#ff9d5c"), []), white = useMemo(() => new THREE.Color("#fff1dc"), []);
  useFrame(() => {
    const n = env.night, storm = smooth(env.cloud, 0.45, 1);
    if (sun.current) {
      sun.current.position.copy(env.sun).multiplyScalar(0.6);
      sun.current.intensity = 4.2 * (1 - smooth(n, 0.62, 0.84)) * (1 - storm * 0.88);
      sun.current.color.copy(white).lerp(warm, smooth(n, 0.3, 0.7));
    }
    if (hemi.current) hemi.current.intensity = lerp(0.45, 0.12, n) + U.uFlash.value * 1.6;
    if (moon.current) moon.current.intensity = 0.55 * smooth(n, 0.65, 1) * (1 - storm * 0.5);
    const glowAmt = Math.max(smooth(n, 0.3, 0.8), storm * 0.45);
    mats.interiors.forEach((mt, i) => { mt.emissiveIntensity = 0.06 + glowAmt * (0.55 + i * 0.18); });
  });
  return (
    <>
      <hemisphereLight ref={hemi} args={["#cfe3f5", "#b79a78", 1]} />
      <directionalLight ref={sun} castShadow position={[40, 50, 30]} shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.05}
        shadow-camera-left={-46} shadow-camera-right={46} shadow-camera-top={46} shadow-camera-bottom={-46} shadow-camera-far={200} />
      <directionalLight ref={moon} position={[-30, 40, -20]} color="#8fa8ff" />
    </>
  );
}

// ---------- materiales compartidos ----------
function useMaterials() {
  return useMemo(() => {
    const concrete = surf(new THREE.MeshStandardMaterial({ color: "#f3eee5", roughness: 0.6 }), "concrete");
    const teak = surf(new THREE.MeshStandardMaterial({ color: "#a06c44", roughness: 0.55 }), "wood");
    const bronze = new THREE.MeshStandardMaterial({ color: "#8a6a4a", roughness: 0.35, metalness: 0.75 });
    const glass = new THREE.MeshStandardMaterial({ color: "#6d8794", roughness: 0.05, metalness: 0.7, transparent: true, opacity: 0.88, envMapIntensity: 1.6 });
    const rail = new THREE.MeshStandardMaterial({ color: "#cfe3ea", roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
    const wood = surf(new THREE.MeshStandardMaterial({ color: "#a37048", roughness: 0.6 }), "wood");
    const stone = surf(new THREE.MeshStandardMaterial({ color: "#ece5da", roughness: 0.4 }), "concrete", { bump: 0.5 });
    const fabric = surf(new THREE.MeshStandardMaterial({ color: "#d3c1a5", roughness: 0.95 }), "asphalt", { bump: 0.6 });
    const dark = new THREE.MeshStandardMaterial({ color: "#2a2623", roughness: 0.5, metalness: 0.3 });
    const green = surf(new THREE.MeshStandardMaterial({ color: "#527f45", roughness: 0.8 }), "leaf", { bump: 2 });
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffc983").multiplyScalar(3), toneMapped: false });
    const ember = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ff7a3d").multiplyScalar(2.5), toneMapped: false });
    // núcleos interiores cálidos: se ven a través del vidrio y se encienden al atardecer
    const interiors = ["#ffb36b", "#ffc98a", "#f7a35c"].map((c) => new THREE.MeshStandardMaterial({ color: "#3b2d22", roughness: 0.8, emissive: new THREE.Color(c), emissiveIntensity: 0.05 }));
    const marble = surf(new THREE.MeshStandardMaterial({ color: "#d9cbb8", roughness: 0.3, metalness: 0.05 }), "paver", { bump: 0.25 });
    const wall = new THREE.MeshStandardMaterial({ color: "#5a4030", roughness: 0.55 });
    return { interiors, marble, wall, teak, concrete, bronze, glass, rail, wood, stone, fabric, dark, green, glow, ember };
  }, []);
}
type Mats = ReturnType<typeof useMaterials>;
const MatCtx = createContext<Mats | null>(null);
const useMats = () => useContext(MatCtx)!;

// ---------- ventanas iluminadas (instanciadas) ----------
function WindowLights({ n, amenity }: { n: number; amenity: boolean }) {
  const env = useEnv();
  const ref = useRef<THREE.InstancedMesh>(null);
  const panes = useMemo(() => {
    const out: { p: [number, number, number]; r: number; lit: number }[] = [];
    const h = (FH - 0.22) / 2 + 0.22;
    const pushSide = (len: number, fixed: number, axis: "x" | "z", sign: number) => {
      const count = Math.floor(len / 1.4);
      for (let i = 0; i < count; i++) {
        const c = -len / 2 + 0.7 + i * 1.4;
        const p: [number, number, number] = axis === "x" ? [c, h, fixed * sign] : [fixed * sign, h, c];
        const r = axis === "x" ? (sign > 0 ? 0 : Math.PI) : sign > 0 ? Math.PI / 2 : -Math.PI / 2;
        const lit = amenity ? 1 : rand(n * 97 + i * 13 + (axis === "x" ? 1 : 7) * sign);
        if (lit > 0.42) out.push({ p, r, lit });
      }
    };
    pushSide(W - 1.2, D / 2 - 0.35, "x", 1); pushSide(W - 1.2, D / 2 - 0.35, "x", -1);
    pushSide(D - 1.2, W / 2 - 0.35, "z", 1); pushSide(D - 1.2, W / 2 - 0.35, "z", -1);
    return out;
  }, [n, amenity]);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true }), []);
  useEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
    panes.forEach((p, i) => {
      q.setFromEuler(new THREE.Euler(0, p.r, 0));
      m.compose(new THREE.Vector3(...p.p), q, s);
      ref.current!.setMatrixAt(i, m);
      c.set(p.lit > 0.85 ? "#ffe2b8" : "#ffc27a").multiplyScalar(1.6 + p.lit * 1.4);
      ref.current!.setColorAt(i, c);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
  }, [panes]);
  useFrame(() => { mat.opacity = Math.max(smooth(env.night, 0.35, 0.9), smooth(env.cloud, 0.6, 1) * 0.45); mat.visible = mat.opacity > 0.01; });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, panes.length]} material={mat} renderOrder={-1}>
      <planeGeometry args={[1.15, FH - 0.5]} />
    </instancedMesh>
  );
}

const BAL = 0.85; // profundidad del balcón
// baranda de vidrio continua alrededor del balcón (una sola malla)
let _railGeo: THREE.BufferGeometry | null = null;
function railGeo() {
  if (_railGeo) return _railGeo;
  const h = 0.55, y = 0.26 + h / 2, w = W + BAL * 2 - 0.1, d = D + BAL * 2 - 0.1;
  const parts = [
    new THREE.PlaneGeometry(w, h).translate(0, y, d / 2), new THREE.PlaneGeometry(w, h).translate(0, y, -d / 2),
    new THREE.PlaneGeometry(d, h).rotateY(Math.PI / 2).translate(w / 2, y, 0), new THREE.PlaneGeometry(d, h).rotateY(Math.PI / 2).translate(-w / 2, y, 0),
  ];
  return (_railGeo = mergeGeometries(parts)!);
}
function RailRing() {
  const m = useMats();
  return <mesh geometry={railGeo()} material={m.rail} />;
}
// paneles verticales de madera en la fachada (como en las imágenes), instanciados por piso
const PANEL_POS: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  for (const x of [-W / 2 + 1.6, -1.2, 2.6]) { out.push([x, D / 2 + 0.06, 0]); out.push([x, -D / 2 - 0.06, 0]); }
  for (const z of [-D / 2 + 1.6, 1.8]) { out.push([W / 2 + 0.06, z, 1]); out.push([-W / 2 - 0.06, z, 1]); }
  return out;
})();
function Panels() {
  const m = useMats();
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
    PANEL_POS.forEach(([a, b, side], i) => {
      q.setFromEuler(new THREE.Euler(0, side ? Math.PI / 2 : 0, 0));
      const pos = side ? new THREE.Vector3(a, 0.26 + (FH - 0.26) / 2, b) : new THREE.Vector3(a, 0.26 + (FH - 0.26) / 2, b);
      mtx.compose(pos, q, sc); ref.current!.setMatrixAt(i, mtx);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, []);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, PANEL_POS.length]} material={m.teak} castShadow>
      <boxGeometry args={[1.1, FH - 0.26, 0.14]} />
    </instancedMesh>
  );
}

// ---------- mobiliario de áreas comunes ----------
const B = ({ s, p, m, r = 0 }: { s: [number, number, number]; p: [number, number, number]; m: THREE.Material; r?: number }) => (
  <mesh position={p} rotation={[0, r, 0]} material={m} castShadow receiveShadow><boxGeometry args={s} /></mesh>
);
const Cyl = ({ r, h, p, m }: { r: number; h: number; p: [number, number, number]; m: THREE.Material }) => (
  <mesh position={p} material={m} castShadow><cylinderGeometry args={[r, r, h, 14]} /></mesh>
);
function Chairs({ x, z, len, m }: { x: number; z: number; len: number; m: THREE.Material }) {
  const n = Math.floor(len / 0.9);
  return (<>{Array.from({ length: n }, (_, i) => {
    const cx = x - len / 2 + 0.45 + i * 0.9;
    return <group key={i}><B s={[0.45, 0.45, 0.45]} p={[cx, 0.45, z - 1]} m={m} /><B s={[0.45, 0.45, 0.45]} p={[cx, 0.45, z + 1]} m={m} /></group>;
  })}</>);
}
function Pendant({ p }: { p: [number, number, number] }) {
  const m = useMats();
  return <mesh position={p} material={m.glow}><sphereGeometry args={[0.14, 10, 8]} /></mesh>;
}
function Furniture({ id }: { id: UiSpaceId }) {
  const m = useMats();
  const y = 0.22;
  if (id === "kitchen") return (
    <group position={[0, y, 0]}>
      <B s={[9, 0.9, 0.7]} p={[-1.5, 0.45, -4]} m={m.stone} />
      <B s={[3.6, 0.92, 1.2]} p={[-3, 0.46, -1]} m={m.stone} />
      <B s={[5.2, 0.06, 1.5]} p={[3, 0.76, 1.2]} m={m.wood} />
      <B s={[0.1, 0.72, 0.1]} p={[0.6, 0.36, 1.2]} m={m.dark} /><B s={[0.1, 0.72, 0.1]} p={[5.4, 0.36, 1.2]} m={m.dark} />
      <Chairs x={3} z={1.2} len={5} m={m.fabric} />
      {[1, 2.4, 3.8, 5.2].map((x) => <Pendant key={x} p={[x, 1.25, 1.2]} />)}
      <B s={[2.6, 0.04, 2]} p={[-3, 0.02, 2.6]} m={m.fabric} />
    </group>
  );
  if (id === "lounge") return (
    <group position={[0, y, 0]}>
      <B s={[5, 1.05, 0.8]} p={[-3.5, 0.52, -3.6]} m={m.wood} /><B s={[0.8, 1.05, 3]} p={[-6.2, 0.52, -1.9]} m={m.wood} />
      {[-5, -4, -3, -2].map((x) => <Cyl key={x} r={0.2} h={0.75} p={[x, 0.37, -2.7]} m={m.bronze} />)}
      <RoundedBox args={[3.2, 0.6, 1]} radius={0.2} position={[2.5, 0.3, 0.2]} material={m.fabric} castShadow />
      <RoundedBox args={[3.2, 0.6, 1]} radius={0.2} position={[2.5, 0.3, 3.4]} material={m.fabric} castShadow />
      <RoundedBox args={[1, 0.6, 2.2]} radius={0.2} position={[0.4, 0.3, 1.8]} material={m.fabric} castShadow />
      <Cyl r={0.7} h={0.4} p={[2.5, 0.2, 1.8]} m={m.stone} />
      <B s={[5, 0.03, 4.2]} p={[2.3, 0.015, 1.8]} m={m.dark} />
      {[-5, -3.5, -2].map((x) => <Pendant key={x} p={[x, 1.25, -3.6]} />)}
    </group>
  );
  if (id === "quincho") return (
    <group position={[0, y, 0]}>
      {[-5.5, -2.5].map((x) => (
        <group key={x}><B s={[2, 0.95, 0.8]} p={[x, 0.47, -4]} m={m.dark} /><B s={[1.6, 0.04, 0.5]} p={[x, 0.97, -4]} m={m.ember} /></group>
      ))}
      {[0.2, 3].map((z) => (
        <group key={z}><B s={[4.4, 0.06, 1.2]} p={[-3.8, 0.76, z]} m={m.wood} /><Chairs x={-3.8} z={z} len={4.2} m={m.wood} /></group>
      ))}
      {[-5.5, -4, -2.5].map((x) => <Pendant key={x} p={[x, 1.25, 1.6]} />)}
    </group>
  );
  if (id === "bar") return (
    <group position={[0, y, 0]}>
      <B s={[4.6, 1.1, 0.9]} p={[3.8, 0.55, -3.6]} m={m.stone} />
      <B s={[4.6, 1.6, 0.3]} p={[3.8, 0.8, -4.6]} m={m.wood} />
      {[2, 3.2, 4.4, 5.6].map((x) => <Cyl key={x} r={0.2} h={0.8} p={[x, 0.4, -2.7]} m={m.bronze} />)}
      {[[2.5, 0.8], [5, 0.8], [2.5, 3], [5, 3]].map(([x, z]) => (
        <group key={`${x}${z}`}><Cyl r={0.5} h={0.05} p={[x, 1.05, z]} m={m.stone} /><Cyl r={0.06} h={1.05} p={[x, 0.52, z]} m={m.dark} /></group>
      ))}
      {[2.5, 3.8, 5].map((x) => <Pendant key={x} p={[x, 1.3, -3.6]} />)}
    </group>
  );
  return null;
}

// ---------- un piso ----------
function Floor({ n, selected, onPick }: { n: number; selected: UiSpaceId | null; onPick: (id: UiSpaceId) => void }) {
  const m = useMats();
  const env = useEnv();
  const g = useRef<THREE.Group>(null);
  const sel = UI_SPACES.find((s) => s.id === selected);
  const selFloor = sel && sel.floor >= 1 && sel.floor <= FLOORS ? sel.floor : null;
  const amen = AMENITY[n];
  const glass = useMemo(() => m.glass.clone(), [m.glass]);
  const fade = useMemo(() => ({ v: 1 }), []);
  useFrame((_, dt) => {
    if (!g.current) return;
    const lift = selFloor && n > selFloor ? 38 + (n - selFloor) * 0.6 : 0;
    const y0 = g.current.position.y;
    g.current.position.y = damp(y0, floorY(n) + lift, 3.5, dt);
    if (Math.abs(g.current.position.y - y0) > 1e-3) env.dirty = true;
    const isSel = selFloor === n;
    fade.v = damp(fade.v, isSel ? 0.08 : selFloor && n > selFloor ? 0.15 : env.lite ? lerp(0.82, 0.4, smooth(env.night, 0.35, 0.8)) : 0.82, 3, dt);
    glass.opacity = fade.v;
    glass.envMapIntensity = lerp(1.7, 1, env.night);
  });
  return (
    <group ref={g} position={[0, floorY(n), 0]}>
      {/* losa blanca que sale como balcón por los cuatro lados */}
      <RoundedBox args={[W + BAL * 2, 0.26, D + BAL * 2]} radius={0.08} smoothness={2} position={[0, 0.13, 0]} material={m.concrete} castShadow receiveShadow />
      <mesh position={[0, 0.26 + (FH - 0.26) / 2, 0]} material={glass}><boxGeometry args={[W, FH - 0.26, D]} /></mesh>
      <RailRing />
      {selFloor !== n && <Panels />}
      {!amen && <mesh position={[0, 0.22 + (FH - 0.22) / 2, 0]} material={m.interiors[n % 3]}><boxGeometry args={[W - 0.9, FH - 0.3, D - 0.9]} /></mesh>}
      {selFloor !== n && <WindowLights n={n} amenity={!!amen} />}
      {amen?.map((id) => <Furniture key={id} id={id} />)}
      {amen && <B s={[W - 0.4, 0.02, D - 0.4]} p={[0, 0.235, 0]} m={m.marble} />}
      {amen && <Partitions split={amen.length > 1} />}
      {amen?.map((id) => <Hotspot key={id} id={id} onPick={onPick} active={selected === id} hidden={!!selected} />)}
    </group>
  );
}

// muros interiores bajos de madera que ordenan la planta (como un plano, pero en 3D)
function Partitions({ split }: { split: boolean }) {
  const m = useMats();
  return (
    <group position={[0, 0.22, 0]}>
      {split && <B s={[0.12, 1.25, D - 3.2]} p={[0, 0.62, -1.4]} m={m.wall} />}
      <B s={[2.4, 1.3, 1.6]} p={[split ? 0 : -W / 2 + 1.6, 0.65, -D / 2 + 1.1]} m={m.concrete} />
    </group>
  );
}

// una sola luz cálida que viaja al piso elegido (siempre montada: cambiar el número de luces recompila shaders)
function SelectedLight({ selected }: { selected: UiSpaceId | null }) {
  const ref = useRef<THREE.PointLight>(null);
  const sel = UI_SPACES.find((s) => s.id === selected);
  const f = sel && sel.floor >= 1 && sel.floor <= FLOORS ? sel.floor : null;
  useFrame((_, dt) => {
    const l = ref.current; if (!l) return;
    if (f) l.position.set(selected === "bar" ? 3.5 : selected === "quincho" ? -3.5 : 0, floorY(f) + 3.2, 1);
    l.intensity = damp(l.intensity, f ? 60 : 0, 3, dt);
  });
  return <pointLight ref={ref} color="#ffc98f" intensity={0} distance={16} decay={2} />;
}

// ---------- marcador clicable ----------
function Hotspot({ id, onPick, active, hidden }: { id: UiSpaceId; onPick: (id: UiSpaceId) => void; active: boolean; hidden?: boolean }) {
  // El Html se mantiene montado y solo se oculta: desmontarlo durante un render de React rompía el DOM.
  const s = UI_SPACES.find((x) => x.id === id)!;
  const pos: Record<string, [number, number, number]> = {
    kitchen: [W / 2 + 0.3, 0.8, D / 2], lounge: [-W / 2 - 0.3, 0.8, D / 2], quincho: [-W / 2 - 0.3, 0.8, D / 2],
    bar: [W / 2 + 0.3, 0.8, D / 2], terraza: [0, 2.2, D / 2], piscina: [0, 0.8, 0],
  };
  const left = pos[id][0] < 0;
  return (
    <Html position={pos[id]} center={false} zIndexRange={[20, 0]} style={{ pointerEvents: "none", visibility: hidden ? "hidden" : "visible" }}>
      <button type="button" onClick={() => onPick(id)} className={`hs ${left ? "hs-l" : "hs-r"} ${active ? "on" : ""}`} aria-label={`${s.name}, piso ${s.floor}`}>
        <span className="hs-n">{s.n}</span><span className="hs-t">{s.name}</span>
      </button>
    </Html>
  );
}

// ---------- azotea, lobby, piscina, entorno ----------
function Roof({ selected, onPick }: { selected: UiSpaceId | null; onPick: (id: UiSpaceId) => void }) {
  const m = useMats();
  const env = useEnv();
  const g = useRef<THREE.Group>(null);
  const sel = UI_SPACES.find((s) => s.id === selected);
  const selFloor = sel && sel.floor >= 1 && sel.floor <= FLOORS ? sel.floor : null;
  useFrame((_, dt) => {
    if (!g.current) return;
    const y0 = g.current.position.y;
    g.current.position.y = damp(y0, ROOF + (selFloor ? 38 + (FLOORS + 1 - selFloor) * 0.6 : 0), 3.5, dt);
    if (Math.abs(g.current.position.y - y0) > 1e-3) env.dirty = true;
  });
  return (
    <group ref={g} position={[0, ROOF, 0]}>
      <RoundedBox args={[W + 0.7, 0.3, D + 0.7]} radius={0.1} position={[0, 0.15, 0]} material={m.concrete} castShadow receiveShadow />
      <mesh position={[0, 0.75, 0]}><boxGeometry args={[W + 0.6, 0.9, D + 0.6]} /><meshPhysicalMaterial color="#d9ecf5" transparent opacity={0.16} roughness={0.05} side={THREE.DoubleSide} /></mesh>
      {/* pérgola */}
      <group position={[-2, 0.3, 0]}>
        {[-3, 3].flatMap((x) => [-2.5, 2.5].map((z) => <B key={`${x}${z}`} s={[0.15, 2.4, 0.15]} p={[x, 1.2, z]} m={m.bronze} />))}
        {Array.from({ length: 9 }, (_, i) => <B key={i} s={[0.1, 0.12, 5.4]} p={[-3.2 + i * 0.8, 2.45, 0]} m={m.wood} />)}
        {Array.from({ length: 10 }, (_, i) => <Pendant key={i} p={[-3 + i * 0.66, 2.1 - Math.sin((i / 9) * Math.PI) * 0.25, 0]} />)}
        <B s={[4.2, 0.06, 1.2]} p={[0, 0.76, 0]} m={m.wood} />
        <Chairs x={0} z={0} len={4} m={m.fabric} />
      </group>
      {[[4, -3], [5.5, -3], [4, 3], [5.5, 3]].map(([x, z]) => <B key={`${x}${z}`} s={[1, 0.35, 2]} p={[x, 0.48, z]} m={m.fabric} />)}
      {[[-6.3, -4.3], [6.3, -4.3], [-6.3, 4.3], [6.3, 4.3]].map(([x, z]) => (
        <group key={`${x}${z}`}><B s={[0.9, 0.6, 0.9]} p={[x, 0.6, z]} m={m.concrete} /><mesh position={[x, 1.25, z]} material={m.green} castShadow><sphereGeometry args={[0.6, 16, 12]} /></mesh></group>
      ))}
      <Hotspot id="terraza" onPick={onPick} active={selected === "terraza"} hidden={!!selected} />
    </group>
  );
}

function Lobby() {
  const m = useMats();
  const env = useEnv();
  const warm = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffc382").multiplyScalar(0.95), toneMapped: false, transparent: true }), []);
  useFrame(() => { warm.opacity = lerp(0.25, 1, env.night); });
  return (
    <group>
      <RoundedBox args={[W + 3, LOBBY, D + 2]} radius={0.3} position={[0, LOBBY / 2, 0]} material={m.concrete} castShadow receiveShadow />
      <mesh position={[0, LOBBY / 2 - 0.2, D / 2 + 1.01]} material={warm}><planeGeometry args={[W - 1, LOBBY - 1]} /></mesh>
      {/* carpintería, puerta y mesón que dan escala al vidrio del lobby */}
      {Array.from({ length: 10 }, (_, i) => <B key={i} s={[0.09, LOBBY - 1, 0.1]} p={[-6.5 + i * (13 / 9), LOBBY / 2 - 0.2, D / 2 + 1.06]} m={m.dark} />)}
      <B s={[W - 1, 0.09, 0.1]} p={[0, LOBBY - 1.1, D / 2 + 1.06]} m={m.dark} />
      <B s={[2.6, 0.85, 0.05]} p={[3.6, 0.72, D / 2 + 1.03]} m={m.wood} />
      <B s={[6, 0.15, 3]} p={[0, LOBBY - 0.4, D / 2 + 2.4]} m={m.bronze} />
      <B s={[0.12, LOBBY - 0.4, 0.12]} p={[-2.8, (LOBBY - 0.4) / 2, D / 2 + 3.7]} m={m.bronze} />
      <B s={[0.12, LOBBY - 0.4, 0.12]} p={[2.8, (LOBBY - 0.4) / 2, D / 2 + 3.7]} m={m.bronze} />
    </group>
  );
}

function Pool({ selected, onPick }: { selected: UiSpaceId | null; onPick: (id: UiSpaceId) => void }) {
  const m = useMats();
  const env = useEnv();
  // agua con baldosas, cáusticas que se mueven y ondas de lluvia; de noche se ilumina desde adentro
  const water = useMemo(() => {
    const w = new THREE.MeshStandardMaterial({ color: "#2fb0c4", roughness: 0.06, metalness: 0.1, emissive: new THREE.Color("#22b4d2"), emissiveIntensity: 0 });
    w.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP;").replace("#include <project_vertex>", "#include <project_vertex>\nvWP = (modelMatrix*vec4(transformed,1.)).xyz;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP; uniform sampler2D uNoise; uniform float uTime, uRain;")
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          vec2 pw = vWP.xz; float t1 = uTime*.05;
          vec2 dn = vec2(texture2D(uNoise,pw*.09+t1).r-texture2D(uNoise,pw*.09+t1+.02).r, texture2D(uNoise,pw*.09-t1).b-texture2D(uNoise,pw*.09-t1+.02).b)*(1.+uRain*2.5);
          normal = normalize(normal + mat3(viewMatrix)*vec3(dn.x,0.,dn.y)*.9);
          vec2 pt = (pw + dn*1.6)/.5, ft = abs(fract(pt)-.5); float grid = smoothstep(.44,.49,max(ft.x,ft.y));
          float ca = 1.-abs(texture2D(uNoise,pw*.11+t1).r-texture2D(uNoise,pw*.13-t1*1.2).r)*7.; ca = pow(max(ca,0.),3.);
          float tone = .72 + .5*ca - .16*grid; diffuseColor.rgb *= tone; totalEmissiveRadiance *= tone;`);
    };
    return w;
  }, []);
  useFrame(() => { water.emissiveIntensity = lerp(0.12, 0.85, smooth(env.night, 0.5, 0.9)); });
  return (
    <group position={[16, 0, 8]}>
      <B s={[12, 0.3, 9]} p={[0, 0.15, 0]} m={m.stone} />
      <RoundedBox args={[9, 0.1, 4.5]} radius={0.05} position={[0, 0.31, -0.6]} material={water} />
      {[-3, -1.5, 0, 1.5, 3].map((x) => <B key={x} s={[0.8, 0.25, 1.9]} p={[x, 0.42, 3.1]} m={m.fabric} />)}
      <Html position={[5.5, 1.2, -4]} zIndexRange={[20, 0]} style={{ pointerEvents: "none", visibility: !selected ? "visible" : "hidden" }}>
        <button type="button" onClick={() => onPick("piscina")} className={`hs hs-r ${selected === "piscina" ? "on" : ""}`} aria-label="Piscina, uso libre">
          <span className="hs-n">06</span><span className="hs-t">Piscina</span>
        </button>
      </Html>
    </group>
  );
}

function Ground() {
  const { sand, land, lawn, plaza, asphalt, walk, path } = useMemo(() => {
    const m = (color: string, kind: Parameters<typeof surf>[1], bump = 1) => surf(new THREE.MeshStandardMaterial({ color, roughness: 0.95 }), kind, { ground: true, bump });
    return { sand: m("#e2c79c", "sand"), land: m("#7f8a5c", "grass", 0.6), lawn: m("#6f9a4c", "grass"), plaza: m("#ddd2c1", "paver"), asphalt: m("#57565a", "asphalt"), walk: m("#d3bfa3", "paver"), path: m("#cdb99d", "paver") };
  }, []);
  const flat = { rotation: [-Math.PI / 2, 0, 0] as [number, number, number], receiveShadow: true };
  return (
    <>
      {/* ciudad/terreno detrás, arena, costanera y calle frente al mar */}
      <mesh {...flat} position={[0, -0.02, 296]} material={land}><planeGeometry args={[2400, 650]} /></mesh>
      <mesh {...flat} position={[0, -0.03, -56]} material={sand}><planeGeometry args={[2400, 50]} /></mesh>
      <mesh {...flat} position={[0, 0.0, -27]} material={asphalt}><planeGeometry args={[2400, 7]} /></mesh>
      <mesh {...flat} position={[0, 0.02, -32.5]} material={walk}><planeGeometry args={[2400, 4]} /></mesh>
      <mesh {...flat} position={[0, 0.03, -27]}><planeGeometry args={[2400, 0.15]} /><meshBasicMaterial color="#e8e2d2" /></mesh>
      <Ocean />
      {/* jardín y plaza alrededor de la torre */}
      <mesh {...flat} position={[4, 0.012, 6]} material={lawn}><planeGeometry args={[64, 44]} /></mesh>
      <mesh {...flat} position={[0, 0.03, 0]} material={plaza}><circleGeometry args={[13, 64]} /></mesh>
      <mesh {...flat} position={[0, 0.02, 22]} material={path}><planeGeometry args={[7, 26]} /></mesh>
    </>
  );
}

// ---------- cámara ----------
const VIEWS: Record<string, [number, number, number, number, number, number]> = {
  hero: [44, 20, 60, 0, 13, 0],
  terraza: [16, ROOF + 9, 20, 0, ROOF + 0.5, 0],
  piscina: [30, 9, 28, 16, 0, 8],
};
function viewFor(id: UiSpaceId | null) {
  if (!id) { // en pantallas verticales la cámara se aleja para que la torre entre completa
    const [x, y, z, ...to] = VIEWS.hero, far = window.innerWidth < window.innerHeight ? 1.45 : 1;
    return [x * far, y * far, z * far, ...to] as [number, number, number, number, number, number];
  }
  if (VIEWS[id]) return VIEWS[id];
  const f = UI_SPACES.find((s) => s.id === id)!.floor, y = floorY(f);
  const x = id === "bar" ? 5 : id === "quincho" ? -5 : 0;
  // vista cenital oblicua, con el piso corrido a la derecha para dejar espacio a la ficha
  return [x * 0.5 + 4, y + 30, 21, x * 0.5 - 5, y, 0] as [number, number, number, number, number, number];
}
function CameraRig({ selected, intro }: { selected: UiSpaceId | null; intro: boolean }) {
  const ref = useRef<CameraControls>(null);
  const idle = useRef(0), sway = useRef(0);
  const reduced = useMemo(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    if (intro) { c.setLookAt(80, 5, 110, 0, 10, 0, false); }
    const t = setTimeout(() => c.setLookAt(...viewFor(selected), true), intro ? 250 : 0);
    return () => clearTimeout(t);
  }, [selected, intro]);
  useFrame((_, dt) => {
    const c = ref.current; if (!c) return;
    idle.current += dt;
    c.getTarget(FOCUS);
    // paseo lento de ida y vuelta: el mar y el faro nunca salen de cuadro
    if (!selected && idle.current > 4 && !reduced) {
      sway.current += Math.min(dt, 0.05);
      c.rotate(Math.cos(sway.current * 0.12) * Math.min(dt, 0.05) * 0.045, 0, false);
    }
  });
  return (
    <CameraControls ref={ref} makeDefault minDistance={8} maxDistance={140} maxPolarAngle={Math.PI / 2.05}
      smoothTime={0.55} draggingSmoothTime={0.05} azimuthRotateSpeed={1.4} polarRotateSpeed={1.2} dollySpeed={1.2}
      onStart={() => { idle.current = 0; }} />
  );
}

// ---------- escena ----------
// Mide los primeros segundos; si el equipo no llega a ~30 cuadros/s pasa UNA vez a modo liviano
// (menos resolución, sin postproceso); si anda justo, solo quita el desenfoque de fondo. Nunca vuelve atrás, para no recrear buffers en bucle.
function FpsProbe({ onResult }: { onResult: (fps: number) => void }) {
  const st = useRef({ t: 0, n: 0, done: false });
  useFrame((_, dt) => {
    const s = st.current; if (s.done) return;
    s.t += Math.min(dt, 0.5);
    if (s.t < 2.5) return;
    s.n++;
    if (s.t >= 5.5) { s.done = true; onResult(s.n / (s.t - 2.5)); }
  });
  return null;
}

// Las sombras solo se recalculan cuando algo se mueve (sol, pisos), no en cada cuadro.
function ShadowGate() {
  const env = useEnv();
  const { gl } = useThree();
  useEffect(() => { gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true; }, [gl]);
  useFrame(() => { if (env.dirty) { gl.shadowMap.needsUpdate = true; env.dirty = false; } });
  return null;
}

export default function Tower3D({ t, weather, selected, onPick }: { t: number; weather: Weather; selected: UiSpaceId | null; onPick: (id: UiSpaceId) => void }) {
  const env = useMemo(() => makeEnv(t, weather), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Resolución fija según el tamaño de pantalla: tope de ~1,8 MP de píxeles renderizados.
  // (Cambiarla en caliente recrea los buffers de postproceso: eso causaba tirones y pantallas negras.)
  const [tier, setTier] = useState<0 | 1 | 2>(0); // 0 completo, 1 sin desenfoque, 2 liviano
  const lite = tier === 2;
  // sin postproceso la luz se recorta a 1: el vidrio se aclara de noche para que las ventanas se sigan viendo
  useEffect(() => { env.lite = lite; }, [env, lite]);
  const [baseDpr] = useState(() => {
    if (typeof window === "undefined") return 1;
    const px = window.innerWidth * window.innerHeight;
    return Math.max(0.6, Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(1.8e6 / px)));
  });
  // Si el navegador pierde el contexto WebGL (GPU ocupada, pestaña en segundo plano), se recrea la escena.
  const dpr = lite ? Math.max(0.5, baseDpr * 0.7) : baseDpr;
  const [gen, setGen] = useState(0);
  const dbg = typeof window === "undefined" ? "" : new URLSearchParams(location.search).get("dbg") ?? "";
  const intro = useRef(true);
  useEffect(() => { intro.current = false; }, []);
  return (
    <Canvas key={gen} shadows={!dbg.includes("nosh")} dpr={dbg.includes("lowdpr") ? 0.5 : dpr}
      onCreated={({ gl }) => {
        const c = gl.domElement;
        c.addEventListener("webglcontextlost", (e) => { e.preventDefault(); }, { once: true });
        c.addEventListener("webglcontextrestored", () => setGen((g) => g + 1), { once: true });
        (window as unknown as { __gl?: THREE.WebGLRenderer }).__gl = gl;
      }}
      gl={{ antialias: false, powerPreference: "high-performance", stencil: false, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.1 }}
      camera={{ position: [80, 5, 110], fov: 30, near: 0.5, far: 4000 }}>
      <ShadowGate />
      {!dbg.includes("hq") && <FpsProbe onResult={(fps) => { if (fps < 30) setTier(2); else if (fps < 48) setTier(1); }} />}
      <fog attach="fog" args={["#cfdce6", 140, 950]} />
      <EnvCtx.Provider value={env}>
        <MatProvider>
          <EnvDriver t={t} weather={weather} sheltered={!!selected && selected !== "piscina"} />
          {!dbg.includes("nosky") && <SkyDome />}
          <Lights />
          <Ground />
          <Lobby />
          {!dbg.includes("nofloor") && Array.from({ length: FLOORS }, (_, i) => <Floor key={i + 1} n={i + 1} selected={selected} onPick={onPick} />)}
          <Roof selected={selected} onPick={onPick} />
          <Pool selected={selected} onPick={onPick} />
          {!dbg.includes("nobg") && <Backdrop />}
          <Rain lite={tier > 0} />
          <SelectedLight selected={selected} />
          <CameraRig selected={selected} intro={intro.current} />
          {!lite && !dbg.includes("nofx") && <EffectComposer multisampling={dpr < 1.3 ? 2 : 0}>
            {tier === 0 ? <DepthOfField target={FOCUS} worldFocusRange={90} bokehScale={2} resolutionScale={0.5} /> : <></>}
            <Bloom mipmapBlur intensity={0.75} luminanceThreshold={1} luminanceSmoothing={0.2} levels={6} resolutionScale={0.5} />
            <HueSaturation saturation={0.08} />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            <Vignette offset={0.25} darkness={0.55} />
            <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.1} />
          </EffectComposer>}
        </MatProvider>
      </EnvCtx.Provider>
    </Canvas>
  );
}
function MatProvider({ children }: { children: ReactNode }) {
  const m = useMaterials();
  return <MatCtx.Provider value={m}>{children}</MatCtx.Provider>;
}
