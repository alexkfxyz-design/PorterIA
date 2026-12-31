"use client";
// Fondo y entorno: cerros, ciudad, faro con haz giratorio, farolas, palmeras, arbustos, quitasoles y bruma.
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LAMP_H, LAMPS, lerp, rand, smooth, U, useEnv } from "./env";
import { surf } from "./surface";

type Item = { p: [number, number, number]; s?: [number, number, number]; r?: number; c?: string };
function Inst({ items, geo, mat, cast = false, receive = false }: { items: Item[]; geo: THREE.BufferGeometry; mat: THREE.Material; cast?: boolean; receive?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(), im = ref.current!;
    items.forEach((it, i) => {
      m.compose(new THREE.Vector3(...it.p), q.setFromEuler(e.set(0, it.r ?? 0, 0)), new THREE.Vector3(...(it.s ?? [1, 1, 1])));
      im.setMatrixAt(i, m);
      if (it.c) im.setColorAt(i, c.set(it.c));
    });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }, [items]);
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} castShadow={cast} receiveShadow={receive} />;
}

// ---------- cerros ----------
const vn = (x: number, y: number) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (a: number, b: number) => rand(a * 7.13 + b * 131.7);
  return lerp(lerp(h(xi, yi), h(xi + 1, yi), sx), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), sx), sy);
};
const fbm = (x: number, y: number) => { let s = 0, a = 0.5; for (let i = 0; i < 5; i++) { s += a * (1 - Math.abs(vn(x, y) * 2 - 1)); x = x * 2.03 + 7; y = y * 2.03 + 3; a *= 0.5; } return s; };
// ángulo 0 = mar abierto (-z); los cerros rodean la bahía y se apagan hacia el horizonte marino
const hillH = (ang: number, r: number) => {
  const open = smooth(Math.abs(ang), 0.72, 1.35), k = Math.sin(Math.PI * Math.min(1, Math.max(0, (r - 470) / 900)) ** 0.8);
  const x = Math.sin(ang) * r, z = -Math.cos(ang) * r;
  return open * k * (35 + 190 * fbm(x * 0.006 + 40, z * 0.006 + 11) ** 1.6) - 3;
};
function Hills() {
  const { geo, lights } = useMemo(() => {
    const A = 260, R = 26, pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= A; i++) for (let j = 0; j <= R; j++) {
      const ang = -Math.PI + (i / A) * Math.PI * 2, r = 470 + (j / R) ** 1.3 * 900;
      pos.push(Math.sin(ang) * r, hillH(ang, r), -Math.cos(ang) * r);
      if (i < A && j < R) { const a = i * (R + 1) + j, b = a + R + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const lp: number[] = [];
    for (let i = 0; i < 2600; i++) {
      const ang = -Math.PI + rand(i * 1.7) * Math.PI * 2, r = 490 + rand(i * 2.3 + 5) ** 2 * 420, h = hillH(ang, r);
      if (h > 2 && h < 75 && vn(Math.sin(ang) * r * 0.012, Math.cos(ang) * r * 0.012) > 0.38) lp.push(Math.sin(ang) * r, h + 2.5, -Math.cos(ang) * r);
    }
    const lights = new THREE.BufferGeometry(); lights.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
    return { geo, lights };
  }, []);
  const mat = useMemo(() => surf(new THREE.MeshStandardMaterial({ color: "#6f7a58", roughness: 1, envMapIntensity: 0.6, side: THREE.DoubleSide }), "rock", { bump: 0.7 }), []);
  const pts = useMemo(() => new THREE.PointsMaterial({ color: new THREE.Color("#ffbe74").multiplyScalar(2.2), size: 2.4, sizeAttenuation: false, transparent: true, depthWrite: false, toneMapped: false }), []);
  useFrame(() => { pts.opacity = U.uLampOn.value * 0.8; pts.visible = pts.opacity > 0.01; });
  return <><mesh geometry={geo} material={mat} /><points geometry={lights} material={pts} /></>;
}

// ---------- ciudad ----------
function City() {
  const items = useMemo(() => {
    const out: Item[] = [], tone = ["#d8cfc2", "#c9bba8", "#b9c0c4", "#d9b99a", "#a89f94", "#e4ddd2", "#b98f76"];
    for (let i = 0; i < 1600 && out.length < 520; i++) {
      const ang = rand(i * 3.1) * Math.PI * 2, r = 150 + rand(i * 5.7 + 2) ** 0.9 * 340, x = Math.sin(ang) * r, z = Math.cos(ang) * r;
      if (z < -14 || (Math.abs(x) < 60 && z < 120)) continue;
      const h = 5 + rand(i * 7.9) ** 3 * 38, w = 9 + rand(i * 1.9) * 11, d = 9 + rand(i * 2.9) * 9;
      out.push({ p: [Math.round(x / 22) * 22 + rand(i) * 4, h / 2, Math.round(z / 22) * 22 + 6], s: [w, h, d], c: tone[i % tone.length] });
    }
    return out;
  }, []);
  const mat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uNight: U.uNight, uLampOn: U.uLampOn });
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP; varying vec3 vN2;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvWP = (modelMatrix*instanceMatrix*vec4(position,1.)).xyz; vN2 = normal;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP; varying vec3 vN2; uniform float uLampOn;")
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          { float a = abs(vN2.x) > .5 ? vWP.z : vWP.x; vec2 q = vec2(a/2., vWP.y/2.8), f = fract(q), id = floor(q);
            float win = step(.22,f.x)*step(f.x,.8)*step(.3,f.y)*step(f.y,.82)*step(abs(vN2.y),.5);
            float hs = fract(sin(dot(id,vec2(27.1,61.7)))*43758.5);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12,.15,.18), win*.75); roughnessFactor = mix(roughnessFactor,.15,win);
            totalEmissiveRadiance += win*step(.55,hs)*mix(vec3(1.,.58,.26),vec3(1.,.82,.6),hs)*uLampOn*1.1; }`);
    };
    return m;
  }, []);
  const geo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  return <Inst items={items} geo={geo} mat={mat} />;
}

// ---------- faro ----------
const BEAM_V = `varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition-w.xyz); gl_Position = projectionMatrix*viewMatrix*w; }`;
const BEAM_F = `uniform float uMist, uTime, amt; uniform vec3 tint; uniform sampler2D uNoise; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW;
void main(){ float l = FALL, e = pow(abs(dot(vN,vV)), 1.7), n = .6+.8*texture2D(uNoise, vW.xz*.012+vec2(uTime*.02,vW.y*.02)).r;
  gl_FragColor = vec4(tint*uMist*amt*l*e*n, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const beamMat = (fall: string, tint: string, amt: number) => new THREE.ShaderMaterial({
  vertexShader: BEAM_V, fragmentShader: BEAM_F.replace("FALL", fall), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uMist: U.uMist, uTime: U.uTime, uNoise: U.uNoise, amt: { value: amt }, tint: { value: new THREE.Color(tint) } },
});
function glowTex() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d")!, g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.12, "rgba(255,255,255,.5)"); g.addColorStop(0.4, "rgba(255,255,255,.12)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const haloMat = (tex: THREE.Texture, color: string) => new THREE.SpriteMaterial({ map: tex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });

const FARO: [number, number, number] = [-40, 0, -190];
function Lighthouse() {
  const rot = useRef<THREE.Group>(null), halo = useRef<THREE.Sprite>(null);
  const k = useMemo(() => {
    const rock = new THREE.IcosahedronGeometry(1, 5), p = rock.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(0.7 + 0.55 * fbm(v.x * 1.8 + 9, v.z * 1.8 + v.y * 2)); p.setXYZ(i, v.x, v.y, v.z); }
    rock.computeVertexNormals();
    const beam = new THREE.CylinderGeometry(13, 0.7, 300, 40, 1, true); beam.translate(0, 150, 0); beam.rotateX(Math.PI / 2);
    return {
      rock, beam, body: new THREE.LatheGeometry([[4.2, 0], [3.9, 1], [3.1, 8], [2.6, 16], [2.35, 23], [3.3, 23.6], [3.3, 24.2], [2, 24.3]].map(([x, y]) => new THREE.Vector2(x, y)), 32),
      roof: new THREE.ConeGeometry(2.4, 2.4, 24), cage: new THREE.CylinderGeometry(1.7, 1.7, 3.2, 16, 1, true), lamp: new THREE.SphereGeometry(0.9, 16, 12),
      rockM: surf(new THREE.MeshStandardMaterial({ color: "#5d564e", roughness: 0.95 }), "rock", { bump: 1 }),
      white: surf(new THREE.MeshStandardMaterial({ color: "#efe9df", roughness: 0.6 }), "concrete"), red: surf(new THREE.MeshStandardMaterial({ color: "#a8382c", roughness: 0.55 }), "concrete"),
      glass: new THREE.MeshStandardMaterial({ color: "#ffe2b0", transparent: true, opacity: 0.35, roughness: 0.1 }),
      bulb: new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false }), beamM: beamMat("pow(1.-vUv.y,1.6)*smoothstep(0.,.01,vUv.y)", "#ffdca6", 1.0), halo: haloMat(glowTex(), "#ffd79c"),
      band: new THREE.CylinderGeometry(2.93, 3.24, 4.4, 32, 1, true), band2: new THREE.CylinderGeometry(2.5, 2.7, 4, 32, 1, true), fwd: new THREE.Vector3(), to: new THREE.Vector3(),
    };
  }, []);
  useFrame(({ camera, clock }) => {
    const on = U.uLampOn.value, a = clock.elapsedTime * 0.55;
    if (rot.current) { rot.current.rotation.y = a; rot.current.visible = on > 0.01; }
    // cuando el haz apunta a la cámara, el faro destella
    k.to.set(camera.position.x - FARO[0], 0, camera.position.z - FARO[2]).normalize(); k.fwd.set(Math.sin(a), 0, Math.cos(a));
    const f = Math.max(0, Math.abs(k.fwd.dot(k.to))) ** 40;
    if (halo.current) { halo.current.scale.setScalar(16 + 34 * f); k.halo.opacity = on * (0.45 + 0.55 * f); halo.current.visible = on > 0.01; }
    k.bulb.color.set("#ffe0ad").multiplyScalar(0.6 + on * (2 + 5 * f));
  });
  return (
    <group position={FARO}>
      <mesh geometry={k.rock} material={k.rockM} scale={[26, 9, 18]} position={[0, -1.5, 0]} />
      <mesh geometry={k.rock} material={k.rockM} scale={[9, 5, 8]} position={[-27, -1.5, 6]} rotation={[0, 2, 0]} />
      <mesh geometry={k.rock} material={k.rockM} scale={[7, 3.6, 6]} position={[25, -1, -4]} rotation={[0, 4, 0]} />
      <group position={[0, 5, 0]}>
        <mesh geometry={k.body} material={k.white} />
        <mesh geometry={k.band} material={k.red} position={[0, 8.6, 0]} /><mesh geometry={k.band2} material={k.red} position={[0, 17.4, 0]} />
        <mesh geometry={k.cage} material={k.glass} position={[0, 25.8, 0]} /><mesh geometry={k.lamp} material={k.bulb} position={[0, 25.8, 0]} />
        <mesh geometry={k.roof} material={k.red} position={[0, 28.6, 0]} />
        <sprite ref={halo} material={k.halo} position={[0, 25.8, 0]} />
        <group ref={rot} position={[0, 25.8, 0]}>
          <mesh geometry={k.beam} material={k.beamM} renderOrder={4} /><mesh geometry={k.beam} material={k.beamM} rotation={[0, Math.PI, 0]} renderOrder={4} />
        </group>
      </group>
    </group>
  );
}

