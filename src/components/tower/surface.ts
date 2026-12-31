// Materiales con relieve: hormigón, madera, adoquín, arena, césped, asfalto, roca y hoja.
// Todo procedural sobre la posición en el mundo, así cada pieza tiene grano sin necesitar UV ni archivos.
// También resuelve el mojado: oscurece, pule, forma charcos con ondas y refleja la torre y las farolas.
import * as THREE from "three";
import { U } from "./env";

export type Kind = "concrete" | "wood" | "paver" | "sand" | "grass" | "asphalt" | "rock" | "leaf";
const HEIGHT: Record<Kind, string> = {
  concrete: `return N(p*.11).r*.05 + N(p*.5).g*.025;`,
  wood: `float b = p.x/.24; float j = smoothstep(0.,.07,fract(b))*smoothstep(1.,.93,fract(b)); return j*.03 + N(vec2(p.x*.9, p.y*.05+floor(b)*.37)).g*.03;`,
  paver: `vec2 c = vec2(p.x/1.5, p.y/.75); c.x += .5*mod(floor(c.y),2.); vec2 f = fract(c); vec2 e = min(f,1.-f)*vec2(1.5,.75);
    return smoothstep(0.,.05,min(e.x,e.y))*.05 + N(p*.4).g*.02;`,
  sand: `return (sin(p.y*2.6 + N(p*.02).r*16.)*.5+.5)*.05*N(p*.013).b + N(p*.16).r*.12 + N(p*.7).g*.03;`,
  grass: `return N(p*.35).g*.16 + N(p*1.1).a*.1;`,
  asphalt: `return N(p*.6).a*.035 + N(p*.05).r*.03;`,
  rock: `return N(p*.05).r*1.4 + N(p*.2).g*.35;`,
  leaf: `return N(p*.4).g*.12;`,
};
const COLOR: Record<Kind, string> = {
  concrete: `c *= .9 + .16*N(p*.09).r; c *= 1. - .1*smoothstep(.55,.9,N(vec2(p.x*.3,p.y*.02)).b)*(1.-up);`,
  wood: `float b = floor(p.x/.24); c *= .74 + .4*N(vec2(b*.173,.31)).a; c *= .78 + .4*N(vec2(p.x*.9, p.y*.05+b*.37)).g; c *= mix(.45,1.,smoothstep(0.,.08,fract(p.x/.24)));`,
  paver: `vec2 k = vec2(p.x/1.5, p.y/.75); k.x += .5*mod(floor(k.y),2.); vec2 id = floor(k), f = fract(k), e = min(f,1.-f)*vec2(1.5,.75);
    c *= .84 + .24*N(id*.137).a; c *= .92+.14*N(p*.2).r; float w = fwidth(p.x)+fwidth(p.y); c *= mix(1., mix(.62,1.,smoothstep(.0,.045,min(e.x,e.y))), 1.-smoothstep(.08,.4,w));`,
  sand: `c *= .8 + .32*N(p*.021).r; c *= .9 + .18*N(p*.9).a; c *= .94+.1*N(p*.12).b;`,
  grass: `c *= .55 + .75*N(p*.045).r; c *= .7 + .6*N(p*.45).g; c = mix(c, c*vec3(1.35,1.15,.7), smoothstep(.55,.85,N(p*.03).b)*.6);`,
  asphalt: `c *= .8 + .35*N(p*.04).r; c *= .8 + .4*N(p*1.1).a;`,
  rock: `c *= .5 + .8*N(p*.06).r;`,
  leaf: `c *= .6 + .8*N(p*.35).g;`,
};

