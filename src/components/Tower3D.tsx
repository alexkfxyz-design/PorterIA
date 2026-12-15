"use client";
// Torre 3D del Edificio Playa Serena: ciclo día/noche, pisos que se levantan para mostrar
// cada área común y cámara cinematográfica. Todo es geometría procedural (sin modelos externos).
import { CameraControls, Environment, Html, Lightformer, RoundedBox, Stars } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { UI_SPACES, type UiSpaceId } from "@/lib/spaces-ui";

// ---------- medidas ----------
const W = 14, D = 10, FH = 1.6, LOBBY = 3.2, FLOORS = 13;
const floorY = (n: number) => (n <= 0 ? 0 : LOBBY + (n - 1) * FH);
const ROOF = floorY(FLOORS + 1);
const AMENITY: Record<number, UiSpaceId[]> = { 9: ["kitchen"], 10: ["lounge"], 13: ["quincho", "bar"] };

// ---------- estado compartido por cuadro (sin re-render) ----------
type Env = { night: number; target: number; sun: THREE.Vector3; dirty: boolean };
const EnvCtx = createContext<Env>({ night: 0.6, target: 0.6, sun: new THREE.Vector3(), dirty: true });
const useEnv = () => useContext(EnvCtx);
const lerp = THREE.MathUtils.lerp;
const damp = THREE.MathUtils.damp;

function EnvDriver({ t }: { t: number }) {
  const env = useEnv();
  const { scene } = useThree();
  const fogDay = useMemo(() => new THREE.Color("#cfdce6"), []), fogDusk = useMemo(() => new THREE.Color("#e2b79c"), []), fogNight = useMemo(() => new THREE.Color("#0f1726"), []);
  useEffect(() => { env.target = t; }, [t, env]);
  useFrame((_, dt) => {
    const prev = env.night;
    env.night = damp(env.night, env.target, 2.5, dt);
    if (Math.abs(env.night - prev) > 1e-4) env.dirty = true;
    const n = env.night;
    const elev = lerp(0.62, -0.14, n); // altura del sol en radianes
    const az = lerp(-0.9, -1.35, n);
    env.sun.set(Math.cos(elev) * Math.sin(az), Math.sin(elev), Math.cos(elev) * Math.cos(az)).multiplyScalar(100);
    if (scene.fog instanceof THREE.Fog) {
      const c = scene.fog.color;
      if (n < 0.7) c.copy(fogDay).lerp(fogDusk, THREE.MathUtils.smoothstep(n, 0.35, 0.7));
      else c.copy(fogDusk).lerp(fogNight, THREE.MathUtils.smoothstep(n, 0.7, 0.97));
    }
  });
  return null;
}

function Lights() {
  const env = useEnv();
  const mats = useMats();
  const sun = useRef<THREE.DirectionalLight>(null), hemi = useRef<THREE.HemisphereLight>(null), moon = useRef<THREE.DirectionalLight>(null);
  const warm = useMemo(() => new THREE.Color("#ffd2a1"), []), white = useMemo(() => new THREE.Color("#fff6ea"), []);
  useFrame(() => {
    const n = env.night;
    if (sun.current) {
      sun.current.position.copy(env.sun).multiplyScalar(0.6);
      sun.current.intensity = Math.max(0, lerp(3.2, -0.6, n));
      sun.current.color.copy(white).lerp(warm, Math.min(1, n * 1.6));
    }
    if (hemi.current) hemi.current.intensity = lerp(1.25, 0.18, n);
    if (moon.current) moon.current.intensity = lerp(0, 0.5, THREE.MathUtils.smoothstep(n, 0.6, 1));
    const glowAmt = THREE.MathUtils.smoothstep(n, 0.3, 0.8);
    mats.interiors.forEach((mt, i) => { mt.emissiveIntensity = 0.06 + glowAmt * (0.55 + i * 0.18); });
  });
  return (
    <>
      <hemisphereLight ref={hemi} args={["#cfe3f5", "#b79a78", 1]} />
      <directionalLight ref={sun} castShadow position={[40, 50, 30]} shadow-mapSize={[1024, 1024]} shadow-bias={-0.0004}
        shadow-camera-left={-40} shadow-camera-right={40} shadow-camera-top={40} shadow-camera-bottom={-40} shadow-camera-far={200} />
      <directionalLight ref={moon} position={[-30, 40, -20]} color="#8fa8ff" />
    </>
  );
}