// ---------- farolas ----------
function Lamps() {
  const k = useMemo(() => {
    const post = mergeGeometries([new THREE.CylinderGeometry(0.06, 0.1, LAMP_H, 10).translate(0, LAMP_H / 2, 0), new THREE.CylinderGeometry(0.2, 0.24, 0.3, 12).translate(0, 0.15, 0), new THREE.CylinderGeometry(0.34, 0.12, 0.14, 14).translate(0, LAMP_H + 0.26, 0)])!;
    const cone = new THREE.CylinderGeometry(0.22, 2.5, LAMP_H, 28, 1, true).translate(0, LAMP_H / 2, 0);
    return {
      post, cone, head: new THREE.SphereGeometry(0.22, 14, 10), iron: new THREE.MeshStandardMaterial({ color: "#24211f", roughness: 0.45, metalness: 0.6 }),
      bulb: new THREE.MeshBasicMaterial({ toneMapped: false }), coneM: beamMat("pow(vUv.y,1.5)", "#ffb066", 0.42), halo: haloMat(glowTex(), "#ffb066"),
      base: LAMPS.map(([x, z]) => ({ p: [x, 0, z] })) as Item[], heads: LAMPS.map(([x, z]) => ({ p: [x, LAMP_H, z] })) as Item[],
    };
  }, []);
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    const on = U.uLampOn.value;
    k.bulb.color.set("#ffc58a").multiplyScalar(0.5 + on * 5); k.halo.opacity = on * (0.3 + 0.5 * U.uMist.value);
    if (g.current) g.current.visible = on > 0.01;
  });
  return (
    <>
      <Inst items={k.base} geo={k.post} mat={k.iron} cast /><Inst items={k.heads} geo={k.head} mat={k.bulb} />
      <group ref={g}>
        {LAMPS.map(([x, z], i) => <group key={i} position={[x, 0, z]}><mesh geometry={k.cone} material={k.coneM} renderOrder={4} /><sprite material={k.halo} position={[0, LAMP_H, 0]} scale={7} renderOrder={4} /></group>)}
      </group>
    </>
  );
}

