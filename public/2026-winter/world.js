// 海報的世界。狐狸、頭盔、手把、花來自海報原檔，草坡和紅日是為了網頁重做的輕量版。
// 每個材質都有「成品」和「線框」兩種樣子，切換由 uR（從狐狸往外擴散的半徑）
// 和 uT（游標帶著的三角碎片）決定。網頁沒有這個檔案也能正常使用。
import * as T from './vendor/three.module.min.js';
import { Tris, poseFox, codeLines, hex } from './models.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t * t * (3 - 2 * t);
const rnd = seed => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const patchGLSL = n => `uniform vec4 uP[${n}];float broken(vec2 q){for(int i=0;i<${n};i++){vec4 p=uP[i];if(p.z<=0.)continue;float d=length((q-p.xy)*vec2(1.,.8));d*=1.+.16*sin(q.x*3.1+q.y*2.3)+.1*sin(q.y*5.7-q.x*1.9);if(d<p.z&&d>p.w*p.z*1.4-.02)return 1.;}return 0.;}
`;
const COMMON = `
uniform vec2 uT[6]; uniform float uR; uniform float uPx; uniform float uTime;
float sd(vec2 p,vec2 a,vec2 b){return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);}
bool tri(vec2 p,vec2 a,vec2 b,vec2 c){float x=sd(p,a,b),y=sd(p,b,c),z=sd(p,c,a);return (x>0.&&y>0.&&z>0.)||(x<0.&&y<0.&&z<0.);}
bool wire(vec3 w){vec2 p=gl_FragCoord.xy;float d=length(w.xy-vec2(0.,2.2))+.45*sin(w.x*2.1+w.y*1.7)+.25*sin(w.y*5.);
  return d>uR||tri(p,uT[0],uT[1],uT[2])||tri(p,uT[3],uT[4],uT[5]);}
float edge(vec3 b,float w){vec3 a=b/max(fwidth(b),vec3(1e-6));return 1.-smoothstep(w*uPx,w*uPx+1.,min(a.x,min(a.y,a.z)));}
`;

const mesh = (t, mat) => { const g = new T.BufferGeometry(); for (const [n, a] of [['position', t.p], ['col', t.c], ['bary', t.b]]) g.setAttribute(n, new T.Float32BufferAttribute(a, 3)); const m = new T.Mesh(g, mat); m.frustumCulled = false; return m; };

