import * as THREE from 'three';
// Чернила: каждый отрезок линии — экземпляр капсулы, всё вместе рисуется одним вызовом.
// Координаты страницы: x вправо, y вниз. Три набора точек (A→B→C) дают переплавку букв.
const vert = /* glsl */`
precision highp float;
attribute vec4 sa, sb, sc;   // отрезок в трёх состояниях
attribute vec4 sk;           // k0, k1, полуширина0, полуширина1
attribute vec4 sm;           // группа переплавки, x буквы, сухой цвет, рождение
uniform float uHead, uPx, uTime; uniform vec4 uFront; uniform float uSoft;
varying vec2 vL; varying vec4 vS; varying vec3 vI; varying vec2 vDir;
void main(){
  float f1 = sm.x < .5 ? 0. : (sm.x < 1.5 ? uFront.x : uFront.z);
  float f2 = sm.x < 1.5 ? -1e6 : uFront.w;
  float a = smoothstep(0.,1.,(f1 - sm.y)/uSoft), b = smoothstep(0.,1.,(f2 - sm.y)/uSoft);
  vec4 s = mix(mix(sa, sb, a), sc, b);
  float cut = clamp((uHead - sk.x)/max(sk.y - sk.x, 1e-4), 0., 1.);
  vec2 p0 = s.xy, p1 = s.xy + (s.zw - s.xy)*cut;
  vec2 d = p1 - p0; float len = length(d); vec2 t = len > 1e-3 ? d/len : vec2(1.,0.);
  float w0 = sk.z, w1 = sk.w;
  float life = 1.;
  if (sm.w > 0.) { life = clamp(1. - (uTime - sm.w)/1.1, 0., 1.); w0 *= life; w1 *= life; }
  float pad = max(w0,w1) + 1.5*uPx;
  vec2 q = vec2(mix(-pad, len + pad, position.x), position.y*pad);
  vec2 P = p0 + t*q.x + vec2(-t.y,t.x)*q.y;
  bool on = uHead > sk.x && max(w0,w1) > .05;
  vL = q; vS = vec4(len, w0, w1, 0.); vI = vec3(uHead - mix(sk.x, sk.y, position.x), sm.x > .5 && sm.x < 1.5 ? sm.z*a : sm.z, max(a*(1.-a), b*(1.-b))*4.); vDir = t;
  gl_Position = on ? projectionMatrix*viewMatrix*vec4(P.x, -P.y, 0., 1.) : vec4(2.,2.,2.,1.);
}`;
const frag = /* glsl */`
precision highp float;
uniform float uPx, uWet; varying vec2 vL; varying vec4 vS; varying vec3 vI; varying vec2 vDir;
void main(){
  float t = clamp(vL.x/max(vS.x,1e-3), 0., 1.); vec2 r = vec2(vL.x - t*vS.x, vL.y);
  float w = mix(vS.y, vS.z, t), d = length(r) - w;
  float al = 1. - smoothstep(-.6*uPx, .6*uPx, d); if (al < .01) discard;
  float wet = max(exp(-max(vI.x,0.)/uWet), vI.z*.85);
  vec3 tif = vec3(.173,.788,.753), navy = vec3(.063,.106,.239);
  vec3 dry = vI.y < 1.5 ? mix(tif, navy, clamp(vI.y,0.,1.)) : vec3(.955,.97,1.);
  vec3 c = mix(dry, tif, wet);
  // капля лежит на бумаге горкой: блик сверху слева
  float u = clamp(vL.y/max(w,.01),-1.,1.); vec2 n = vec2(-vDir.y,vDir.x)*u;
  float h = sqrt(max(0., 1. - dot(n,n))); vec3 N = normalize(vec3(n.x, n.y, h + .25));
  float lam = dot(N, normalize(vec3(-.45,-.6,.75)));
  float g = max(1. - clamp(vI.y,0.,1.), wet); 
  c *= mix(1., .84 + .22*lam, g);
  c += g*.55*pow(max(dot(N, normalize(vec3(-.32,-.5,1.))),0.), 26.)*smoothstep(1.6,3.2,w);
  gl_FragColor = vec4(c, al);
}`;
export class Ink {
  constructor(max, { wet = 90, soft = 150 } = {}) {
    this.max = max; this.n = 0;
    const g = this.geo = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = {}; for (const k of ['sa', 'sb', 'sc', 'sk', 'sm']) { const b = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, b); this.a[k] = b; }
    g.instanceCount = 0;
    this.u = { uHead: { value: 1e9 }, uPx: { value: 1 }, uTime: { value: 0 }, uWet: { value: wet }, uFront: { value: new THREE.Vector4(-1e6, -1e6, -1e6, -1e6) }, uSoft: { value: soft } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: this.u, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
  }
  clear() { this.n = 0; }
  seg(A, B, C, k0, k1, w0, w1, group = 0, gx = 0, dry = 0, born = 0, at = this.n++) {
    if (at >= this.max) { this.n = this.max; return; }
    const i = at * 4, { sa, sb, sc, sk, sm } = this.a, put = (b, x, y, z, w) => { const r = b.array; r[i] = x; r[i + 1] = y; r[i + 2] = z; r[i + 3] = w; };
    put(sa, A[0], A[1], A[2], A[3]); put(sb, B[0], B[1], B[2], B[3]); put(sc, C[0], C[1], C[2], C[3]); put(sk, k0, k1, w0, w1); put(sm, group, gx, dry, born);
  }
  touch() { for (const k in this.a) this.a[k].needsUpdate = true; this.geo.instanceCount = this.n; }
}