// ---------- palmeras: hojas con folíolos que el viento dobla ----------
function palmGeo() {
  const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.5, 3, 0), new THREE.Vector3(0.3, 6, 0.3), new THREE.Vector3(-0.3, 8, 0.4)]);
  const trunk = new THREE.TubeGeometry(c, 40, 0.17, 10, false), tp = trunk.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) { // anillos del tronco y base más ancha
    const y = tp.getY(i), q = c.getPointAt(Math.min(1, Math.max(0, y / 8))), f = (y < 0.6 ? 1.6 - y : 1) * (1 + 0.12 * Math.sin(y * 16));
    tp.setX(i, q.x + (tp.getX(i) - q.x) * f); tp.setZ(i, q.z + (tp.getZ(i) - q.z) * f);
  }
  trunk.computeVertexNormals();
  const pos: number[] = [], up = new THREE.Vector3(0, 1, 0);
  for (let f = 0; f < 19; f++) {
    const a = f * 2.4, lift = 1.15 - (f / 19) * 1.5, len = 3.3 + rand(f) * 0.7, dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3().crossVectors(dir, up);
    const at = (k: number) => new THREE.Vector3(-0.3, 8.1, 0.4).addScaledVector(dir, len * k * (1 - 0.18 * k * k)).addScaledVector(up, lift * k * 1.5 - 2.1 * k * k);
    const S = 24;
    for (let i = 1; i <= S; i++) {
      const k = i / S, p = at(k), p0 = at(k - 0.045), w = 1.05 * Math.sin(Math.PI * Math.min(1, k * 0.86 + 0.12)) ** 0.7;
      for (const s of [-1, 1]) {
        const tip = p.clone().addScaledVector(side, s * w).addScaledVector(dir, 0.42 * w).addScaledVector(up, -0.42 * w - rand(f * 31 + i) * 0.12);
        pos.push(p0.x, p0.y, p0.z, p.x, p.y, p.z, tip.x, tip.y, tip.z);
      }
      pos.push(p0.x + side.x * 0.03, p0.y, p0.z + side.z * 0.03, p0.x - side.x * 0.03, p0.y, p0.z - side.z * 0.03, p.x, p.y, p.z);
    }
  }
  const frond = new THREE.BufferGeometry(); frond.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); frond.computeVertexNormals();
  return { trunk, frond };
}
const PALMS: Item[] = [
  { p: [-13, 0, 12], s: [1.1, 1.1, 1.1] }, { p: [-18, 0, 3], s: [0.9, 0.9, 0.9], r: 1 }, { p: [-15, 0, -8], r: 2.4 }, { p: [34, 0, 11], s: [1.05, 1.05, 1.05], r: 0.5 },
  { p: [27, 0, 1], s: [0.85, 0.85, 0.85], r: 1.7 }, { p: [13, 0, -11], s: [0.9, 0.9, 0.9], r: 0.9 }, { p: [-24, 0, 20], s: [0.95, 0.95, 0.95], r: 3 }, { p: [-27, 0, 9], r: 4 },
  ...Array.from({ length: 22 }, (_, i): Item => { const s = 0.75 + rand(i + 3) * 0.35; return { p: [-160 + i * 15 + rand(i) * 4, 0, -36 - rand(i * 3) * 3], s: [s, s, s], r: rand(i * 7) * 6 }; }),
];
function Palms() {
  const k = useMemo(() => ({
    ...palmGeo(), trunkM: surf(new THREE.MeshStandardMaterial({ color: "#8a6d50", roughness: 0.95 }), "leaf", { bump: 1, sway: "palm" }),
    leafM: surf(new THREE.MeshStandardMaterial({ color: "#5c8a45", roughness: 0.55, side: THREE.DoubleSide }), "leaf", { bump: 0.4, sway: "palm" }),
  }), []);
  return <><Inst items={PALMS} geo={k.trunk} mat={k.trunkM} cast /><Inst items={PALMS} geo={k.frond} mat={k.leafM} cast /></>;
}