export async function createWorld(canvas, { exhibits, catSrc }) {
  const works = exhibits.filter(e => !e.soon), NP = Math.min(24, Math.max(8, works.length)), PATCH = patchGLSL(NP); // exhibits 含還沒有作品的碎片，草坡和花只算真的有的
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = T.LinearSRGBColorSpace;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, .1, 200);
  const far = () => [0, 1, 2].map(i => new T.Vector2(-9e4 + (i === 1 ? 9 : 0), -9e4 + (i === 2 ? 9 : 0)));
  const U = { uT: { value: [...far(), ...far()] }, uR: { value: 0 }, uP: { value: Array.from({ length: NP }, () => new T.Vector4(0, 0, 0, 1)) }, // 每塊草坡：中心 x、z、大小、修好了多少
     uPx: { value: 1 }, uTime: { value: 0 }, uWind: { value: 1 } };
  const mat = (vs, fs, extra = {}, o = {}) => new T.ShaderMaterial({ uniforms: { ...U, ...extra }, vertexShader: vs, fragmentShader: COMMON + fs, side: T.DoubleSide, ...o });

  const VS = `attribute vec3 col,bary;varying vec3 vC,vB,vW;void main(){vC=col;vB=bary;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
  const solid = (line, fill, w) => mat(VS, `varying vec3 vC,vB,vW;uniform vec3 uL,uF;void main(){if(wire(vW)){float e=edge(vB,${w.toFixed(2)});gl_FragColor=vec4(mix(uF,uL,e),1.);}else gl_FragColor=vec4(vC,1.);}`, { uL: { value: hex(line) }, uF: { value: hex(fill) } });

  /* 地形 */
  let slopeL = .1, slopeR = .06;
  const ridge = x => (x < 0 ? -slopeL * x : -slopeR * x) + .05 * Math.sin(x * 1.7) + .06 * Math.sin(x * .6 + 2) - .05 + .32 * Math.exp(-((x + 2.9) ** 2) / 1.2);
  const ground = (x, z) => ridge(x) + (z < 0 ? z * .7 : -.3 * z - .012 * z * z);

  /* 狐狸 */
  const foxMesh = mesh(new Tris().add('fox'), solid('#ffd48c', '#5c452c', 1.1)), foxPos = foxMesh.geometry.attributes.position, foxRest = foxPos.array.slice();
  foxPos.setUsage(T.DynamicDrawUsage); scene.add(foxMesh);
  const headset = mesh(new Tris().add('headset'), solid('#ffd48c', '#1a1430', .8)), gamepad = mesh(new Tris().add('gamepad'), solid('#ffd48c', '#1a1430', .7));
  headset.renderOrder = gamepad.renderOrder = 2; scene.add(headset, gamepad);

  /* 色帶上的程式碼：畫在 canvas 上當貼圖，開場時一行一行打出來 */
  const codeCv = document.createElement('canvas'), codeTex = new T.CanvasTexture(codeCv); codeTex.colorSpace = T.NoColorSpace; codeTex.generateMipmaps = false; codeTex.minFilter = T.LinearFilter;
  const total = codeLines.reduce((n, l) => n + l.reduce((k, t) => k + t[0].length, 1), 0); let typed = -1, codeGeo = null;
  function drawCode(p) { const want = p >= 1 ? total : Math.floor(p * total / 5) * 5; if (want === typed || !codeGeo) return; typed = want; const { w, h, top, k } = codeGeo, x = codeCv.getContext('2d'); let left = want; x.clearRect(0, 0, w, h);
    const fs = Math.max(w / 17.5, 7.5 * k), lh = fs * 1.56, cw = (x.font = `${fs}px ui-monospace,Consolas,Menlo,"DejaVu Sans Mono",monospace`, x.measureText('0').width);
    for (let i = 0; i < codeLines.length && left > 0; i++) { let cx = fs * .7; const y = top + lh * (i + .95); for (const [s, c] of codeLines[i]) { if (left <= 0) break; const q = s.slice(0, left); left -= s.length; x.fillStyle = c; x.fillText(q, cx, y); cx += cw * s.length; } if (left <= 0 && p < 1) { x.fillStyle = '#f1eef4'; x.fillRect(cx + 1, y - fs * .8, cw * .8, fs); } left--; }
    codeTex.needsUpdate = true; }

  /* 背景：紙、色帶、紅日 */
  const flat = (z, w, h, body, extra) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), mat(`varying vec2 vUv;varying vec3 vW;void main(){vUv=uv;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    `varying vec2 vUv;varying vec3 vW;
     float h1(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
     float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
     ${body}`, extra)); m.position.z = z; m.frustumCulled = false; scene.add(m); return m; };
  const paper = flat(-9, 400, 220, `void main(){vec2 p=gl_FragCoord.xy/uPx;
     if(wire(vW)){vec2 g=abs(fract(vW.xy/2.)-.5);float d=min(g.x,g.y);float l=1.-smoothstep(0.,fwidth(vW.x)*.75,d);gl_FragColor=vec4(mix(vec3(.043,.035,.078),vec3(.13,.16,.26),l*.55),1.);return;}
     float n=ns(p*vec2(.12,.35))*.5+ns(p*vec2(.4,.9)+7.)*.35+h1(floor(p))*.15;gl_FragColor=vec4(vec3(.929,.910,.878)+(n-.5)*.035,1.);}`);
  const band = flat(-7, 1, 1, `uniform sampler2D uM;void main(){vec4 t=texture2D(uM,vUv);
     if(wire(vW)){vec2 e=min(vUv,1.-vUv)/fwidth(vUv);float b=1.-smoothstep(uPx,2.*uPx,e.x);gl_FragColor=vec4(mix(vec3(.05,.045,.10),vec3(.55,.9,.94),max(t.a*.85,b*.8)),1.);return;}
     gl_FragColor=vec4(mix(vec3(.286,.270,.337),t.rgb,t.a*.92),1.);}`, { uM: { value: codeTex } });
  const sun = flat(-4, 1, 1, `void main(){vec2 q=vUv*2.-1.;float r=length(q),f=fwidth(r),al=1.-smoothstep(1.-f*1.2,1.,r);if(r>1.)discard;
     if(wire(vW)){float e=smoothstep(1.-f*3.*uPx,1.-f*2.*uPx,r);float s=1.-smoothstep(1.,2.,abs(q.x-q.y)/fwidth(q.x)/uPx);float k=max(e,0.);if(k<.5)discard;gl_FragColor=vec4(1.,.45,.40,1.);return;}
     float g=clamp(dot(q,vec2(.62,-.62))*.75+.02,0.,1.);gl_FragColor=vec4(mix(vec3(.675,.224,.224),vec3(.612,.318,.471),g),al);}`);
  sun.material.transparent = true; sun.renderOrder = -1;

  /* 坡面 */
  const hillMat = mat(PATCH + `attribute vec3 col,bary,cen;varying vec3 vC,vB,vW;varying float vP;void main(){vC=col;vB=bary;vW=position;vP=broken(cen.xz);gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    `varying vec3 vC,vB,vW;varying float vP;void main(){bool l=wire(vW);if(l||vP>.5){float e=edge(vB,.7);gl_FragColor=vec4(mix(vec3(.043,.035,.078),l?vec3(.41,.79,.82):vec3(.22,.48,.56),e),1.);}else gl_FragColor=vec4(vC,1.);}`), bladeCols = { // 從海報草地的顏色挑的
    o: ['#ec7e45', '#f08145', '#f89350', '#fa9550'], m: ['#d06965', '#cd6961', '#975997', '#935593'], p: ['#5d4bac', '#5545a6', '#5045a2', '#594baa', '#503fa0'], d: ['#45389b', '#453897', '#3f388e', '#5045a2'] };
  for (const k in bladeCols) bladeCols[k] = bladeCols[k].map(hex);
  let hill = null, blades = null, plants = null;
  const vn = (x, y) => Math.sin(x * 1.3 + 1.7 * Math.sin(y * .9)) * .5 + Math.sin(x * 2.9 + y * 2.1 + 4) * .3 + Math.sin(x * .45 - y * 1.6) * .35;

  const bladeMat = mat(PATCH + `varying float vP;attribute vec3 aP,aC;attribute vec4 aS;varying vec3 vC,vW;varying float vK;uniform float uTime,uWind;
    void main(){float a=aS.x+(sin(uTime*1.25+aP.x*.7+aS.w*2.)*.10+sin(uTime*2.7+aP.x*2.3+aS.w*6.)*.045)*uWind;vec2 d=vec2(cos(a),sin(a)),n=vec2(-d.y,d.x);
    vec3 p=aP+vec3(d*position.y*aS.y+n*position.x*aS.z,0.);p.x+=(position.y*position.y)*aS.y*.16;vC=aC;vP=broken(aP.xz);vK=fract(aS.w*7.3);vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    `varying vec3 vC,vW;varying float vK,vP;void main(){bool l=wire(vW);if(l||vP>.5){if(vK>(l?.17:.11))discard;gl_FragColor=vec4(vK<.02?vec3(1.,.83,.55):l?vec3(.62,.94,.95):vec3(.36,.68,.74),1.);}else gl_FragColor=vec4(vC,1.);}`);

  /* 訪客種的花：一種模型，每件作品一個顏色 */
  const FMAX = 320, flowerT = new Tris().add('tulipA'), fg = new T.InstancedBufferGeometry(), shade = []; { let top = 0; const lum = i => flowerT.c[i] * .3 + flowerT.c[i + 1] * .5 + flowerT.c[i + 2] * .2;
    for (let i = 0; i < flowerT.c.length; i += 3) top = Math.max(top, lum(i)); for (let i = 0; i < flowerT.c.length; i += 3) { const l = lum(i) / top; shade.push(l < .55 ? -1 : l); } }
  fg.setAttribute('position', new T.Float32BufferAttribute(flowerT.p, 3)); fg.setAttribute('bary', new T.Float32BufferAttribute(flowerT.b, 3)); fg.setAttribute('sh', new T.Float32BufferAttribute(shade, 1));
  const fP = new T.InstancedBufferAttribute(new Float32Array(FMAX * 4), 4), fC = new T.InstancedBufferAttribute(new Float32Array(FMAX * 3), 3), fB = new T.InstancedBufferAttribute(new Float32Array(FMAX), 1);
  fg.setAttribute('aP', fP); fg.setAttribute('aC', fC); fg.setAttribute('aB', fB); fg.instanceCount = 0;
  const flowers = new T.Mesh(fg, mat(`attribute vec3 bary,aC;attribute vec4 aP;attribute float sh,aB;uniform float uTime,uWind;varying vec3 vC,vB,vW;
    void main(){float g=clamp((uTime-aB)/1.1,0.,1.);g=1.-pow(1.-g,3.)*cos(g*7.);float h=position.y,s=aP.w*g;vec3 p=vec3(position.x,h,position.z)*s;p.x+=h*h*s*(.10*sin(uTime*1.2+aP.x*.9)+.05*sin(uTime*2.3+aP.x*3.))*uWind;p+=aP.xyz;
    vC=sh<0.?vec3(.43,.31,.62):aC*(.55+.45*sh);vB=bary;vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    `varying vec3 vC,vB,vW;void main(){if(wire(vW)){float e=edge(vB,1.);if(e<.4)discard;gl_FragColor=vec4(1.,.94,.72,1.);}else gl_FragColor=vec4(vC,1.);}`)); flowers.frustumCulled = false; flowers.renderOrder = 4; scene.add(flowers);
  const prog = works.map(() => 0), goal = works.map(() => 0); let counts = {}, planted = new Map(), clock = 0;
  const spots = (i, n) => { // 第 i 件作品的第 0 到 n-1 朵花放哪裡：固定的亂數，重開網頁位置也一樣
    const q = rnd(977 + i * 131), sh = L.shards, me = sh[i], cx = me.x + me.s / 2, cy = me.y + me.s * TH / 2, out = [], hid = (x, y) => sh.some(t => { const u = (x - t.x) / t.s, v = (y - t.y) / (t.s * TH); if (v < -.16 || v > 1.16) return false; const w = t.up ? v : 1 - v, m = .5 * clamp(w, 0, 1) + .05; return Math.abs(u - .5) < m || (Math.abs(u - .5) < .3 && (t.up ? v > .86 : v < .14)); });
    const u = clamp(L.foxH / 380, .62, 1.2);
    for (let k = 0; k < n; k++) { let sx = 0, z = .3, hpx = 0; for (let tr = 0; tr < (k ? 24 : 60); tr++) { sx = clamp(cx + (q() + q() - 1) * me.s * .72, 8, L.W - 8); const x0 = unX(sx, .3), top = scrY(ground(x0, .3), .3), sy = L.rows > 1 ? lerp(Math.max(top + 14, me.y - me.s * .32), Math.min(L.H - 6, me.y + me.s * 1.05), q()) : lerp(top + 8, q() < .75 ? me.y + 26 : L.H - 6, q()); hpx = (k ? 46 + q() * 26 : 92) * u; if (sy < top + 6) continue;
        let lo = 0, hi = 14; for (let b = 0; b < 14; b++) { const m = (lo + hi) / 2, x = unX(sx, m); scrY(ground(x, m), m) < sy ? lo = m : hi = m; } z = lo; if (!hid(sx + hpx * .1, sy - hpx * .8) && !hid(sx, sy - hpx * .45) && !(L.avoid || []).some(b => sx + hpx * .4 > b[0] && sx - hpx * .3 < b[2] && sy > b[1] && sy - hpx * 1.1 < b[3])) break; }
      const x = unX(sx, z); out.push([x, ground(x, z) - .04, z, hpx * (Dz - z) / F, sx, hpx]); } return out; };
  function plant(instant) { // 依瀏覽次數決定每種花畫幾朵；超過上限就按比例縮
    if (!L) return; const cap = L.W < 700 ? 110 : 240, ns = works.map((e, i) => Math.max(Math.floor(counts[e.id] || 0), goal[i] ? 1 : 0)), sum = ns.reduce((a, b) => a + b, 0), k = sum > cap ? cap / sum : 1;
    const all = []; works.forEach((e, i) => { const n = ns[i] && Math.max(1, Math.round(ns[i] * k)); if (n) spots(i, n).forEach((p, j) => { if (j || goal[i]) all.push([i, j, p]); }); });
    const next = new Map(); let late = 0; all.sort((a, b) => a[2][2] - b[2][2]).slice(0, FMAX).forEach(([i, j, p], n) => { const key = i + ':' + j, b = planted.get(key) ?? (instant ? -99 : clock + .25 + (j ? .12 * late++ : .5)); next.set(key, b); fP.setXYZW(n, p[0], p[1], p[2], p[3]); fC.setXYZ(n, ...hex(works[i].flower)); fB.setX(n, b); });
    planted = next; fg.instanceCount = next.size; fP.needsUpdate = fC.needsUpdate = fB.needsUpdate = true; dirty = true; }

  /* 海報裡飄著的小花瓣 */
  const mg = new T.InstancedBufferGeometry(), mt = new Tris().add('mote'), mR = rnd(5); mg.setAttribute('position', new T.Float32BufferAttribute(mt.p, 3)); mg.setAttribute('aM', new T.InstancedBufferAttribute(new Float32Array(Array.from({ length: 14 * 4 }, () => mR())), 4)); mg.instanceCount = 14;
  const motes = new T.Mesh(mg, mat(`attribute vec4 aM;uniform float uTime;varying vec3 vW;void main(){float t=uTime*(.10+.08*aM.z)+aM.w*20.;vec3 c=vec3(mix(9.,-13.,fract(t*.12+aM.x)),1.2+aM.y*5.+.35*sin(t*2.1),-1.5+aM.z*4.);float a=t*1.7;mat2 r=mat2(cos(a),-sin(a),sin(a),cos(a));vec3 p=position*.16;p.xy=r*p.xy;p+=c;vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    `varying vec3 vW;void main(){gl_FragColor=wire(vW)?vec4(.62,.94,.95,1.):vec4(.96,.70,.42,1.);}`)); motes.frustumCulled = false; scene.add(motes);

  /* 只在線框裡看得到的東西：編輯器的座標軸、碰撞框，和那隻貓 */
  const onlyWire = (geo, col, line) => { const o = new (line ? T.LineSegments : T.Mesh)(geo, mat(`varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`, `varying vec3 vW;uniform vec3 uL;void main(){if(!wire(vW))discard;gl_FragColor=vec4(uL,1.);}`, { uL: { value: hex(col) } })); o.frustumCulled = false; scene.add(o); return o; };
  { const bx = onlyWire(new T.EdgesGeometry(new T.BoxGeometry(2.1, 4.75, 1.5)), '#9be564', true); bx.position.set(.05, 2.2, 0);
    const t = onlyWire(new T.EdgesGeometry(new T.BoxGeometry(2.4, 1.9, 1.2)), '#9be564', true); t.position.set(-2.6, 1.3, 0);
    for (const [c, ax] of [['#ff5a4f', 0], ['#9be564', 1], ['#4fa3ff', 2]]) { const L = 1.5, s = [.07, .07, .07]; s[ax] = L; const m = onlyWire(new T.BoxGeometry(...s), c); m.position.setComponent(ax, L / 2); m.position.x += .1; m.position.y += 1.3; m.position.z += 1.15; } }
  const tex = src => new Promise(r => { if (!src) return r(null); const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  const catImg = await tex(catSrc); let cat = null;
  if (catImg) { const t = new T.Texture(catImg); t.needsUpdate = true; t.magFilter = T.NearestFilter; t.colorSpace = T.NoColorSpace;
    cat = new T.Mesh(new T.PlaneGeometry(1.03, 1), mat(`varying vec2 vUv;varying vec3 vW;void main(){vUv=uv;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`, `varying vec2 vUv;varying vec3 vW;uniform sampler2D uM;void main(){if(!wire(vW))discard;vec4 c=texture2D(uM,vUv);if(c.a<.5)discard;gl_FragColor=vec4(c.rgb,1.);}`, { uM: { value: t } })); cat.frustumCulled = false; scene.add(cat); }

  /* 作品碎片（只在開場用，結束後換成網頁上的按鈕） */
  const TH = .8660254, shards = [];
  async function makeShard(ex, up) {
    const W = 640, H = Math.round(W * TH), draw = async kind => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
      const p = up ? [[0, H], [W, H], [W / 2, 0]] : [[0, 0], [W, 0], [W / 2, H]]; x.beginPath(); p.forEach((q, i) => x[i ? 'lineTo' : 'moveTo'](...q)); x.closePath(); x.clip();
      const cover = (im, fx = .5, fy = .5) => { const s = Math.max(W / im.width, H / im.height) * 1.08, w = im.width * s, h = im.height * s; x.drawImage(im, clamp(W / 2 - w * fx, W - w, 0), clamp(H / 2 - h * fy, H - h, 0), w, h); };
      x.fillStyle = '#0b0914'; x.fillRect(0, 0, W, H); const mo = await tex(ex.motif), im = kind ? await tex(ex.image) : null;
      if (im && ex.cutout) { x.fillStyle = ex.backdrop; x.fillRect(0, 0, W, H); const h = H * 1.12, w = im.width * h / im.height; x.drawImage(im, (W - w) / 2, -H * .06, w, h); } else if (im) { const f = (ex.focus || '50% 50%').match(/[\d.]+/g).map(v => v / 100); cover(im, f[0], f[1]); } else if (mo) cover(mo);
      x.lineWidth = 26; x.strokeStyle = '#b5f1fb'; x.stroke(); const t = new T.CanvasTexture(c); t.colorSpace = T.NoColorSpace; t.generateMipmaps = true; return t; };
    const [back, front] = [await draw(0), await draw(1)], g = new T.BufferGeometry(), s = up ? 1 : -1, v = [[-.5, -TH / 2 * s], [.5, -TH / 2 * s], [0, TH / 2 * s]];
    g.setAttribute('position', new T.Float32BufferAttribute(v.flatMap(q => [...q, 0]), 3)); g.setAttribute('uv', new T.Float32BufferAttribute(v.flatMap(q => [q[0] + .5, q[1] / TH + .5]), 2));
    const m = new T.Mesh(g, new T.ShaderMaterial({ side: T.DoubleSide, depthTest: false, transparent: true, uniforms: { a: { value: front }, b: { value: back }, k: { value: 0 }, o: { value: 1 } },
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`, fragmentShader: `uniform sampler2D a,b;uniform float k,o;varying vec2 vUv;void main(){gl_FragColor=vec4(k>.5?texture2D(a,vUv).rgb:texture2D(b,vec2(1.-vUv.x,vUv.y)).rgb,o);}` }));
    m.frustumCulled = false; m.renderOrder = 10; m.visible = false; scene.add(m); return m;
  }

  /* ── 版面：把海報的世界對到網頁座標 ── */
  const Dz = 16, camY = 3; let L = null, F = 1, px0 = 0, py0 = 0;
  const unX = (sx, z) => (sx - px0) * (Dz - z) / F, unY = (sy, z) => camY - (sy - py0) * (Dz - z) / F, scrY = (y, z) => py0 - (y - camY) * F / (Dz - z);
  function layout(l) {
    L = l; snap = true; const k = l.foxH / 4.6; F = Dz * k; px0 = l.foxX; py0 = l.foxY - camY * k;
    slopeL = clamp(l.rise / Math.max(80, l.foxX), .03, .3); slopeR = clamp(l.rise * .5 / Math.max(80, l.W - l.foxX), .02, .16);
    renderer.setSize(l.W, l.H, false); U.uPx.value = renderer.getPixelRatio();
    const put = (m, x, y, w, h) => { const z = m.position.z, s = (Dz - z) / F; m.scale.set(w * s, h * s, 1); m.position.x = unX(x + w / 2, z); m.position.y = unY(y + h / 2, z); };
    put(band, l.band[0], -l.H * .5, l.band[1], l.H * .5 + l.foxY); { const k = Math.max(1.5, renderer.getPixelRatio()), w = Math.round(l.band[1] * k), h = Math.round((l.H * .5 + l.foxY) * k); if (codeCv.width !== w || codeCv.height !== h) { codeCv.width = w; codeCv.height = h; codeTex.dispose(); } codeGeo = { w, h, top: l.H * .5 * k, k }; typed = -1; drawCode(playing ? 0 : 1); }
    put(sun, l.sun[0] - l.sun[2], l.sun[1] - l.sun[2], l.sun[2] * 2, l.sun[2] * 2);
    // 坡面網格
    if (hill) { scene.remove(hill, blades, plants); hill.geometry.dispose(); blades.geometry.dispose(); plants.geometry.dispose(); }
    const R = rnd(11), g = new Tris(), xs = [], zs = [-1.4, -.5, 0]; for (let x = -26; x <= 26; x += 1.05) xs.push(x); for (let z = .5; z < 14; z += .5 + z * .06) zs.push(z);
    const jig = {}, V = (i, j) => jig[i + ',' + j] ||= (() => { const x = xs[i] + (R() - .5) * .7, z = zs[j] + (j > 2 ? (R() - .5) * .35 : 0); return [x, ground(x, z), z]; })();
    const colAt = (v, n) => { const q = v / (l.foxH * .2) + n * .55; return q < .55 ? 'o' : q < 1.05 ? 'm' : q < 3.6 ? 'p' : 'd'; };
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) { const a = V(i, j), b = V(i + 1, j), c = V(i + 1, j + 1), d = V(i, j + 1);
      const col = p => { const key = p[2] <= 0 ? 'o' : colAt(scrY(p[1], p[2]) - scrY(ridge(p[0]), 0), vn(p[0], p[2])); return bladeCols[key][key === 'o' ? 2 : 1]; };
      g.tri(a, b, c, [col(a), col(b), col(c)]); g.tri(a, c, d, [col(a), col(c), col(d)]); }
    hill = mesh(g, hillMat); { const c = []; for (let i = 0; i < g.p.length; i += 9) for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) c.push((g.p[i + j] + g.p[i + 3 + j] + g.p[i + 6 + j]) / 3); hill.geometry.setAttribute('cen', new T.Float32BufferAttribute(c, 3)); } hill.renderOrder = 1; scene.add(hill);
    // 草：在畫面上平均撒，再反推回世界座標
    const area = l.W * (l.H - l.foxY), N = Math.round(clamp(area / (l.W < 700 ? 27 : 32), 6000, 23000)), P = new Float32Array(N * 3), C = new Float32Array(N * 3), S = new Float32Array(N * 4), items = [], u = clamp(l.foxH / 380, .6, 1.25);
    for (let i = 0; i < N; i++) {
      const side = i > N * .8, sx = side ? (R() < .3 ? lerp(-l.W * .35, -60, R()) : lerp(l.W, l.W * 1.7, R())) : lerp(-60, l.W + 30, R()), top = R() < .3; let lo = 0, hi = 14.4, x = 0;
      const v = top ? R() * l.foxH * .2 : R() * (l.H - l.foxY + l.rise * 1.3);
      for (let k = 0; k < 14; k++) { const z = (lo + hi) / 2; x = unX(sx, z); scrY(ground(x, z), z) - scrY(ridge(x), 0) < v ? lo = z : hi = z; }
      const z = lo, k = F / (Dz - z), n = vn(x, z) + (R() - .5) * .5, key = colAt(v, n), cs = bladeCols[key];
      items.push([x, ground(x, z) - .02, z, cs[Math.floor(R() * cs.length)], .5 + R() * .45 - (key === 'p' || key === 'd' ? .12 : 0), (30 + R() * 34) * u / k, (3.2 + R() * 3.6) * u / k, R()]);
    }
    items.sort((a, b) => a[2] - b[2]).forEach((q, i) => { P.set([q[0], q[1], q[2]], i * 3); C.set(q[3], i * 3); S.set([q[4], q[5], q[6], q[7]], i * 4); });
    const bg = new T.InstancedBufferGeometry(); bg.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, -.5, .35, 0, .5, .35, 0, -.5, .35, 0, 0, 1, 0, .5, .35, 0], 3));
    bg.setAttribute('aP', new T.InstancedBufferAttribute(P, 3)); bg.setAttribute('aC', new T.InstancedBufferAttribute(C, 3)); bg.setAttribute('aS', new T.InstancedBufferAttribute(S, 4)); bg.instanceCount = N;
    blades = new T.Mesh(bg, bladeMat); blades.frustumCulled = false; blades.renderOrder = 3; scene.add(blades);
    // 頭盔和手把：給畫面位置，算出該放在坡面哪裡
    const place = (m, [sx, v, w]) => { let lo = 0, hi = 14; for (let k = 0; k < 16; k++) { const z = (lo + hi) / 2, x = unX(sx, z); scrY(ground(x, z), z) - scrY(ridge(x), 0) < v ? lo = z : hi = z; } const x = unX(sx, lo), q = w / 2 * (Dz - lo) / F; m.scale.setScalar(q); m.position.set(x, ground(x, lo) + q * (m === headset ? .74 : .66), lo); };
    place(headset, l.headset); place(gamepad, l.gamepad);
    // 花
    const f = new Tris(), at = (sx, z) => { const x = unX(sx, z); return [x, ground(x, z) - .1, z]; }, s0 = l.foxH / 4.6;
    for (const [name, sx, z, h] of l.plants) { const a = at(sx, z), q = (Dz - z) / Dz * h; f.add(name, v => [a[0] + v[0] * q, a[1] + v[1] * q, a[2] + v[2] * q]); }
    plants = mesh(f, solid('#fff0b8', '#171126', 1.2)); plants.renderOrder = 2; scene.add(plants);
    if (cat) { const z = .1, x = unX(l.catX, z), h = l.foxH * .34 / s0; cat.scale.setScalar(h); cat.position.set(x, ridge(x) + h * .46, z); }
    // 每片碎片周圍有一塊還沒修好的草坡
    works.forEach((e, i) => { const t = l.shards[i], sx = t.x + t.s / 2, sy = t.y + t.s * TH * (t.up ? .6 : .4), p = U.uP.value[i]; if (!p) return; let lo = 0, hi = 14; for (let b = 0; b < 14; b++) { const m = (lo + hi) / 2, x = unX(sx, m); scrY(ground(x, m), m) < sy ? lo = m : hi = m; } p.set(unX(sx, lo), lo, t.s * (l.rows > 1 ? .5 : .56) * (Dz - lo) / F, prog[i]); });
    planted = new Map(); plant(true);
    if (!playing) finalCam(); dirty = true;
  }

  const pos = new T.Vector3(), look = new T.Vector3();
  function setCam(p, l, foc, kx, ky) { cam.position.copy(p); cam.up.set(0, 1, 0); cam.lookAt(l); cam.aspect = L.W / L.H; cam.fov = 2 * Math.atan(L.H / 2 / foc) * 180 / Math.PI; cam.setViewOffset(L.W, L.H, (L.W / 2 - px0) * kx, lerp(L.H / 2 - Math.min(L.H, innerHeight) / 2, L.H / 2 - py0, ky), L.W, L.H); cam.updateProjectionMatrix(); }
  const finalCam = () => setCam(pos.set(0, camY, Dz), look.set(0, camY, 0), F, 1, 1);

  /* ── 開場運鏡 ── */
  const DUR = 8; let playing = false, tPlay = 0, onEnd = null, onShard = null;
  const key = [ // [時間, 相機位置, 看哪裡]
    [0, [-3.6, 3.55, 3.4], [.1, 3.1, 0]], [.16, [-4.4, 3.3, 5.0], [-.3, 2.9, 0]], [.34, [-9.4, 2.9, 8.2], [-5.6, 2.3, 2.6]], [.55, [-1.5, 2.9, 10.2], [-.6, 2.3, 2]], [.74, [6.6, 3.2, 10.4], [4.0, 2.4, 1.6]], [1, [0, camY, Dz], [0, camY, 0]]];
  const curve = i => new T.CatmullRomCurve3(key.map(k => new T.Vector3(...k[i])), false, 'catmullrom', .4), cP = curve(1), cL = curve(2);
  const kt = t => { let i = 0; while (i < key.length - 2 && t > key[i + 1][0]) i++; const u = clamp((t - key[i][0]) / (key[i + 1][0] - key[i][0]), 0, 1); return (i + u) / (key.length - 1); };
  const floatAt = i => { const n = shards.length, u = n > 1 ? i / (n - 1) : .5; return [lerp(-7.2, 6.4, u), 2.35 + .55 * Math.sin(i * 2.1), 3.4 - 1.1 * Math.cos(i * 1.9)]; };
  function intro(dt) {
    tPlay += dt; const t = clamp(tPlay / DUR, 0, 1), e = t < 1 ? t : 1, q = kt(e), m = ease(clamp((e - .72) / .28, 0, 1));
    cP.getPoint(q, pos); cL.getPoint(q, look);
    const wide = Math.max(Math.min(L.H, innerHeight), L.W * .62) * (L.W < L.H * .8 ? .74 : .95); setCam(pos, look, lerp(wide, F, m), m, m);
    drawCode((t - .24) / .5); U.uR.value = t < .2 ? -9 : t > .62 ? 1e4 : ((t - .2) / .42) ** 2.2 * 36 - 1.5;
    shards.forEach((s, i) => { const n = shards.length, [x, y, z] = floatAt(i), r = L.shards[i], on = .1 + .02 * i, fl = ease(clamp((e - (.36 + .3 * i / Math.max(1, n - 1))) / .07, 0, 1)), g = ease(clamp((e - .74 - .012 * i) / .2, 0, 1));
      s.visible = e > on; const zs = 6, S = r.s * (Dz - zs) / F, X = unX(r.x + r.s / 2, zs), Y = unY(r.y + r.s * TH / 2, zs); const w = Math.sin(uT() * 1.4 + i) * .1 * (1 - g);
      s.position.set(lerp(x, X, g), lerp(y + w, Y, g), lerp(z, zs, g)); s.scale.setScalar(lerp(1.75, S, g) * ease(clamp((e - on) / .06, 0, 1)));
      const face = Math.atan2(cam.position.x - x, cam.position.z - z); s.rotation.set(0, lerp(face * .8, 0, g) + Math.PI * (1 - fl), lerp(.12 * Math.sin(i * 3), 0, g)); s.material.uniforms.k.value = fl > .5 ? 1 : 0; });
    if (t >= 1) finish();
  }
  function finish() { if (!playing) return; playing = false; snap = true; drawCode(1); U.uR.value = 1e4; finalCam(); dirty = true; const f = onEnd; onEnd = null; f && f(); setTimeout(() => { shards.forEach(s => s.visible = false); dirty = true; }, 220); }

  /* ── 游標帶著的線框碎片 ── */
  const lens = [{ x: 0, y: 0, r: 50, a: .5, home: 1 }, { x: 0, y: 0, r: 30, a: 2, home: 1 }]; let ptr = null; const poly = i => { const l = lens[i]; return [0, 1, 2].map(k => { const a = l.a + k * 2.0944 + [0, .16, -.12][k], r = l.r * [1.12, .94, 1][k]; return [l.x + Math.cos(a) * r, l.y + Math.sin(a) * r]; }); };
  let onLens = null;
  function lenses(dt, snap) {
    if (playing) { U.uT.value.forEach((v, i) => v.copy(far()[i % 3])); onLens && onLens(null); return; }
    const hz = [[L.foxX + L.foxH * .06, L.foxY - L.foxH * .27, L.foxH * .19], [L.foxX - L.foxH * .69, L.foxY - L.foxH * .235, L.foxH * .105]], dp = renderer.getPixelRatio();
    lens.forEach((l, i) => { const h = hz[i], go = i === 0 && ptr, tx = go ? ptr[0] : h[0], ty = go ? ptr[1] : h[1], tr = go ? L.foxH * .27 : h[2], k = snap ? 1 : 1 - Math.exp(-dt * (go ? 11 : 4)); l.x = lerp(l.x, tx, k); l.y = lerp(l.y, ty, k); l.r = lerp(l.r, tr, k); if (!snap) l.a += dt * (i ? -.1 : .13); });
    const ps = [poly(0), poly(1)]; ps.flat().forEach(([x, y], i) => U.uT.value[i].set(x * dp, (L.H - y) * dp)); onLens && onLens(ps);
  }

  /* ── 狐狸：呼吸、擺尾、抖耳朵、看向游標或碎片 ── */
  const fx = { yaw: 0, pitch: 0, flick: 0, ear: 0, nextEar: 3, look: null }; let hold = 0;
  function fox(dt) {
    const k = L.foxH / 4.6; let ty = .05 * Math.sin(time * .37), tp = .03 * Math.sin(time * .53); const at = playing ? null : fx.look;
    if (at) { const dx = (at[0] - L.foxX) / k, dy = (L.foxY - 3.3 * k - at[1]) / k; ty = clamp(Math.atan2(3.4, -dx), 0, .62); tp = clamp(Math.atan2(dy, Math.hypot(dx, 3.4)), -.26, .2); }
    if (hold > 0) { hold -= dt; if (hold <= 0) fx.look = null; }
    const e = 1 - Math.exp(-dt * 3.2); fx.yaw += (ty - fx.yaw) * e; fx.pitch += (tp + fx.flick * .12 - fx.pitch) * e; fx.flick = Math.max(0, fx.flick - dt / 1.6);
    if (time > fx.nextEar) { fx.ear = 1; fx.nextEar = time + 4 + (time * 7919 % 5); } fx.ear = Math.max(0, fx.ear - dt * 2.6); const ef = Math.sin(fx.ear * Math.PI * 2) * .22 * fx.ear, f = fx.flick;
    poseFox(foxRest, foxPos.array, { yaw: fx.yaw, pitch: fx.pitch, breath: .022 * (1 + Math.sin(time * 1.7)), tail: .13 * Math.sin(time * .9) + .42 * Math.sin(f * Math.PI * 3) * f, lift: .10 * Math.sin(time * .9 + 1) + .7 * Math.sin(f * Math.PI) * f, ear: [ef, -ef * .4] }); foxPos.needsUpdate = true;
  }

  /* ── 迴圈 ── */
  let nF = 0, sF = 0, bail = true, drops = 0, onSlow = null, raf = 0, last = 0, snap = true, moving = true, visible = true, dirty = true, time = 0, slow = 0, dpr = Math.min(devicePixelRatio || 1, 1.75); const uT = () => time;
  renderer.setPixelRatio(dpr);
  const settle = () => lens.some((l, i) => i === 0 && ptr && Math.hypot(l.x - ptr[0], l.y - ptr[1]) > .5);
  function frame(now) { raf = 0; if (!visible || !L) return; const real = (now - last) / 1000 || .016, dt = Math.min(.05, real); last = now;
    if (playing) { time += dt; if (++nF > 2) sF += real; if (bail && nF > 9 && sF / (nF - 2) > .16) { tPlay = DUR; } intro(Math.min(.2, real)); } else if (moving) time += dt;
    clock = time; let grow = false; prog.forEach((p, i) => { if (p < goal[i]) { prog[i] = Math.min(1, p + dt / 1.5); grow = true; } if (U.uP.value[i]) U.uP.value[i].w = prog[i]; });
    if (grow && !moving && !playing) time += dt; if (moving || playing || grow || dirty) fox(moving || playing ? dt : 0);
    U.uTime.value = time; lenses(dt, snap || (!moving && !ptr && dirty)); if (!playing) snap = false; renderer.render(scene, cam); dirty = false;
    if (real > .04 && !playing) { if (++slow > 24 && dpr <= .8) { slow = 0; if (moving && ++drops > 1) { drops = 0; onSlow && onSlow(); } } else if (slow > 24) { slow = 0; dpr = Math.max(.75, dpr * .75); renderer.setPixelRatio(dpr); renderer.setSize(L.W, L.H, false); U.uPx.value = dpr; } } else slow = Math.max(0, slow - 1);
    if (playing || moving || dirty || grow || settle()) raf = requestAnimationFrame(frame); }
  const kick = () => { if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(frame); } };

  return {
    layout(l) { layout(l); kick(); },
    async prepare() { if (!shards.length) shards.push(...await Promise.all(exhibits.map((e, i) => makeShard(e, i % 2 === 0)))); },
    play(end) { onEnd = end; playing = true; tPlay = nF = sF = 0; ptr = null; U.uR.value = -9; drawCode(0); shards.forEach((s, i) => { s.visible = false; }); kick(); },
    skip() { if (playing) { tPlay = DUR; finish(); shards.forEach(s => s.visible = false); kick(); } },
    show() { U.uR.value = 1e4; dirty = true; kick(); },
    pointer(p) { ptr = p; dirty = true; kick(); },
    motion(on) { moving = on; if (!on) { prog.forEach((p, i) => prog[i] = goal[i]); planted.forEach((b, k) => planted.set(k, -99)); fB.array.fill(-99); fB.needsUpdate = true; } dirty = true; kick(); },
    visible(v) { visible = v; if (v) { dirty = true; kick(); } },
    look(p, sec = 0) { fx.look = p; hold = sec; dirty = true; kick(); },
    react() { fx.flick = 1; kick(); },
    // 已經看過的作品：那塊草坡修好、種上自己的花。now = 不播動畫
    repaired(ids, now) { works.forEach((e, i) => { goal[i] = ids.includes(e.id) ? 1 : 0; if (now || !goal[i] || !moving) prog[i] = goal[i]; }); plant(now || !moving); kick(); },
    counts(c) { counts = c; plant(!moving || !planted.size); kick(); },
    mine() { const p = works.map((e, i) => goal[i] ? spots(i, 1)[0] : null).filter(Boolean); return p.length ? [p.reduce((a, q) => a + q[4], 0) / p.length, L.foxY] : null; },
    onLens(f) { onLens = f; }, onSlow(f) { onSlow = f; }, // 裝置太慢：先降解析度，還是慢就停住動態
    get playing() { return playing; },
    _clean() { visible = false; U.uP.value.forEach(p => p.w = 1); fg.instanceCount = 0; motes.visible = false; U.uT.value.forEach((v, i) => v.copy(far()[i % 3])); renderer.render(scene, cam); }, // 截靜態背景圖用
    _full() { bail = false; },
    _seek(t) { tPlay = t * DUR; intro(0); renderer.render(scene, cam); },
  };
}
