import * as THREE from 'three';
// Стол и лист: ночь, бумага, край листа по форме знака, тени и свет от грифеля. Один полноэкранный проход.
function fibres() {
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), im = x.createImageData(n, n);
  let s = 11; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < n * n; i++) { const v = 128 + (r() - .5) * 46; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; } x.putImageData(im, 0, 0);
  x.lineWidth = .8; for (let i = 0; i < 520; i++) { x.strokeStyle = r() > .5 ? '#ffffff30' : '#00000024'; const a = r() * n, b = r() * n, t = r() * 6.3, l = 5 + r() * 15; for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { x.beginPath(); x.moveTo(a + ox, b + oy); x.quadraticCurveTo(a + ox + Math.cos(t) * l, b + oy + Math.sin(t) * l, a + ox + Math.cos(t + .8) * l * 1.7, b + oy + Math.sin(t + .8) * l * 1.7); x.stroke(); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
export function surface() {
  const V = () => new THREE.Vector4();
  const u = { uTex: { value: fibres() }, uW: { value: 1 }, uView: { value: V() }, uEdge: { value: V() }, uTip: { value: V() }, uEnd: { value: V() }, uGlow: { value: V() }, uDot: { value: V() }, uPx: { value: 1 },
    uBox: { value: [V(), V(), V(), V()] }, uBoxH: { value: [V(), V(), V(), V()] } };
  const mat = new THREE.ShaderMaterial({ uniforms: u, depthTest: false, depthWrite: false, vertexShader: /* glsl */`
    uniform vec4 uView; varying vec2 P; void main(){ P = uView.xy + (position.xy*vec2(.5,-.5)+.5)*uView.zw; gl_Position = vec4(position.xy,0.,1.); }`,
  fragmentShader: /* glsl */`
    precision highp float; varying vec2 P;
    uniform sampler2D uTex; uniform float uW,uPx; uniform vec4 uView,uEdge,uTip,uEnd,uGlow,uDot,uBox[4],uBoxH[4];
    // uEdge: верх листа, низ боков, y острия, длина грифеля
    const vec2 SH = vec2(.52,.74);
    float top(float x){ float c = uW/3., r = .554*c, q = mod(x,c)-.5*c; return uEdge.x + sqrt(max(r*r-q*q,0.)) - sqrt(r*r-.25*c*c); }
    float sheet(vec2 p){ // >0 внутри листа, примерно в пикселях
      float a = p.y - top(p.x); float m = abs(p.x-.5*uW)/(.5*uW); float s = (uEdge.z-uEdge.y);
      float yb = uEdge.z + s*.035 - s*sqrt(m*m+.0012); float n = 1./sqrt(1.+pow(s/(.5*uW),2.));
      return min(a, (yb-p.y)*n); }
    float rbox(vec2 p, vec4 b, float r){ vec2 q = abs(p-b.xy)-b.zw+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
    void main(){
      float tx = texture2D(uTex, P/300.).r - .5, tx2 = texture2D(uTex, P/97.).r - .5;
      vec2 uv = (P-uView.xy)/uView.zw;
      float e = sheet(P), in_ = smoothstep(-.7*uPx,.7*uPx,e);
      // ночь
      vec3 night = mix(vec3(.075,.125,.285), vec3(.036,.066,.165), smoothstep(-.1,1.05,uv.y*.75 + abs(uv.x-.62)*.6));
      night += tx*.018 + tx2*.012;
      float under = sheet(P - vec2(14.,22.)); night *= 1. - .5*smoothstep(-34.,26.,under)*(1.-in_);
      night *= 1. - .22*smoothstep(-90.,0.,e);
      // бумага
      vec3 pap = vec3(.985,.989,.997) + tx*.055 + tx2*.03;
      pap *= 1. - .05*length(uv-vec2(.35,.3));
      pap *= 1. - .10*exp(-max(e,0.)/5.) ; pap += .05*exp(-abs(e-2.)/1.2);
      // грифель листа, как в знаке
      float lw = uEdge.w*.5*uW/(uEdge.z-uEdge.y); float ly = uEdge.z - uEdge.w - (1.-pow((P.x-.5*uW)/lw,2.))*uEdge.w*.24;
      float ld = smoothstep(-.7*uPx,.7*uPx,P.y-ly)*step(uEdge.y,P.y);
      pap = mix(pap, vec3(.173,.788,.753)*(1.+.12*(uv.x-.5)) + tx*.03, ld);
      vec3 c = mix(night, pap, in_);
      // тени предметов
      float sh = 0.;
      for(int i=0;i<4;i++){ float h = uBoxH[i].x; if(h<.5) continue; vec4 b = uBox[i]; float d = rbox(P - SH*h*.9, b, uBoxH[i].y); float s = 1.-smoothstep(-h*.8, h*1.5, d); sh = max(sh, s*.42);
        float d2 = rbox(P, b, uBoxH[i].y); sh = max(sh, .4*exp(-max(d2,0.)/5.)); }
      // тень пера: чем выше корпус над листом, тем мягче край
      vec2 a = uTip.xy + SH*uTip.z, b = uEnd.xy + SH*uEnd.z, ab = b-a; float L2 = max(dot(ab,ab),1.);
      float un = dot(P-a,ab)/L2, t = clamp(un,0.,1.); float R = uTip.w, dl = t*7.3, hw = min(R, dl*.53*R), h = mix(uTip.z,uEnd.z,t);
      float pn = 1.5 + h*.30, d = length(P-a-ab*t);
      float ps = smoothstep(hw+pn, hw-pn, d) * min(1., (hw+1.)/(hw*.4+pn*.55+1.)) * uEnd.w;
      sh = 1.-(1.-sh)*(1.-ps*.46);
      c = mix(c*(1.-sh), c*mix(vec3(1.),vec3(.52,.62,.86),clamp(sh*1.7,0.,1.)), in_*.85);
      // свет грифеля на поверхности
      float g = length((P-uGlow.xy)*vec2(1.,1.08)); float gl = exp(-g*g/(uGlow.z*uGlow.z)) + .45*exp(-g/(uGlow.z*1.8));
      c += vec3(.05,.42,.42)*gl*uGlow.w*(1.-in_*.86);
      // круги от точки
      float r0 = length(P-uDot.xy); for(int i=0;i<3;i++){ float q = uDot.w - float(i)*.26; if(q>0.&&q<1.5){ float rr = q*uDot.z; c += vec3(.12,.62,.6)*exp(-pow((r0-rr)/(2.+q*7.),2.))*(1.-q/1.5)*.9; } }
      gl_FragColor = vec4(c + (fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5)-.5)/255., 1.);
    }` });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); m.frustumCulled = false; m.renderOrder = 0; m.u = u; return m;
}