// ---------- arbustos y quitasoles ----------
function Shrubs() {
  const k = useMemo(() => {
    const geo = new THREE.IcosahedronGeometry(1, 4), p = geo.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(0.72 + 0.4 * fbm(v.x * 3.4 + 5, v.z * 3.4 + v.y * 3)); p.setXYZ(i, v.x, v.y * 0.8, v.z); }
    geo.computeVertexNormals();
    const items: Item[] = [], tone = ["#4b7a3c", "#6a8f45", "#3d6637", "#7d9a55"];
    const put = (x: number, z: number, s: number, i: number) => items.push({ p: [x, s * 0.35, z], s: [s, s, s], r: i, c: tone[i % 4] });
    for (let i = 0; i < 42; i++) { const a = (i / 42) * Math.PI * 2, x = Math.cos(a) * 14, z = Math.sin(a) * 14; if ((z > 8 && Math.abs(x) < 5) || (x > 8.5 && z > 1)) continue; put(x, z, 0.7 + rand(i) * 0.55, i); }
    for (let i = 0; i < 11; i++) { put(-4.6, 15 + i * 1.7, 0.6 + rand(i) * 0.3, i); put(4.6, 15 + i * 1.7, 0.6 + rand(i + 9) * 0.3, i + 1); }
    for (let i = 0; i < 38; i++) put(-27 + i * 1.7, -15.4 + rand(i) * 0.5, 0.75 + rand(i * 5) * 0.4, i);
    // arboleda entre el jardín y la ciudad
    for (let i = 0; i < 420; i++) {
      const a = rand(i * 4.7) * Math.PI * 2, r = 62 + rand(i * 2.9) * 230, x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (z < -8 || vn(x * 0.03 + 9, z * 0.03) < 0.42) continue;
      const k = 2.2 + rand(i) * 2.6;
      items.push({ p: [x, k * 0.55, z], s: [k, k * 1.15, k], r: i, c: tone[i % 4] });
    }
    return { geo, items, mat: surf(new THREE.MeshStandardMaterial({ roughness: 0.8 }), "leaf", { bump: 2 }) };
  }, []);
  return <Inst items={k.items} geo={k.geo} mat={k.mat} cast receive />;
}
function Umbrellas() {
  const env = useEnv();
  const g = useRef<THREE.Group>(null);
  const k = useMemo(() => {
    const cols = ["#c8553d", "#e3b04b", "#f2ead8", "#3f7f86"];
    return { cone: new THREE.ConeGeometry(1.7, 0.75, 10, 1, true), pole: new THREE.CylinderGeometry(0.04, 0.04, 2.5, 6), wood: new THREE.MeshStandardMaterial({ color: "#c9b089" }), mats: cols.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, side: THREE.DoubleSide, flatShading: true })) };
  }, []);
  const at = useMemo(() => Array.from({ length: 26 }, (_, i) => [-92 + i * 7.2 + rand(i) * 3, -50 - rand(i * 3) * 14] as const), []);
  // se cierran cuando llueve o anochece
  useFrame(() => { const open = 1 - Math.max(env.rain, smooth(env.night, 0.68, 0.85)) * 0.88; g.current?.children.forEach((c) => { c.children[0].scale.set(open, lerp(2.2, 1, open), open); }); });
  return <group ref={g}>{at.map(([x, z], i) => <group key={i} position={[x, 0, z]}><mesh geometry={k.cone} material={k.mats[i % 4]} position={[0, 2.4, 0]} /><mesh geometry={k.pole} material={k.wood} position={[0, 1.25, 0]} /></group>)}</group>;
}

