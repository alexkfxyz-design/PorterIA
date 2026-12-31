"use client";
// Océano: normales animadas + fresnel hacia el cielo + brillo del sol. En temporal: oleaje, color plomo y crestas blancas.
import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { smooth, U, useEnv } from "./env";

const VERT = `varying vec3 vWorld;
#include <fog_pars_vertex>
void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;
const FRAG = `uniform sampler2D nmap, uNoise; uniform float uTime, night, storm, beam, uFlash; uniform vec3 deep, shallow, sky, sunDir, sunCol;
varying vec3 vWorld;
#include <fog_pars_fragment>
void main(){
  float t = uTime*(1.+storm*.8), amp = 1.25 + storm*1.5;
  vec2 p = vWorld.xz * 0.035;
  vec3 n1 = texture2D(nmap, p + vec2(t*0.012, t*0.008)).rgb;
  vec3 n2 = texture2D(nmap, p*2.3 - vec2(t*0.017, -t*0.011)).rgb;
  vec3 n3 = texture2D(nmap, p*.23 + vec2(-t*0.004, t*0.007)).rgb;
  vec3 n = normalize(vec3((n1.r+n2.r+n3.r-1.5)*amp, 1.0, (n1.g+n2.g+n3.g-1.5)*amp));
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  float shore = smoothstep(-125.0, -80.0, vWorld.z);
  vec3 base = mix(deep, shallow, shore*0.85) * (.75+.5*n3.r);
  vec3 col = mix(base, sky, clamp(fres*0.8+0.05, 0.0, 1.0));
  vec3 h = normalize(normalize(sunDir) + v);
  col += sunCol * (pow(max(dot(n, h), 0.0), 260.0) * 3.0 + pow(max(dot(n,h),0.),30.)*.12);
  // rompiente en la orilla: tres líneas de espuma que avanzan y se deshacen
  float brk = 0.; float edge = texture2D(uNoise, vec2(vWorld.x*.006, .2)).r*9.;
  for (int i=0;i<3;i++){ float k = fract(uTime*.045 + float(i)/3.), z = mix(-122., -79., k) + edge - 5.;
    float d = vWorld.z - z; brk += smoothstep(-9.,0.,d)*smoothstep(1.2,0.,d)*smoothstep(0.,.35,k)*(1.-smoothstep(.85,1.,k)); }
  float lace = smoothstep(.35,.7, texture2D(uNoise, vWorld.xz*.07+vec2(0.,uTime*.02)).r*.6+texture2D(uNoise, vWorld.xz*.3).g*.4);
  float caps = smoothstep(.6,.8, texture2D(uNoise, vWorld.xz*vec2(.02,.05)+vec2(t*.01,t*.03)).r)*lace*(.12+storm*.85);
  float foam = clamp(brk*(.35+.65*lace)*.95 + caps*.6, 0., 1.);
  col = mix(col, mix(vec3(.9,.95,.97), sky*1.1+.03, max(night*.85, storm*.35)), foam);
  col += vec3(.4,.5,.65)*uFlash*fres*.5;
  // reflejo del faro sobre el agua
  vec3 L = vec3(-40.,31.,-190.)-vWorld, r = reflect(-v,n); float tr = max(dot(L,r),0.);
  vec3 off = (L - r*tr)/(2.+length(L)*.09); col += vec3(1.,.8,.5)*beam*exp(-dot(off,off))*.5;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
export function Ocean() {
  const env = useEnv();
  const nmap = useMemo(() => { const t = new THREE.TextureLoader().load("/tex/waternormals.jpg"); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; }, []);
  const c = useMemo(() => ["#0f4f70", "#04101c", "#2f9db0", "#0a2230", "#2b3b43", "#4d6466", "#ffe9c4", "#ff9c5a"].map((x) => new THREE.Color(x)), []);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), nmap: { value: nmap }, uNoise: U.uNoise, uTime: U.uTime, uFlash: U.uFlash,
      deep: { value: new THREE.Color() }, shallow: { value: new THREE.Color() }, sky: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunCol: { value: new THREE.Color() }, night: { value: 0 }, storm: { value: 0 }, beam: { value: 0 },
    },
  }), [nmap]);
  useFrame(() => {
    const u = mat.uniforms, n = env.night, dk = smooth(n, 0.45, 0.95), st = smooth(env.cloud, 0.45, 1);
    (u.deep.value as THREE.Color).copy(c[0]).lerp(c[4], st).lerp(c[1], dk);
    (u.shallow.value as THREE.Color).copy(c[2]).lerp(c[5], st).lerp(c[3], dk);
    (u.sky.value as THREE.Color).copy(env.horizon).lerp(env.top, 0.35);
    (u.sunDir.value as THREE.Vector3).copy(env.sun);
    (u.sunCol.value as THREE.Color).copy(c[6]).lerp(c[7], smooth(n, 0.35, 0.7)).multiplyScalar(env.glowAmt);
    u.night.value = n; u.storm.value = st; u.beam.value = U.uLampOn.value;
  });
  return <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, -1080]} material={mat}><planeGeometry args={[4400, 2000]} /></mesh>;
}
