"use client";
import { Stars } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { lerp, smooth, U, useEnv } from "./env";

const VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// Nubes con volumen aparente: densidad por ruido y una segunda lectura hacia el sol para iluminar el borde.
const FRAG = `uniform vec3 top, horizon, glow, sunDir; uniform float glowAmt, cover, dayAmt; uniform sampler2D uNoise; uniform float uTime, uWind, uFlash;
varying vec3 vDir;
float cl(vec2 p){ vec2 q = mat2(.8,.6,-.6,.8)*p; return texture2D(uNoise,p*.045).r*.6 + texture2D(uNoise,q*.13+.3).b*.28 + texture2D(uNoise,p*.41).r*.12; }
void main(){
  vec3 d = normalize(vDir), sd = normalize(sunDir);
  float h = clamp(d.y, -0.2, 1.0);
  vec3 col = mix(horizon, top, pow(smoothstep(-0.02, 0.42, h), 0.7));
  float s = max(dot(d, sd), 0.0);
  col += glow * (pow(s, 8.0) * 0.4 + pow(s, 60.0) * .35 + pow(s, 1400.0) * 9.0) * glowAmt;
  if (d.y > 0.0) {
    vec2 p = d.xz/(d.y+.16)*2.2 + uTime*(.006+.02*uWind)*vec2(1.,.35);
    float n = cl(p), th = mix(.56,.2,cover);
    float den = smoothstep(th, th+mix(.16,.26,cover), n);
    float rim = clamp((n - cl(p + normalize(sd.xz)*.55))*4.5+.4, 0., 1.);
    vec3 dark = mix(mix(horizon,top,.55)*.8, top*.6+horizon*.1, cover), lit = mix(horizon*1.1+.04, glow*1.15, .6*glowAmt)*mix(1.2,.85,cover);
    vec3 cc = mix(dark, lit, rim*mix(1.,.75,cover)*mix(.35,1.,dayAmt));
    cc += glow*pow(s,6.)*.35*glowAmt*(1.-den*.6) + vec3(.5,.58,.75)*uFlash*n*1.1;
    col = mix(col, cc, den*smoothstep(.0,.07,d.y)*mix(.85,.97,cover));
  }
  #ifdef FOR_ENV
    col = mix(col, horizon*.35, smoothstep(0.02,-0.05,d.y));
  #else
    col = mix(col, horizon, smoothstep(0.0, -0.2, h));
  #endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function SkyDome() {
  const env = useEnv();
  const { gl, scene } = useThree();
  const stars = useRef<THREE.Points>(null);
  const { mat, envScene } = useMemo(() => {
    const uniforms = {
      top: { value: env.top }, horizon: { value: env.horizon }, glow: { value: env.glow }, sunDir: { value: env.sun }, glowAmt: { value: 1 }, cover: { value: 0.3 }, dayAmt: { value: 1 },
      uNoise: U.uNoise, uTime: U.uTime, uWind: U.uWind, uFlash: U.uFlash,
    };
    const opt = { vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, fog: false, uniforms };
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ ...opt, defines: { FOR_ENV: 1 }, uniforms: { ...uniforms, uFlash: { value: 0 } } })));
    return { mat: new THREE.ShaderMaterial(opt), envScene };
  }, [env]);

  // El propio cielo ilumina y se refleja en vidrios y agua. Solo se recalcula si cambió la hora o el clima.
  const ibl = useRef<{ pmrem: THREE.PMREMGenerator; rt: THREE.WebGLRenderTarget | null; n: number; c: number; at: number } | null>(null);
  useEffect(() => {
    ibl.current = { pmrem: new THREE.PMREMGenerator(gl), rt: null, n: -9, c: -9, at: -9 };
    return () => { ibl.current?.rt?.dispose(); ibl.current?.pmrem.dispose(); ibl.current = null; scene.environment = null; };
  }, [gl, scene]);

  useFrame(({ clock }) => {
    const n = env.night, u = mat.uniforms;
    u.glowAmt.value = env.glowAmt; u.cover.value = env.cloud; u.dayAmt.value = 1 - smooth(n, 0.7, 0.97);
    const k = ibl.current, now = clock.elapsedTime;
    if (k && now - k.at > 0.35 && (Math.abs(k.n - n) > 0.03 || Math.abs(k.c - env.cloud) > 0.06)) {
      const old = k.rt;
      k.rt = k.pmrem.fromScene(envScene, 0.02, 0.1, 100);
      scene.environment = k.rt.texture; old?.dispose();
      k.n = n; k.c = env.cloud; k.at = now;
    }
    scene.environmentIntensity = lerp(0.85, 1.5, smooth(n, 0.6, 1));
    if (stars.current) {
      const m = stars.current.material as THREE.PointsMaterial;
      m.transparent = true; m.opacity = smooth(n, 0.75, 1) * (1 - smooth(env.cloud, 0.3, 0.7));
      stars.current.visible = m.opacity > 0.01;
    }
  });
  return (
    <>
      <mesh material={mat} renderOrder={-1} frustumCulled={false}><sphereGeometry args={[2200, 48, 24]} /></mesh>
      <Stars ref={stars as never} radius={300} depth={60} count={1500} factor={4} fade speed={0.4} />
    </>
  );
}
