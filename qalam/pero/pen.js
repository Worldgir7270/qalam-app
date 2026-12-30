import * as THREE from 'three';
// Калам. Единица = полуширина корпуса; остриё в нуле, ось вверх по Y.
// Знак бренда получается сам: шестигранник, заточенный конусом, даёт три волны сверху.
const K = .53, LEAD = 1.04, END = 7.3, SEG = 144;
export const PEN_LENGTH = END;
const hex = a => { let s = 0; for (let i = 0; i < 6; i++) s += Math.max(0, Math.cos(a - Math.PI / 6 - i * Math.PI / 3)) ** 15; return s ** (-1 / 15); };
const tipR = d => d < .1 ? K * .1 * Math.sqrt(d / .1) : K * d;

function lathe(rings, color) {           // rings: [a => [радиус, высота]]
  const pos = [], col = [], idx = [], n = rings.length;
  rings.forEach((f, j) => { for (let i = 0; i < SEG; i++) { const a = i / SEG * Math.PI * 2, [r, y] = f(a); pos.push(Math.cos(a) * r, y, Math.sin(a) * r); if (color) { const c = color(a, j / (n - 1), i); col.push(c, c * .995, c * .985); } } });
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < SEG; i++) { const a = j * SEG + i, b = j * SEG + (i + 1) % SEG; idx.push(a, a + SEG, b, b, a + SEG, b + SEG); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
export function environment(renderer) {   // студия: длинные софтбоксы дают полосы на гранях
  const s = new THREE.Scene(); s.background = new THREE.Color(.055, .075, .15);
  const box = (w, h, x, y, z, c, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  box(7, 14, -9, 5, 7, '#fff8ef', 5.5); box(2.2, 16, 9, 2, 5, '#dfe9ff', 7); box(16, 4, 0, 11, 2, '#ffffff', 3.4);
  box(3, 14, 7, -3, -9, '#2CC9C0', 4.2); box(12, 3, -3, -10, 3, '#4b6fd8', 1.6); box(5, 5, 1, 1, 13, '#ffffff', .9);
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(s, .025, .1, 60).texture; p.dispose();
  s.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); return t;
}
export class Pen {
  constructor() {
    this.group = new THREE.Group(); this.body = new THREE.Group(); this.group.add(this.body);
    const cut = a => hex(a) / K, add = (g, m, o = 0) => { const x = new THREE.Mesh(g, m); m.transparent = true; x.renderOrder = 5 + o; x.frustumCulled = false; this.body.add(x); return x; };
    this.lacquer = new THREE.MeshPhysicalMaterial({ color: '#1b2852', roughness: .38, metalness: .08, clearcoat: 1, clearcoatRoughness: .09, envMapIntensity: 1.05 });
    this.wood = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .72, vertexColors: true, envMapIntensity: .8 });
    this.lead = new THREE.MeshStandardMaterial({ color: '#2CC9C0', roughness: .28, metalness: .1, emissive: '#0c8d86', emissiveIntensity: .3 });
    this.white = new THREE.MeshStandardMaterial({ color: '#f4f6fb', roughness: .4 });
    const rows = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, grain = Array.from({ length: SEG }, () => .93 + rnd() * .07);
    add(lathe(rows(26, t => () => [tipR(LEAD * t ** 1.3), LEAD * t ** 1.3])), this.lead);
    add(lathe(rows(18, t => a => { const d = LEAD + (cut(a) - LEAD) * t; return [K * d + (t === 0 ? .006 : 0), d]; }), (a, t, i) => grain[i] * (.97 + .03 * t)), this.wood);
    const lip = .02, R = a => hex(a) + lip;
    add(lathe([a => [hex(a) - .004, cut(a)], a => [R(a) - .004, cut(a) + .008], a => [R(a), cut(a) + .03], ...rows(6, t => a => [R(a), cut(a) + .06 + (END - .42 - cut(a) - .06) * t])]), this.lacquer);
    add(lathe([a => [R(a) - .002, END - .42], a => [R(a) + .012, END - .41], a => [R(a) + .012, END - .3], a => [R(a) - .002, END - .29]]), this.white);
    add(lathe([a => [R(a), END - .29], a => [R(a), END - .07], a => [R(a) - .025, END - .02], a => [R(a) - .08, END]]), this.lacquer);
    add(lathe([a => [R(a) - .08, END], () => [.42, END - .03]]), this.white);
    add(lathe([() => [.42, END - .03], () => [.3, END + .02], () => [.001, END + .05]]), this.lead);
    // Тиснение на грани
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; this.cv = cv;
    this.tex = new THREE.CanvasTexture(cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    const foil = new THREE.Mesh(new THREE.PlaneGeometry(3, .75), new THREE.MeshStandardMaterial({ map: this.tex, transparent: true, roughness: .3, metalness: .25, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }));
    foil.matrixAutoUpdate = false; foil.matrix.makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1)).setPosition(0, 4.55, 1 + lip + .006); foil.renderOrder = 6; this.body.add(foil);
    this.stamp();
    // Свечение грифеля
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uI: { value: 1 } },
      vertexShader: 'varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec2 v;uniform float uI;void main(){float d=length(v);float a=pow(max(0.,1.-d),2.6);gl_FragColor=vec4(vec3(.12,.78,.74)*a*uI,a*uI);}' }));
    this.halo.renderOrder = 7; this.halo.frustumCulled = false;
  }
  stamp() {
    const x = this.cv.getContext('2d'); x.clearRect(0, 0, 1024, 256); x.fillStyle = '#fff'; x.textBaseline = 'middle';
    x.font = '800 150px Manrope, sans-serif'; x.fillText('Qalam', 250, 132);
    x.save(); x.translate(70, 40); x.scale(2.7, 2.7); x.fill(new Path2D('M5 9A9.6 9.6 0 0 0 22.33 9 9.6 9.6 0 0 0 39.67 9 9.6 9.6 0 0 0 57 9L33.6 56.2Q32 59 30.4 56.2Z')); x.fillStyle = '#2CC9C0'; x.fill(new Path2D('M21.5 32.5Q32 26.5 42.5 32.5L32 52Z')); x.restore();
    this.tex.needsUpdate = true;
  }
}
/** Голос: пять нитей сходятся в торец пера. */
export class Voice {
  constructor() {
    const N = 110, S = 5, pos = [], idx = [];
    for (let s = 0; s < S; s++) for (let i = 0; i <= N; i++) { pos.push(i / N, -1, s, i / N, 1, s); if (i < N) { const b = (s * (N + 1) + i) * 2; idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.u = { uE: { value: new THREE.Vector3() }, uAx: { value: new THREE.Vector3(0, 1, 0) }, uR: { value: 60 }, uT: { value: 0 }, uAmp: { value: 0 }, uA: { value: 0 }, uPaper: { value: 0 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u, vertexShader: /* glsl */`
      uniform vec3 uE,uAx; uniform float uR,uT,uAmp; varying float vA; varying float vS; varying float vE;
      vec3 at(float t, float s){
        vec3 side = normalize(cross(uAx, vec3(0.,0.,1.))), up = normalize(cross(side,uAx));
        float env = smoothstep(0.,.13,t); float x = t*13. + uT*7.;
        float w = sin(x*1.0 + s*1.3)*.6 + sin(x*2.3 - s*2.1)*.32 + sin(x*4.7 + s*.8)*.2*uAmp;
        float pulse = .55 + .45*sin(t*5. + uT*3.1 + s*.4);
        float a = env*(.34 + uAmp*1.1)*uR*w*pulse + env*(s-2.)*uR*.17;
        return uE + uAx*(t*uR*9. + .03*uR) + side*(a - t*t*uR*2.) + up*(env*sin(x*.8+s)*uR*.35);
      }
      void main(){
        float t = position.x, s = position.z; vec4 p = viewMatrix*vec4(at(t,s),1.), q = viewMatrix*vec4(at(t+.004,s),1.);
        vec2 d = normalize(q.xy/-q.z - p.xy/-p.z + vec2(1e-6,0.)); float w = uR*mix(.05,.022,abs(s-2.)/2.)*(1.+.6*uAmp);
        p.xy += vec2(-d.y,d.x)*position.y*w; vA = smoothstep(1.,.35,t); vS = s; vE = position.y; gl_Position = projectionMatrix*p; }`,
      fragmentShader: /* glsl */`uniform float uA,uPaper; varying float vA; varying float vS; varying float vE;
      void main(){ float c = abs(vS-2.)/2.; vec3 col = mix(vec3(.45,.95,.91), vec3(.16,.62,.78), c); col = mix(col, vec3(.1,.68,.65), uPaper); gl_FragColor = vec4(col, vA*uA*(1.-.45*c)*(1.-smoothstep(.5,1.,abs(vE)))); }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
  }
}
/** Плита со скруглёнными углами: клавиша, экран и основание Mac. */
export function slab(w, h, r, depth, bevel, mat) {
  const x = w / 2 - bevel, y = h / 2 - bevel, q = Math.max(1, r - bevel), s = new THREE.Shape();
  s.moveTo(-x + q, -y); s.lineTo(x - q, -y); s.absarc(x - q, -y + q, q, -Math.PI / 2, 0); s.lineTo(x, y - q); s.absarc(x - q, y - q, q, 0, Math.PI / 2); s.lineTo(-x + q, y); s.absarc(-x + q, y - q, q, Math.PI / 2, Math.PI); s.lineTo(-x, -y + q); s.absarc(-x + q, -y + q, q, Math.PI, Math.PI * 1.5);
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: Math.max(.1, depth - 2 * bevel), bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 10 }), mat);
  m.geometry.translate(0, 0, bevel); mat.transparent = true; m.renderOrder = 3; return m;
}