// Cielo en degradado (barato: un solo cálculo por píxel) con halo del sol; reemplaza el Sky atmosférico.
const SKY_VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FRAG = `uniform vec3 top; uniform vec3 horizon; uniform vec3 glow; uniform vec3 sunDir; uniform float glowAmt;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.2, 1.0);
  vec3 col = mix(horizon, top, pow(smoothstep(-0.02, 0.55, h), 0.75));
  float s = max(dot(d, normalize(sunDir)), 0.0);
  col += glow * (pow(s, 12.0) * 0.55 + pow(s, 400.0) * 2.0) * glowAmt;
  col = mix(col, horizon, smoothstep(0.0, -0.2, h));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
function SkyDome() {
  const env = useEnv();
  const stars = useRef<THREE.Points>(null);
  const k = useMemo(() => ({
    topDay: new THREE.Color("#4f8fd0"), topDusk: new THREE.Color("#3e4f80"), topNight: new THREE.Color("#040915"),
    horDay: new THREE.Color("#d9e8f1"), horDusk: new THREE.Color("#f0b088"), horNight: new THREE.Color("#141d33"),
    glowDay: new THREE.Color("#fff4dc"), glowDusk: new THREE.Color("#ff9a55"),
  }), []);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, glowAmt: { value: 1 } },
  }), []);
  useFrame(() => {
    const n = env.night, u = mat.uniforms;
    const a = THREE.MathUtils.smoothstep(n, 0.35, 0.7), b = THREE.MathUtils.smoothstep(n, 0.7, 0.97);
    (u.top.value as THREE.Color).copy(k.topDay).lerp(k.topDusk, a).lerp(k.topNight, b);
    (u.horizon.value as THREE.Color).copy(k.horDay).lerp(k.horDusk, a).lerp(k.horNight, b);
    (u.glow.value as THREE.Color).copy(k.glowDay).lerp(k.glowDusk, a);
    (u.sunDir.value as THREE.Vector3).copy(env.sun);
    u.glowAmt.value = 1 - b;
    if (stars.current) {
      const m = stars.current.material as THREE.PointsMaterial;
      m.transparent = true;
      m.opacity = THREE.MathUtils.smoothstep(n, 0.7, 1);
      stars.current.visible = m.opacity > 0.01;
    }
  });
  return (
    <>
      <mesh material={mat} renderOrder={-1} frustumCulled={false}><sphereGeometry args={[1500, 32, 16]} /></mesh>
      <Stars ref={stars as never} radius={300} depth={60} count={1500} factor={4} fade speed={0.4} />
    </>
  );
}

// ---------- materiales compartidos ----------
function useMaterials() {
  return useMemo(() => {
    const concrete = new THREE.MeshStandardMaterial({ color: "#f5f2ec", roughness: 0.55 });
    const teak = new THREE.MeshStandardMaterial({ color: "#8d5f3d", roughness: 0.55 });
    const bronze = new THREE.MeshStandardMaterial({ color: "#8a6a4a", roughness: 0.35, metalness: 0.75 });
    const glass = new THREE.MeshStandardMaterial({ color: "#6d8794", roughness: 0.05, metalness: 0.7, transparent: true, opacity: 0.88, envMapIntensity: 2 });
    const rail = new THREE.MeshStandardMaterial({ color: "#cfe3ea", roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
    const wood = new THREE.MeshStandardMaterial({ color: "#8b5e3c", roughness: 0.6 });
    const stone = new THREE.MeshStandardMaterial({ color: "#f2ede6", roughness: 0.35 });
    const fabric = new THREE.MeshStandardMaterial({ color: "#c9b79c", roughness: 0.95 });
    const dark = new THREE.MeshStandardMaterial({ color: "#2a2623", roughness: 0.5, metalness: 0.3 });
    const green = new THREE.MeshStandardMaterial({ color: "#3d6b4a", roughness: 0.8 });
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffc983").multiplyScalar(3), toneMapped: false });
    const ember = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ff7a3d").multiplyScalar(2.5), toneMapped: false });
    // núcleos interiores cálidos: se ven a través del vidrio y se encienden al atardecer
    const interiors = ["#ffb36b", "#ffc98a", "#f7a35c"].map((c) => new THREE.MeshStandardMaterial({ color: "#3b2d22", roughness: 0.8, emissive: new THREE.Color(c), emissiveIntensity: 0.05 }));
    const marble = new THREE.MeshStandardMaterial({ color: "#efe8de", roughness: 0.25, metalness: 0.05 });
    const wall = new THREE.MeshStandardMaterial({ color: "#5a4030", roughness: 0.55 });
    return { interiors, marble, wall, teak, concrete, bronze, glass, rail, wood, stone, fabric, dark, green, glow, ember };
  }, []);
}
type Mats = ReturnType<typeof useMaterials>;
const MatCtx = createContext<Mats | null>(null);
const useMats = () => useContext(MatCtx)!;

// ---------- ventanas iluminadas (instanciadas) ----------
function rand(seed: number) { const x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x); }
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
  useFrame(() => { mat.opacity = THREE.MathUtils.smoothstep(env.night, 0.35, 0.9); mat.visible = mat.opacity > 0.01; });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, panes.length]} material={mat}>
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

// ---------- aletas verticales de bronce ----------
function Fins() {
  const m = useMats();
  const ref = useRef<THREE.InstancedMesh>(null);
  const pos = useMemo(() => {
    const out: [number, number][] = [];
    for (let x = -W / 2 + 0.7; x <= W / 2 - 0.6; x += 1.4) { out.push([x, D / 2 + 0.05]); out.push([x, -D / 2 - 0.05]); }
    for (let z = -D / 2 + 0.7; z <= D / 2 - 0.6; z += 1.4) { out.push([W / 2 + 0.05, z]); out.push([-W / 2 - 0.05, z]); }
    return out;
  }, []);
  useEffect(() => {
    const mtx = new THREE.Matrix4();
    pos.forEach(([x, z], i) => { mtx.makeTranslation(x, (FH - 0.22) / 2 + 0.22, z); ref.current!.setMatrixAt(i, mtx); });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [pos]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, pos.length]} material={m.bronze} castShadow>
      <boxGeometry args={[0.08, FH - 0.22, 0.08]} />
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
    fade.v = damp(fade.v, isSel ? 0.08 : selFloor && n > selFloor ? 0.15 : 0.82, 3, dt);
    glass.opacity = fade.v;
    glass.envMapIntensity = lerp(1.6, 0.35, env.night);
  });
  return (
    <group ref={g} position={[0, floorY(n), 0]}>
      {/* losa blanca que sale como balcón por los cuatro lados */}
      <RoundedBox args={[W + BAL * 2, 0.26, D + BAL * 2]} radius={0.08} smoothness={2} position={[0, 0.13, 0]} material={m.concrete} castShadow receiveShadow />
      <mesh position={[0, 0.26 + (FH - 0.26) / 2, 0]} material={glass}><boxGeometry args={[W, FH - 0.26, D]} /></mesh>
      <RailRing />
      {selFloor !== n && <Panels />}
      {!amen && <mesh position={[0, 0.22 + (FH - 0.22) / 2, 0]} material={m.interiors[n % 3]}><boxGeometry args={[W - 0.9, FH - 0.3, D - 0.9]} /></mesh>}
      <WindowLights n={n} amenity={!!amen} />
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
  const warm = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffd9a8").multiplyScalar(1.6), toneMapped: false, transparent: true }), []);
  useFrame(() => { warm.opacity = lerp(0.25, 1, env.night); });
  return (
    <group>
      <RoundedBox args={[W + 3, LOBBY, D + 2]} radius={0.3} position={[0, LOBBY / 2, 0]} material={m.concrete} castShadow receiveShadow />
      <mesh position={[0, LOBBY / 2 - 0.2, D / 2 + 1.01]} material={warm}><planeGeometry args={[W - 1, LOBBY - 1]} /></mesh>
      <B s={[6, 0.15, 3]} p={[0, LOBBY - 0.4, D / 2 + 2.4]} m={m.bronze} />
      <B s={[0.12, LOBBY - 0.4, 0.12]} p={[-2.8, (LOBBY - 0.4) / 2, D / 2 + 3.7]} m={m.bronze} />
      <B s={[0.12, LOBBY - 0.4, 0.12]} p={[2.8, (LOBBY - 0.4) / 2, D / 2 + 3.7]} m={m.bronze} />
    </group>
  );
}

function Pool({ selected, onPick }: { selected: UiSpaceId | null; onPick: (id: UiSpaceId) => void }) {
  const m = useMats();
  const env = useEnv();
  const water = useMemo(() => new THREE.MeshStandardMaterial({ color: "#46c7d8", roughness: 0.05, metalness: 0.2, emissive: new THREE.Color("#1fb5d6"), emissiveIntensity: 0 }), []);
  useFrame(({ clock }) => { water.emissiveIntensity = lerp(0.05, 1.6, env.night) + Math.sin(clock.elapsedTime * 1.5) * 0.05; });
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

function Palm({ p, s = 1, r = 0 }: { p: [number, number, number]; s?: number; r?: number }) {
  const m = useMats();
  const { trunk, frond } = useMemo(() => {
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.5, 3, 0), new THREE.Vector3(0.3, 6, 0.3), new THREE.Vector3(-0.3, 8, 0.4)]);
    const trunk = new THREE.TubeGeometry(c, 32, 0.16, 8, false);
    // hoja: tira curva que cae hacia afuera, más ancha al centro
    const g = new THREE.PlaneGeometry(3.6, 0.7, 18, 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + 1.8, y = pos.getY(i), k = x / 3.6;
      pos.setXYZ(i, x, -Math.pow(k, 2) * 1.6, y * Math.sin(Math.PI * Math.min(1, k * 1.1 + 0.05)));
    }
    g.computeVertexNormals();
    const parts = Array.from({ length: 11 }, (_, i) => g.clone().applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(
      new THREE.Euler(0, (i / 11) * Math.PI * 2 + (i % 2) * 0.2, 0.25 - (i % 3) * 0.12, "YXZ"))));
    const frond = mergeGeometries(parts)!;
    frond.translate(-0.3, 8, 0.4);
    return { trunk, frond };
  }, []);
  const trunkMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#7a5d43", roughness: 0.9 }), []);
  const leaf = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3f6e47", roughness: 0.7, side: THREE.DoubleSide }), []);
  return (
    <group position={p} scale={s} rotation={[0, r, 0]}>
      <mesh geometry={trunk} material={trunkMat} castShadow />
      <mesh geometry={frond} material={leaf} castShadow />
      <mesh position={[-0.3, 8, 0.4]} material={m.wood}><sphereGeometry args={[0.32, 10, 8]} /></mesh>
    </group>
  );
}

// Océano: normales animadas (textura) + fresnel hacia el color del cielo + brillo del sol. Sin render de reflejo: barato.
const OCEAN_VERT = `varying vec3 vWorld; varying vec2 vUv;
#include <fog_pars_vertex>
void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;
const OCEAN_FRAG = `uniform sampler2D nmap; uniform float time; uniform vec3 deep; uniform vec3 shallow; uniform vec3 sky; uniform vec3 sunDir; uniform vec3 sunCol; uniform float night;
varying vec3 vWorld; varying vec2 vUv;
#include <fog_pars_fragment>
void main(){
  vec2 p = vWorld.xz * 0.035;
  vec3 n1 = texture2D(nmap, p + vec2(time*0.012, time*0.008)).rgb;
  vec3 n2 = texture2D(nmap, p*2.3 - vec2(time*0.017, -time*0.011)).rgb;
  vec3 n = normalize(vec3((n1.r+n2.r-1.0)*1.4, 1.0, (n1.g+n2.g-1.0)*1.4));
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  float shore = smoothstep(-110.0, -78.0, vWorld.z);
  vec3 base = mix(deep, shallow, shore*0.8);
  vec3 col = mix(base, sky, clamp(fres*0.85+0.08, 0.0, 1.0));
  vec3 h = normalize(normalize(sunDir) + v);
  col += sunCol * pow(max(dot(n, h), 0.0), 220.0) * 2.2 * (1.0 - night);
  float foam = smoothstep(0.55, 1.0, sin(vWorld.z*0.9 + time*1.2 + n1.r*3.0)*0.5+0.5) * smoothstep(-92.0, -80.0, vWorld.z);
  col = mix(col, vec3(0.95), foam*0.55*(1.0-night*0.7));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
function Ocean() {
  const env = useEnv();
  const nmap = useMemo(() => { const t = new THREE.TextureLoader().load("/tex/waternormals.jpg"); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }, []);
  const c = useMemo(() => ({
    deepDay: new THREE.Color("#1c5f7c"), deepNight: new THREE.Color("#061220"), shDay: new THREE.Color("#3fa3b8"), shNight: new THREE.Color("#0b2330"),
    skyDay: new THREE.Color("#bcd6e6"), skyDusk: new THREE.Color("#f1b58e"), skyNight: new THREE.Color("#18233d"), sun: new THREE.Color("#fff1d8"),
  }), []);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERT, fragmentShader: OCEAN_FRAG, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      nmap: { value: null }, time: { value: 0 }, deep: { value: new THREE.Color() }, shallow: { value: new THREE.Color() },
      sky: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, night: { value: 0 },
    }]),
  }), []);
  useFrame(({ clock }) => {
    const u = mat.uniforms, n = env.night;
    u.nmap.value = nmap; u.time.value = clock.elapsedTime;
    (u.deep.value as THREE.Color).copy(c.deepDay).lerp(c.deepNight, THREE.MathUtils.smoothstep(n, 0.55, 0.95));
    (u.shallow.value as THREE.Color).copy(c.shDay).lerp(c.shNight, THREE.MathUtils.smoothstep(n, 0.55, 0.95));
    const a = THREE.MathUtils.smoothstep(n, 0.35, 0.7), b = THREE.MathUtils.smoothstep(n, 0.7, 0.97);
    (u.sky.value as THREE.Color).copy(c.skyDay).lerp(c.skyDusk, a).lerp(c.skyNight, b);
    (u.sunDir.value as THREE.Vector3).copy(env.sun);
    (u.sunCol.value as THREE.Color).copy(c.sun);
    u.night.value = n;
  });
  return <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, -480]} material={mat}><planeGeometry args={[2400, 800]} /></mesh>;
}

function Ground() {
  const env = useEnv();
  const sand = useMemo(() => new THREE.MeshStandardMaterial({ color: "#dcc6a2", roughness: 1 }), []);
  const lawn = useMemo(() => new THREE.MeshStandardMaterial({ color: "#5f8a4e", roughness: 1 }), []);
  const plaza = useMemo(() => new THREE.MeshStandardMaterial({ color: "#e9e2d6", roughness: 0.8 }), []);
  const asphalt = useMemo(() => new THREE.MeshStandardMaterial({ color: "#4a4a4c", roughness: 0.9 }), []);
  const walk = useMemo(() => new THREE.MeshStandardMaterial({ color: "#cdbfa9", roughness: 0.9 }), []);
  const sandDay = useMemo(() => new THREE.Color("#dcc6a2"), []), sandNight = useMemo(() => new THREE.Color("#4c4236"), []);
  const lawnDay = useMemo(() => new THREE.Color("#5f8a4e"), []), lawnNight = useMemo(() => new THREE.Color("#1f2f1c"), []);
  useFrame(() => {
    const n = env.night;
    sand.color.copy(sandDay).lerp(sandNight, THREE.MathUtils.smoothstep(n, 0.5, 1));
    lawn.color.copy(lawnDay).lerp(lawnNight, THREE.MathUtils.smoothstep(n, 0.5, 1));
  });
  const flat = { rotation: [-Math.PI / 2, 0, 0] as [number, number, number], receiveShadow: true };
  return (
    <>
      {/* ciudad/terreno detrás, arena, costanera y calle frente al mar */}
      <mesh {...flat} position={[0, -0.02, 296]} material={sand}><planeGeometry args={[2400, 650]} /></mesh>
      <mesh {...flat} position={[0, -0.03, -56]} material={sand}><planeGeometry args={[2400, 50]} /></mesh>
      <mesh {...flat} position={[0, 0.0, -27]} material={asphalt}><planeGeometry args={[2400, 7]} /></mesh>
      <mesh {...flat} position={[0, 0.005, -32.5]} material={walk}><planeGeometry args={[2400, 4]} /></mesh>
      <mesh {...flat} position={[0, 0.01, -27]}><planeGeometry args={[2400, 0.15]} /><meshBasicMaterial color="#e8e2d2" /></mesh>
      <Ocean />
      {/* jardín y plaza alrededor de la torre */}
      <mesh {...flat} position={[4, 0.005, 6]} material={lawn}><planeGeometry args={[64, 44]} /></mesh>
      <mesh {...flat} position={[0, 0.012, 0]} material={plaza}><circleGeometry args={[13, 64]} /></mesh>
      <mesh {...flat} position={[0, 0.01, 22]}><planeGeometry args={[7, 26]} /><meshStandardMaterial color="#cfc2ae" roughness={0.9} /></mesh>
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
  if (!id) return VIEWS.hero;
  if (VIEWS[id]) return VIEWS[id];
  const f = UI_SPACES.find((s) => s.id === id)!.floor, y = floorY(f);
  const x = id === "bar" ? 5 : id === "quincho" ? -5 : 0;
  // vista cenital oblicua, con el piso corrido a la derecha para dejar espacio a la ficha
  return [x * 0.5 + 4, y + 30, 21, x * 0.5 - 5, y, 0] as [number, number, number, number, number, number];
}
function CameraRig({ selected, intro }: { selected: UiSpaceId | null; intro: boolean }) {
  const ref = useRef<CameraControls>(null);
  const idle = useRef(0);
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
    if (!selected && idle.current > 4 && !reduced) c.rotate(dt * 0.035, 0, false);
  });
  return (
    <CameraControls ref={ref} makeDefault minDistance={8} maxDistance={140} maxPolarAngle={Math.PI / 2.05}
      smoothTime={0.55} draggingSmoothTime={0.05} azimuthRotateSpeed={1.4} polarRotateSpeed={1.2} dollySpeed={1.2}
      onStart={() => { idle.current = 0; }} />
  );
}

// ---------- escena ----------
// Mide los primeros segundos; si el equipo no llega a ~30 cuadros/s pasa UNA vez a modo liviano
// (menos resolución, sin postproceso). Nunca vuelve atrás, para no recrear buffers en bucle.
function FpsProbe({ onSlow }: { onSlow: () => void }) {
  const st = useRef({ t: 0, n: 0, done: false });
  useFrame((_, dt) => {
    const s = st.current; if (s.done) return;
    s.t += Math.min(dt, 0.5);
    if (s.t < 2.5) return;
    s.n++;
    if (s.t >= 5.5) { s.done = true; if (s.n / (s.t - 2.5) < 30) onSlow(); }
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

export default function Tower3D({ t, selected, onPick }: { t: number; selected: UiSpaceId | null; onPick: (id: UiSpaceId) => void }) {
  const env = useMemo<Env>(() => ({ night: t, target: t, sun: new THREE.Vector3(0, 50, 50), dirty: true }), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Resolución fija según el tamaño de pantalla: tope de ~1,8 MP de píxeles renderizados.
  // (Cambiarla en caliente recrea los buffers de postproceso: eso causaba tirones y pantallas negras.)
  const [lite, setLite] = useState(false);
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
      gl={{ antialias: false, powerPreference: "high-performance", stencil: false, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 0.9 }}
      camera={{ position: [80, 5, 110], fov: 30, near: 0.5, far: 3000 }}>
      <ShadowGate />
      <FpsProbe onSlow={() => setLite(true)} />
      <fog attach="fog" args={["#cfdce6", 140, 950]} />
      <EnvCtx.Provider value={env}>
        <MatProvider>
          <EnvDriver t={t} />
          {!dbg.includes("nosky") && <SkyDome />}
          <Lights />
          {!dbg.includes("noenv") && <Environment resolution={256} frames={1}>
            <Lightformer form="rect" intensity={3} color="#ffd9b0" position={[20, 15, 30]} scale={[40, 20, 1]} />
            <Lightformer form="rect" intensity={1.5} color="#bcd7f2" position={[-30, 30, -20]} scale={[60, 30, 1]} />
            <Lightformer form="ring" intensity={4} color="#fff1d6" position={[0, 60, 0]} scale={20} />
          </Environment>}
          <Ground />
          <Lobby />
          {!dbg.includes("nofloor") && Array.from({ length: FLOORS }, (_, i) => <Floor key={i + 1} n={i + 1} selected={selected} onPick={onPick} />)}
          <Roof selected={selected} onPick={onPick} />
          <Pool selected={selected} onPick={onPick} />
          <Palm p={[-13, 0, 12]} s={1.1} /><Palm p={[-18, 0, 3]} s={0.9} r={1} /><Palm p={[-15, 0, -6]} s={1} r={2.4} />
          <Palm p={[25, 0, 15]} s={1.05} r={0.5} /><Palm p={[27, 0, 1]} s={0.85} r={1.7} /><Palm p={[9, 0, -9]} s={0.9} r={0.9} />
          <SelectedLight selected={selected} />
          <CameraRig selected={selected} intro={intro.current} />
          {!lite && !dbg.includes("nofx") && <EffectComposer multisampling={dpr < 1.3 ? 2 : 0}>
            <Bloom mipmapBlur intensity={0.9} luminanceThreshold={1.1} luminanceSmoothing={0.15} levels={5} resolutionScale={0.5} />
            <Vignette offset={0.25} darkness={0.5} />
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
