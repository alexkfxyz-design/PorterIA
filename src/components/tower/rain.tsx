"use client";
// Lluvia y salpicaduras calculadas en la GPU: las gotas recorren un volumen que acompaña a la cámara.
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { rand, U } from "./env";

const quad = (count: number, seed: number) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const r = new Float32Array(count * 4);
  for (let i = 0; i < r.length; i++) r[i] = rand(i * 0.731 + seed);
  g.setAttribute("rnd", new THREE.InstancedBufferAttribute(r, 4));
  g.instanceCount = count;
  return g;
};
const DROP_V = `attribute vec4 rnd; uniform float uTime, uWind; uniform vec3 uFocus; varying float vA; varying vec2 vQ;
void main(){
  vec3 box = vec3(74.,46.,74.), vel = normalize(vec3(.22*uWind+.03,-1.,.05));
  vec3 p = rnd.xyz*box + vel*uTime*(34.+rnd.w*12.);
  p = mod(p - uFocus + box*.5, box) - box*.5 + uFocus;
  float dist = distance(p, cameraPosition), len = .55+rnd.w*.75;
  vec3 side = normalize(cross(vel, p-cameraPosition));
  p += vel*position.y*len + side*position.x*max(.006, dist*.00042);
  vQ = position.xy; vA = (.35+.65*rnd.w)*smoothstep(3.,10.,dist)*smoothstep(-.2,.4,p.y);
  gl_Position = projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const DROP_F = `uniform float uRain, uNight, uFlash, uLampOn; uniform vec3 uHorizon; varying float vA; varying vec2 vQ;
void main(){ float a = vA*uRain*(1.-vQ.y*vQ.y)*(1.-abs(vQ.x)*.6)*.42;
  gl_FragColor = vec4(uHorizon*.9 + vec3(.34,.37,.42)*(1.-uNight*.6) + vec3(.2,.13,.06)*uLampOn + uFlash*.5, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SPL_V = `attribute vec4 rnd; uniform float uTime; varying vec2 vQ; varying float vT;
void main(){
  float k = uTime*(1.5+rnd.w) + rnd.z*9., c = floor(k); vT = fract(k);
  vec2 r = fract(rnd.xy + vec2(c*.618, c*.381)), q = (r-.5)*vec2(64.,46.) + vec2(4.,7.);
  if (abs(q.x) < 9.4 && abs(q.y) < 7.) q.y += 13.; // no dentro del edificio
  float s = .06+vT*.26; vQ = position.xy;
  gl_Position = projectionMatrix*viewMatrix*vec4(q.x+position.x*s, .05, q.y+position.y*s, 1.);
}`;
const SPL_F = `uniform float uRain, uNight; varying vec2 vQ; varying float vT;
void main(){ float r = length(vQ), a = smoothstep(.22,.0,abs(r-.78))*(1.-vT)*uRain*.4;
  if (a < .01) discard;
  gl_FragColor = vec4(vec3(mix(.8,.32,uNight)), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function Rain({ lite }: { lite: boolean }) {
  const { camera } = useThree();
  const g = useRef<THREE.Group>(null);
  const k = useMemo(() => {
    const uFocus = { value: new THREE.Vector3() };
    const m = (v: string, f: string) => new THREE.ShaderMaterial({ vertexShader: v, fragmentShader: f, uniforms: { ...U, uFocus }, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    return { uFocus, drops: m(DROP_V, DROP_F), spl: m(SPL_V, SPL_F), dg: quad(lite ? 2600 : 7000, 1), sg: quad(lite ? 250 : 700, 5), dir: new THREE.Vector3() };
  }, [lite]);
  useFrame(() => {
    if (g.current) g.current.visible = U.uRain.value > 0.01;
    camera.getWorldDirection(k.dir);
    k.uFocus.value.copy(camera.position).addScaledVector(k.dir, 40);
  });
  return (
    <group ref={g}>
      <mesh geometry={k.sg} material={k.spl} frustumCulled={false} renderOrder={5} />
      <mesh geometry={k.dg} material={k.drops} frustumCulled={false} renderOrder={6} />
    </group>
  );
}