export function surf<M extends THREE.MeshStandardMaterial>(mat: M, kind: Kind, o: { bump?: number; ground?: boolean; sway?: "palm" | "none" } = {}) {
  const { bump = 1, ground = false, sway = "none" } = o;
  mat.customProgramCacheKey = () => `surf-${kind}-${bump}-${ground}-${sway}`;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>
        varying vec3 vWP; varying vec3 vWN; uniform float uTime; uniform float uWind;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        ${sway === "palm" ? `{
          float ph = 0.;
          #ifdef USE_INSTANCING
            ph = instanceMatrix[3].x*.13 + instanceMatrix[3].z*.21;
          #endif
          float hgt = max(position.y,0.)/8., out1 = length(position.xz - vec2(-.3,.4))*step(5.,position.y);
          float gust = .6 + .4*sin(uTime*.7+ph);
          transformed.x += hgt*hgt*uWind*gust*.9 + out1*uWind*(.12*sin(uTime*(2.2+uWind*2.)+ph+position.z*1.3) + .16*gust);
          transformed.y += out1*uWind*.11*sin(uTime*(2.9+uWind*2.5)+ph*2.+position.x*1.7);
          transformed.z += out1*uWind*.09*sin(uTime*2.4+ph+position.x);
        }` : ""}`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        { vec4 wp4 = vec4(transformed,1.); vec3 on = normal;
          #ifdef USE_INSTANCING
            wp4 = instanceMatrix*wp4; on = mat3(instanceMatrix)*on;
          #endif
          vWP = (modelMatrix*wp4).xyz; vWN = mat3(modelMatrix)*on; }`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vWP; varying vec3 vWN;
        uniform sampler2D uNoise; uniform float uTime, uNight, uWet, uRain, uLampOn; uniform vec3 uHorizon; uniform vec3 uLamps[${U.uLamps.value.length}];
        #define N(q) texture2D(uNoise, q)
        float surfH(vec2 p){ ${HEIGHT[kind]} }
        vec3 surfC(vec3 c, vec2 p, float up){ ${COLOR[kind]} return c; }
        ${ground ? `
        // reflejo de la torre en el suelo mojado: rayo contra una caja, con losas y ventanas encendidas
        vec3 towerRefl(vec3 o, vec3 r, out float hit){
          vec3 lo = vec3(-7.6,0.,-5.6), hi = vec3(7.6,24.8,5.6), a = (lo-o)/r, b = (hi-o)/r, mn = min(a,b), mx = max(a,b);
          float t0 = max(max(mn.x,mn.y),mn.z), t1 = min(min(mx.x,mx.y),mx.z);
          hit = step(t0,t1)*step(0.,t0); vec3 q = o + r*t0;
          float fl = (q.y-3.2)/1.6, k = fract(fl), slab = smoothstep(.24,.12,k);
          float along = mn.x > mn.z ? q.z : q.x; vec2 id = vec2(floor(along/1.4), floor(fl));
          float lit = step(.45, fract(sin(dot(id,vec2(12.9,78.2)))*43758.5));
          vec3 warm = vec3(1.,.62,.3)*mix(.05,1.5,smoothstep(.35,.9,uNight))*lit;
          if (q.y < 3.2) return q.z > 5.4 && abs(q.x) < 6.5 ? vec3(1.,.7,.42)*mix(.25,1.1,uNight) : uHorizon*.5;
          return mix(warm, uHorizon*.8 + .04, slab);
        }` : ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        {
          vec3 wn = normalize(vWN) * (gl_FrontFacing ? 1. : -1.), an = abs(wn);
          vec2 p = an.y > .7 ? vWP.xz : an.x > an.z ? vWP.zy : vWP.xy;
          float up = smoothstep(.55,.9,wn.y);
          diffuseColor.rgb = surfC(diffuseColor.rgb, p, up);
          float e = .04, h0 = surfH(p);
          float pud = ${ground ? `smoothstep(.5,.66, N(vWP.xz*.031).r*.7 + N(vWP.xz*.09).b*.3 + (uWet-1.)*.3)*uWet` : "0."};
          vec2 g = vec2(surfH(p+vec2(e,0.))-h0, surfH(p+vec2(0.,e))-h0)/e * ${bump.toFixed(2)} * (1.-pud*.95)*(1.-.55*uWet*up);
          ${ground && kind !== "grass" && kind !== "sand" ? `if (uRain > .01) { // ondas de gotas
            vec2 q = vWP.xz*1.1, ci = floor(q), cf = fract(q)-.5; float rn = fract(sin(dot(ci,vec2(41.3,289.1)))*43758.5);
            float tt = fract(uTime*.9+rn), rr = length(cf), wv = sin((rr-tt*.5)*46.)*smoothstep(.09,.0,abs(rr-tt*.5))*(1.-tt);
            g += normalize(cf+1e-4)*wv*.35*uRain*uWet;
          }` : ""}
          vec3 gw = an.y > .7 ? vec3(g.x,0.,g.y) : an.x > an.z ? vec3(0.,g.y,g.x) : vec3(g.x,g.y,0.);
          wn = normalize(wn - gw);
          normal = normalize(mat3(viewMatrix)*wn);
          float wet = uWet*mix(.45,1.,up);
          diffuseColor.rgb *= mix(1., mix(.62,.38,pud), wet);
          roughnessFactor = mix(roughnessFactor, mix(${ground ? ".34" : ".28"},.05,pud), wet);
          ${ground ? `
          vec3 vd = normalize(vWP - cameraPosition), rd = reflect(vd, wn); rd.y = abs(rd.y)+.001;
          float fr = .06 + .94*pow(1.-max(dot(-vd,wn),0.),4.), gl = uWet*(.3+.7*pud)*${kind === "grass" || kind === "sand" ? ".3" : "1."};
          if (uLampOn > .01) for (int i=0;i<${U.uLamps.value.length};i++){
            vec3 L = uLamps[i]-vWP; float d2 = dot(L,L);
            if (d2 > 1600.) continue;
            totalEmissiveRadiance += diffuseColor.rgb*vec3(1.,.66,.34)*uLampOn*9.*max(dot(wn,L),0.)/(sqrt(d2)*(9.+d2));
            float tr = max(dot(L,rd),0.), ds = length((L-rd*tr)*vec3(1.,.35,1.));
            totalEmissiveRadiance += vec3(1.,.62,.3)*uLampOn*gl*.9*exp(-ds*ds*1.4)*(.25+fr);
          }
          if (uWet > .02){ float hit; vec3 tc = towerRefl(vWP, rd, hit); totalEmissiveRadiance += tc*hit*gl*(.12+fr)*.9; }` : ""}
        }`);
  };
  return mat;
}