// ---------- bruma baja que se mueve con el viento ----------
const MIST_F = `uniform sampler2D uNoise; uniform float uTime, uWind, amt; uniform vec3 uHorizon; varying vec2 vUv;
void main(){ float n = texture2D(uNoise, vUv*vec2(1.6,.35)+vec2(uTime*(.004+.012*uWind),SEED)).r*.7 + texture2D(uNoise, vUv*vec2(4.,.9)-vec2(uTime*.01,0.)).b*.3;
  float a = smoothstep(.3,.8,n)*smoothstep(0.,.3,vUv.x)*smoothstep(1.,.7,vUv.x)*smoothstep(0.,.25,vUv.y)*pow(1.-vUv.y,1.4)*amt;
  gl_FragColor = vec4(uHorizon*1.12, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
function Mist() {
  const env = useEnv();
  const g = useRef<THREE.Group>(null);
  const layers = useMemo(() => [[-20, -46, 220, 13], [10, -78, 320, 20], [-60, -130, 460, 34], [-30, -240, 800, 70]].map(([x, z, w, h], i) => ({
    x, z, w, h, m: new THREE.ShaderMaterial({ vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: MIST_F.replace("SEED", (i * 0.23).toFixed(2)), transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...U, amt: { value: 0 } } }),
  })), []);
  useFrame(() => { const a = smooth(env.cloud, 0.5, 1) * 0.6 + smooth(env.night, 0.6, 0.8) * 0.12; layers.forEach((l) => { l.m.uniforms.amt.value = a; }); if (g.current) g.current.visible = a > 0.01; });
  return <group ref={g}>{layers.map((l, i) => <mesh key={i} position={[l.x, l.h / 2 - 1, l.z]} material={l.m} renderOrder={3}><planeGeometry args={[l.w, l.h]} /></mesh>)}</group>;
}

export function Backdrop() {
  return <><Hills /><City /><Lighthouse /><Lamps /><Palms /><Shrubs /><Umbrellas /><Mist /></>;
}
