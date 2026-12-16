/* Snow globe gift-idea generator + "make it a bundle" pop-up.
   Loaded after the page's main script and uses its globals:
   gifts, api, refresh, burst, money, safeUrl, host, lsGet, lsSet, calm, $ */
(function () {
  "use strict";

  /* ---------- shared helpers ---------- */
  const norm = s => (s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const linkKey = u => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase(); } catch (e) { return ""; } };
  function listKeys() {
    const n = new Set(), l = new Set();
    gifts.forEach(g => { if (g.name) n.add(norm(g.name)); const k = linkKey(g.link); if (k) l.add(k); });
    return { n, l };
  }
  function onList(name, url, k) { k = k || listKeys(); return k.n.has(norm(name)) || (!!url && k.l.has(linkKey(url))); }
  /* things Jimmy hid from his workshop page */
  const hidIdea = id => !!(window.isHiddenExtra && window.isHiddenExtra("idea", id));
  const hidAddon = key => !!(window.isHiddenExtra && window.isHiddenExtra("addon", key));
  const priceTxt = p => p == null ? "" : (p < 10 && p % 1 ? "$" + p.toFixed(2) : money(p));

  const imgCache = new Map();
  function loadImg(src) {
    if (imgCache.has(src)) return imgCache.get(src);
    const pr = new Promise((res, rej) => {
      const im = new Image();
      im.decoding = "async";
      im.onload = () => { const d = im.decode ? im.decode() : Promise.resolve(); d.then(() => res(im), () => res(im)); };
      im.onerror = () => { imgCache.delete(src); rej(new Error("Couldn't load " + src)); };
      im.src = src;
    });
    imgCache.set(src, pr);
    return pr;
  }
  function precache(srcs, lanes) {
    let i = 0;
    const next = () => { if (i >= srcs.length) return; const s = srcs[i++]; loadImg(s).catch(() => {}).then(next); };
    for (let k = 0; k < Math.min(lanes || 6, srcs.length); k++) next();
  }
  async function imgData(src) {
    const im = await loadImg(src);
    const c = document.createElement("canvas");
    c.width = im.naturalWidth || 360; c.height = im.naturalHeight || 360;
    const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.86);
  }
  const fontsReady = (document.fonts && document.fonts.load)
    ? Promise.all(["700 70px Caveat", "600 40px Caveat", "40px VT323"].map(f => document.fonts.load(f).catch(() => {}))).catch(() => {})
    : Promise.resolve();

  let IDEAS = [], ideaById = new Map(), BUNDLES = null;
  const dataReady = Promise.all([
    fetch("/ideas.json").then(r => r.json()).then(j => { IDEAS = (j.ideas || []).filter(i => i.img); IDEAS.forEach(i => ideaById.set(i.id, i)); }),
    fetch("/bundles.json").then(r => r.json()).then(j => { BUNDLES = j; }),
  ]);

  /* =====================================================================
     SNOW GLOBE
     ===================================================================== */
  const sec = $("gbox");
  const cv = $("gcv"), shakeBtn = $("gshake"), nameEl = $("gname"), priceEl = $("gprice"), noteEl = $("gnote");
  const addB = $("gadd"), viewA = $("gview"), hintEl = $("ghint"), countEl = $("gcount"), msgEl = $("gmsg");
  let order = [], pos = 0, cur = null, nxt = null;

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function pickNext(skipId) {
    const k = listKeys();
    for (let n = 0; n < order.length * 2; n++) {
      if (pos >= order.length) { shuffle(order); pos = 0; }
      const it = ideaById.get(order[pos++]);
      if (!it || it.id === skipId || hidIdea(it.id) || onList(it.name, it.url, k)) continue;
      return it;
    }
    return null;
  }
  function countLeft() { const k = listKeys(); return IDEAS.filter(i => !hidIdea(i.id) && !onList(i.name, i.url, k)).length; }

  /* ---------- the gift tag texture (front = idea, back = "To: Jimmy") ---------- */
  const TW = 480, TH = 640;
  const tagCv = document.createElement("canvas"); tagCv.width = TW; tagCv.height = TH * 2;
  const frontCv = document.createElement("canvas"); frontCv.width = TW; frontCv.height = TH;
  const kraft = (function () {
    const c = document.createElement("canvas"); c.width = TW; c.height = TH;
    const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, TW, TH); g.addColorStop(0, "#d1a874"); g.addColorStop(1, "#bf9461");
    x.fillStyle = g; x.fillRect(0, 0, TW, TH);
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 7000; i++) { x.fillStyle = rnd() < 0.5 ? "rgba(90,55,20,.10)" : "rgba(255,240,210,.10)"; x.fillRect(rnd() * TW, rnd() * TH, 1 + rnd() * 2, 1 + rnd() * 2); }
    x.lineWidth = 1;
    for (let i = 0; i < 520; i++) {
      x.strokeStyle = rnd() < 0.6 ? "rgba(110,70,30,.16)" : "rgba(255,245,220,.18)";
      const px = rnd() * TW, py = rnd() * TH, a = rnd() * 6.28, l = 4 + rnd() * 14;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
    }
    return c;
  })();
  function tagPath(x) {
    x.beginPath(); x.moveTo(76, 40); x.lineTo(404, 40); x.lineTo(464, 100); x.lineTo(464, 612);
    x.quadraticCurveTo(464, 624, 452, 624); x.lineTo(28, 624); x.quadraticCurveTo(16, 624, 16, 612); x.lineTo(16, 100); x.closePath();
  }
  function tagBody(x) {
    x.save(); tagPath(x); x.clip(); x.drawImage(kraft, 0, 0);
    const g = x.createRadialGradient(240, 360, 170, 240, 360, 430); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(70,35,10,.38)");
    x.fillStyle = g; x.fillRect(0, 0, TW, TH);
    x.restore();
    x.save(); tagPath(x); x.lineWidth = 3; x.strokeStyle = "rgba(95,60,25,.45)"; x.stroke(); x.restore();
  }
  function twineAndHole(x) {
    x.save(); x.lineCap = "round";
    const strand = (path) => { x.lineWidth = 7; x.setLineDash([]); x.strokeStyle = "#f4efe6"; path(); x.stroke(); x.strokeStyle = "#c8102e"; x.setLineDash([9, 9]); path(); x.stroke(); };
    strand(() => { x.beginPath(); x.moveTo(230, 86); x.bezierCurveTo(212, 52, 224, 20, 240, 12); x.moveTo(250, 86); x.bezierCurveTo(268, 52, 256, 20, 240, 12); });
    strand(() => { x.beginPath(); x.moveTo(240, 12); x.quadraticCurveTo(222, 16, 210, 34); x.moveTo(240, 12); x.quadraticCurveTo(258, 15, 270, 32); });
    x.setLineDash([]);
    x.fillStyle = "#f4efe6"; x.beginPath(); x.arc(240, 12, 7, 0, 6.29); x.fill();
    x.restore();
    x.save();
    x.fillStyle = "rgba(247,242,228,.96)"; x.beginPath(); x.arc(240, 86, 21, 0, 6.29); x.fill();
    x.strokeStyle = "rgba(120,85,45,.55)"; x.lineWidth = 2; x.stroke();
    x.globalCompositeOperation = "destination-out"; x.beginPath(); x.arc(240, 86, 9, 0, 6.29); x.fill();
    x.restore();
    x.save(); x.lineWidth = 6; x.strokeStyle = "#c8102e"; x.lineCap = "round";
    x.beginPath(); x.moveTo(234, 87); x.lineTo(246, 87); x.stroke(); x.restore();
  }
  function fitText(x, txt, max) {
    if (x.measureText(txt).width <= max) return txt;
    let t = txt;
    while (t.length > 3 && x.measureText(t + "…").width > max) t = t.slice(0, -1);
    return t.trim() + "…";
  }
  function drawFront(idea, img) {
    const x = frontCv.getContext("2d");
    x.clearRect(0, 0, TW, TH);
    tagBody(x);
    x.save(); x.translate(240, 322); x.rotate(-0.03);
    x.shadowColor = "rgba(40,20,5,.45)"; x.shadowBlur = 14; x.shadowOffsetY = 5;
    x.fillStyle = "#fbfaf4"; x.fillRect(-190, -202, 380, 420);
    x.shadowColor = "transparent";
    x.fillStyle = "#fff"; x.fillRect(-172, -184, 344, 344);
    if (img) x.drawImage(img, -172, -184, 344, 344);
    else { x.fillStyle = "#c8102e"; x.font = "700 70px Caveat, 'Comic Sans MS', cursive"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(idea ? "?" : "Shake me!", 0, -12); }
    const gg = x.createLinearGradient(-172, -184, 172, 160); gg.addColorStop(0, "rgba(255,255,255,.28)"); gg.addColorStop(0.45, "rgba(255,255,255,0)");
    x.fillStyle = gg; x.fillRect(-172, -184, 344, 344);
    x.strokeStyle = "rgba(0,0,0,.08)"; x.lineWidth = 2; x.strokeRect(-172, -184, 344, 344);
    if (idea) {
      x.fillStyle = "#23262f"; x.font = "700 36px Caveat, 'Comic Sans MS', cursive"; x.textAlign = "center"; x.textBaseline = "middle";
      x.fillText(fitText(x, idea.name, 344), 0, 190);
    }
    x.restore();
    x.save(); x.translate(240, 126); x.rotate(0.06); x.fillStyle = "rgba(236,226,190,.62)"; x.fillRect(-66, -16, 132, 32); x.restore();
    x.save(); x.translate(240, 584); x.rotate(-0.03);
    x.fillStyle = "#b3121d"; x.font = "700 60px Caveat, 'Comic Sans MS', cursive"; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(idea ? priceTxt(idea.price) : "Tap the globe!", 0, 0); x.restore();
    twineAndHole(x);
  }
  function drawBack(x) {
    x.save(); x.translate(0, TH);
    x.clearRect(0, 0, TW, TH);
    tagBody(x);
    x.fillStyle = "#1f2433"; x.textAlign = "center"; x.textBaseline = "middle";
    x.font = "700 80px Caveat, 'Comic Sans MS', cursive"; x.save(); x.translate(240, 238); x.rotate(-0.04); x.fillText("To: Jimmy", 0, 0); x.restore();
    x.font = "600 58px Caveat, 'Comic Sans MS', cursive"; x.save(); x.translate(240, 346); x.rotate(-0.03); x.fillText("From: the", 0, 0); x.fillText("North Pole", 0, 64); x.restore();
    x.save(); x.translate(110, 540); x.rotate(-0.3);
    x.fillStyle = "#1d6b2f";
    for (const s of [-1, 1]) { x.beginPath(); x.ellipse(s * 26, 0, 30, 13, s * 0.4, 0, 6.29); x.fill(); }
    x.fillStyle = "#c8102e"; for (const [bx, by] of [[0, -6], [-9, 6], [9, 6]]) { x.beginPath(); x.arc(bx, by, 8, 0, 6.29); x.fill(); }
    x.restore();
    x.save(); x.translate(338, 560); x.rotate(-0.08); x.font = "44px VT323, monospace"; x.fillStyle = "rgba(200,40,20,.85)"; x.fillText("'98 12 24", 0, 0); x.restore();
    twineAndHole(x);
    x.restore();
  }
  function composeTag() {
    const x = tagCv.getContext("2d");
    x.clearRect(0, 0, TW, TH * 2);
    x.drawImage(frontCv, 0, 0);
    drawBack(x);
  }

  /* ---------- WebGL ---------- */
  let gl = null, P1 = null, P2 = null, U1 = {}, U2 = {}, tagTex = null, fbo = null, fboTex = null, fboW = 0, fboH = 0, NS = 40;
  const VS = "attribute vec2 aP;varying vec2 vUv;void main(){vUv=aP*0.5+0.5;gl_Position=vec4(aP,0.0,1.0);}";
  const FS_SCENE = `
precision highp float;
#define NS __NS__
uniform vec2 uRes;uniform vec4 uG;uniform vec4 uCard;uniform vec4 uP;uniform vec4 uSnow[NS];uniform sampler2D uTag;
const vec3 C=vec3(0.0,1.42,0.0);const float RO=1.0;
const vec3 LW=vec3(-0.59336,0.54391,0.59336);const vec3 LR=vec3(0.75473,0.35221,-0.55347);
const vec3 LWC=vec3(2.45,2.5,2.65);const vec3 LRC=vec3(0.62,0.36,0.17);
const vec2 CH=vec2(0.40,0.5333);const float CY=0.16;const float CZ=0.12;
const vec3 HP=vec3(0.55,-0.44,-0.22);
const vec3 T1=vec3(-0.62,0.30,-0.05);const vec3 T2=vec3(-0.40,0.38,-0.48);const vec3 T3=vec3(0.20,0.26,-0.60);
vec4 gCardTex;float gObjMat;
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float hash13(vec3 p3){p3=fract(p3*0.1031);p3+=dot(p3,p3.zyx+31.32);return fract((p3.x+p3.y)*p3.z);}
float noise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);vec2 u=f*f*(3.0-2.0*f);return mix(mix(hash12(i),hash12(i+vec2(1.0,0.0)),u.x),mix(hash12(i+vec2(0.0,1.0)),hash12(i+vec2(1.0,1.0)),u.x),u.y);}
float noise3(vec3 p){vec3 i=floor(p);vec3 f=fract(p);vec3 u=f*f*(3.0-2.0*f);
 return mix(mix(mix(hash13(i),hash13(i+vec3(1.0,0.0,0.0)),u.x),mix(hash13(i+vec3(0.0,1.0,0.0)),hash13(i+vec3(1.0,1.0,0.0)),u.x),u.y),
  mix(mix(hash13(i+vec3(0.0,0.0,1.0)),hash13(i+vec3(1.0,0.0,1.0)),u.x),mix(hash13(i+vec3(0.0,1.0,1.0)),hash13(i+vec3(1.0,1.0,1.0)),u.x),u.y),u.z);}
float fbm(vec2 p){float a=0.5;float s=0.0;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+vec2(1.7,9.2);a*=0.5;}return s;}
float fbm3(vec3 p){float a=0.5;float s=0.0;for(int i=0;i<3;i++){s+=a*noise3(p);p=p*2.02+vec3(1.7,9.2,3.1);a*=0.5;}return s;}
float ss(float a,float b,float x){float t=clamp((x-a)/(b-a),0.0,1.0);return t*t*(3.0-2.0*t);}
vec3 oPos(vec3 p){p.x-=uG.z;return vec3(uG.x*p.x+uG.y*p.y+uG.z,-uG.y*p.x+uG.x*p.y,p.z);}
vec3 wPos(vec3 p){p.x-=uG.z;return vec3(uG.x*p.x-uG.y*p.y+uG.z,uG.y*p.x+uG.x*p.y,p.z);}
vec3 oDir(vec3 d){return vec3(uG.x*d.x+uG.y*d.y,-uG.y*d.x+uG.x*d.y,d.z);}
vec3 wDir(vec3 d){return vec3(uG.x*d.x-uG.y*d.y,uG.y*d.x+uG.x*d.y,d.z);}
vec2 sph(vec3 ro,vec3 rd,float r){float b=dot(ro,rd);float c=dot(ro,ro)-r*r;float h=b*b-c;if(h<0.0)return vec2(-1.0,-1.0);h=sqrt(h);return vec2(-b-h,-b+h);}
float sphSoft(vec3 ro,vec3 rd,vec3 c,float r,float k){vec3 oc=ro-c;float b=dot(oc,rd);float cc=dot(oc,oc)-r*r;float h=b*b-cc;float d=sqrt(max(0.0,r*r-h))-r;float t=-b-sqrt(max(h,0.0));return (t<0.0)?1.0:ss(0.0,1.0,2.5*k*d/t);}
/* ---- turned wood base ---- */
float baseR(float y){
 float r=1.02-max(0.0,0.014-y)*1.6;
 r=mix(r,0.965,ss(0.065,0.105,y));
 r-=0.11*ss(0.11,0.40,y);
 r+=0.022*ss(0.38,0.41,y)*ss(0.45,0.42,y);
 r=mix(r,0.878,ss(0.435,0.445,y)*ss(0.525,0.515,y));
 r=mix(r,0.835,ss(0.52,0.53,y));
 float k=clamp((y-0.565)/0.035,0.0,1.0);
 r-=0.05*(1.0-sqrt(max(1.0-k*k,0.0)));
 return r;}
float baseSDF(vec3 p){float q=length(p.xz);float d=(q-baseR(clamp(p.y,0.0,0.6)))*0.8;return max(d,max(-p.y,p.y-0.6));}
vec3 baseNormal(vec3 p){vec2 e=vec2(0.0015,-0.0015);return normalize(e.xyy*baseSDF(p+e.xyy)+e.yyx*baseSDF(p+e.yyx)+e.yxy*baseSDF(p+e.yxy)+e.xxx*baseSDF(p+e.xxx));}
float hitBase(vec3 ro,vec3 rd,float tmax){
 float a=dot(rd.xz,rd.xz);if(a<1e-6)return 1e9;
 float b=dot(ro.xz,rd.xz);float c=dot(ro.xz,ro.xz)-1.0609;float h=b*b-a*c;if(h<0.0)return 1e9;h=sqrt(h);
 float t0=(-b-h)/a;float t1=(-b+h)/a;
 float ry=abs(rd.y)<1e-5?1e-5:rd.y;float y0=(0.0-ro.y)/ry;float y1=(0.605-ro.y)/ry;
 t0=max(max(t0,min(y0,y1)),0.0);t1=min(min(t1,max(y0,y1)),tmax);
 if(t0>=t1)return 1e9;
 float t=t0;
 for(int i=0;i<64;i++){float d=baseSDF(ro+rd*t);if(d<0.0008)return t;t+=max(d*0.75,0.0015);if(t>t1)break;}
 return 1e9;}
float hitBaseCyl(vec3 ro,vec3 rd){
 float a=dot(rd.xz,rd.xz);if(a<1e-6)return 1e9;
 float b=dot(ro.xz,rd.xz);float c=dot(ro.xz,ro.xz)-0.9;float h=b*b-a*c;if(h<0.0)return 1e9;
 float t=(-b-sqrt(h))/a;if(t<0.0)return 1e9;float y=ro.y+rd.y*t;return (y>0.0&&y<0.6)?t:1e9;}
/* ---- inside the globe ---- */
float gH(vec2 p){vec2 d=p-HP.xz;return -0.5+0.045*sin(p.x*3.1+0.6)*sin(p.y*2.7+0.3)+0.07*exp(-dot(d,d)*9.0);}
vec3 gN(vec2 p){float e=0.004;return normalize(vec3(gH(p-vec2(e,0.0))-gH(p+vec2(e,0.0)),2.0*e,gH(p-vec2(0.0,e))-gH(p+vec2(0.0,e))));}
float hitGround(vec3 o,vec3 d,float tmax){
 float t0=0.0;float t1=tmax;
 if(o.y>-0.37){if(d.y>=0.0)return 1e9;t0=(-0.37-o.y)/d.y;}
 else if(d.y>0.0){t1=min(t1,(-0.37-o.y)/d.y);}
 if(t0>=t1)return 1e9;
 float dt=(t1-t0)/24.0;float t=t0;
 vec3 p=o+d*t;if(p.y-gH(p.xz)<0.0)return t;
 for(int i=0;i<24;i++){
  float tn=t+dt;p=o+d*tn;
  if(p.y-gH(p.xz)<0.0){float a=t;float b=tn;for(int j=0;j<5;j++){float m=0.5*(a+b);vec3 q=o+d*m;if(q.y-gH(q.xz)<0.0)b=m;else a=m;}return b;}
  t=tn;}
 return 1e9;}
float sdBox(vec3 p,vec3 b){vec3 q=abs(p)-b;return length(max(q,0.0))+min(max(q.x,max(q.y,q.z)),0.0);}
float sdTriPrism(vec3 p,vec2 h){vec3 q=abs(p);return max(q.z-h.y,max(q.x*0.866025+p.y*0.5,-p.y)-h.x*0.5);}
float sdCapCone(vec3 p,float h,float r1,float r2){
 vec2 q=vec2(length(p.xz),p.y);vec2 k1=vec2(r2,h);vec2 k2=vec2(r2-r1,2.0*h);
 vec2 ca=vec2(q.x-min(q.x,(q.y<0.0)?r1:r2),abs(q.y)-h);
 vec2 cb=q-k1+k2*clamp(dot(k1-q,k2)/dot(k2,k2),0.0,1.0);
 float s=(cb.x<0.0&&ca.y<0.0)?-1.0:1.0;return s*sqrt(min(dot(ca,ca),dot(cb,cb)));}
float tree(vec3 p,float h){
 float d=sdCapCone(p-vec3(0.0,0.30*h,0.0),0.22*h,0.38*h,0.06*h);
 d=min(d,sdCapCone(p-vec3(0.0,0.58*h,0.0),0.18*h,0.30*h,0.04*h));
 d=min(d,sdCapCone(p-vec3(0.0,0.82*h,0.0),0.14*h,0.20*h,0.006));
 return d;}
float trunk(vec3 p,float h){return sdBox(p-vec3(0.0,0.05*h,0.0),vec3(0.045*h,0.06*h,0.045*h));}
vec3 tb1(){return vec3(T1.x,gH(T1.xz),T1.z);}vec3 tb2(){return vec3(T2.x,gH(T2.xz),T2.z);}vec3 tb3(){return vec3(T3.x,gH(T3.xz),T3.z);}
vec2 mapIn(vec3 p){
 vec3 q=p-HP;
 vec2 res=vec2(sdBox(q-vec3(0.0,0.06,0.0),vec3(0.10,0.075,0.08)),2.0);
 vec3 r=q-vec3(0.0,0.135,0.0);
 float roof=sdTriPrism(vec3(r.z,r.y*1.9,r.x),vec2(0.115,0.12))*0.5;if(roof<res.x)res=vec2(roof,3.0);
 float chm=sdBox(q-vec3(0.05,0.19,-0.035),vec3(0.016,0.035,0.016));if(chm<res.x)res=vec2(chm,4.0);
 vec3 b1=tb1();vec3 b2=tb2();vec3 b3=tb3();
 float tt=min(tree(p-b1,T1.y),min(tree(p-b2,T2.y),tree(p-b3,T3.y)));if(tt<res.x)res=vec2(tt,5.0);
 float tk=min(trunk(p-b1,T1.y),min(trunk(p-b2,T2.y),trunk(p-b3,T3.y)));if(tk<res.x)res=vec2(tk,6.0);
 return res;}
vec3 nIn(vec3 p){vec2 e=vec2(0.0012,-0.0012);return normalize(e.xyy*mapIn(p+e.xyy).x+e.yyx*mapIn(p+e.yyx).x+e.yxy*mapIn(p+e.yxy).x+e.xxx*mapIn(p+e.xxx).x);}
void addB(vec3 o,vec3 d,vec3 c,float r,inout float t0,inout float t1){vec2 b=sph(o-c,d,r);if(b.y>0.0){t0=min(t0,b.x);t1=max(t1,b.y);}}
float hitObj(vec3 o,vec3 d,float tmax){
 float t0=1e9;float t1=-1e9;
 addB(o,d,HP+vec3(0.0,0.10,0.0),0.2,t0,t1);
 addB(o,d,tb1()+vec3(0.0,T1.y*0.5,0.0),T1.y*0.62,t0,t1);
 addB(o,d,tb2()+vec3(0.0,T2.y*0.5,0.0),T2.y*0.62,t0,t1);
 addB(o,d,tb3()+vec3(0.0,T3.y*0.5,0.0),T3.y*0.62,t0,t1);
 if(t1<0.0)return 1e9;
 t0=max(t0,0.0);t1=min(t1,tmax);
 float t=t0;
 for(int i=0;i<48;i++){if(t>t1)break;vec2 h=mapIn(o+d*t);if(h.x<0.0008){gObjMat=h.y;return t;}t+=h.x*0.9;}
 return 1e9;}
void cardFrame(out vec3 cR,out vec3 cU,out vec3 cN,out vec3 cc){
 float cy=cos(uCard.x);float sy=sin(uCard.x);float ct=cos(uCard.y);float st=sin(uCard.y);
 cR=vec3(cy,0.0,-sy);cU=vec3(sy*st,ct,cy*st);cN=vec3(sy*ct,-st,cy*ct);cc=vec3(uCard.w,CY+uCard.z,CZ);}
float hitCard(vec3 o,vec3 d,out float side){
 vec3 cR;vec3 cU;vec3 cN;vec3 cc;cardFrame(cR,cU,cN,cc);
 side=0.0;
 float dn=dot(d,cN);if(abs(dn)<1e-5)return 1e9;
 float t=dot(cc-o,cN)/dn;if(t<=0.0)return 1e9;
 vec3 q=o+d*t-cc;vec2 uv=vec2(dot(q,cR)/CH.x,dot(q,cU)/CH.y);
 if(abs(uv.x)>1.0||abs(uv.y)>1.0)return 1e9;
 side=dn<0.0?0.0:1.0;
 vec2 tc=side<0.5?vec2(0.5+0.5*uv.x,0.25-0.25*uv.y):vec2(0.5-0.5*uv.x,0.75-0.25*uv.y);
 vec4 tx=texture2D(uTag,tc);
 if(tx.a<0.5)return 1e9;
 gCardTex=tx;return t;}
float hitSnow(vec3 o,vec3 d,float tmax,out vec3 nrm,out float idx){
 float tb=tmax;idx=-1.0;nrm=vec3(0.0,1.0,0.0);
 for(int i=0;i<NS;i++){vec4 s=uSnow[i];
  if(s.w>0.0){vec3 oc=o-s.xyz;float b=dot(oc,d);float c=dot(oc,oc)-s.w*s.w;float h=b*b-c;
   if(h>0.0){float t=-b-sqrt(h);if(t>0.0&&t<tb){tb=t;nrm=(oc+d*t)/s.w;idx=float(i);}}}}
 return tb;}
vec3 litIn(vec3 p,vec3 n,vec3 alb,vec3 v,float spec){
 vec3 lw=oDir(LW);vec3 lr=oDir(LR);
 float dw=max(dot(n,lw),0.0);float dr=max(dot(n,lr),0.0);
 vec3 amb=mix(vec3(0.20,0.21,0.25),vec3(0.46,0.50,0.60),n.y*0.5+0.5);
 vec3 col=alb*(amb+LWC*dw*0.40+LRC*dr*0.95);
 vec3 h=normalize(lw-v);col+=LWC*pow(max(dot(n,h),0.0),48.0)*spec*0.35;
 vec3 wv=HP+vec3(0.03,0.07,0.085)-p;float wd=dot(wv,wv);
 col+=alb*vec3(1.0,0.55,0.2)*0.006/(wd+0.003)*max(dot(n,normalize(wv)),0.0);
 return col;}
float cardShadow(vec3 p){float s;float t=hitCard(p+vec3(0.0,0.002,0.0),oDir(LW),s);return t<1e8?0.55:1.0;}
vec3 water(vec3 o,vec3 d,float tEx,out float hit){
 hit=1.0;
 float side;float tc=hitCard(o,d,side);vec4 ctex=gCardTex;
 float tg=hitGround(o,d,min(tEx,tc));
 vec3 sn;float si;float tp=hitSnow(o,d,min(tEx,min(tc,tg)),sn,si);
 float to=hitObj(o,d,min(tEx,min(min(tc,tg),tp)));float om=gObjMat;
 float t=min(min(tc,tg),min(tp,to));
 if(t>=tEx){hit=0.0;return vec3(0.0);}
 vec3 p=o+d*t;vec3 col;
 if(t==tc){
  vec3 cR;vec3 cU;vec3 cN;vec3 cc;cardFrame(cR,cU,cN,cc);
  vec3 n=side<0.5?cN:-cN;vec3 alb=ctex.rgb/max(ctex.a,0.001);
  vec3 lw=oDir(LW);vec3 lr=oDir(LR);float dw=dot(n,lw);float dr=dot(n,lr);
  col=alb*(vec3(0.50,0.52,0.58)+LWC*max(dw,0.0)*0.36+LRC*max(dr,0.0)*0.9+LWC*max(-dw,0.0)*0.07);
  vec3 h=normalize(lw-d);col+=LWC*pow(max(dot(n,h),0.0),70.0)*0.06;
 }else if(t==tg){
  vec3 n=gN(p.xz);
  n=normalize(n+vec3(noise(p.xz*55.0)-0.5,0.0,noise(p.xz*55.0+7.3)-0.5)*0.22);
  col=litIn(p,n,vec3(0.94,0.96,1.0),d,0.15);
  col*=cardShadow(p);
  float spk=step(0.993,hash12(floor(p.xz*150.0)));
  col+=vec3(2.2)*spk*pow(max(dot(reflect(d,n),oDir(LW)),0.0),5.0);
  col*=clamp(mapIn(p).x*7.0+0.45,0.45,1.0);
 }else if(t==tp){
  col=litIn(p,sn,vec3(0.97,0.98,1.0),d,0.6);
  if(mod(si,4.0)<1.0){float tw=pow(max(dot(reflect(d,sn),oDir(LW)),0.0),24.0);col+=(0.6+0.4*cos(vec3(0.0,2.1,4.2)+si*1.7+uG.w*5.0))*tw*3.5;}
 }else{
  vec3 n=nIn(p);vec3 alb=vec3(0.5);float sp=0.1;
  if(om<2.5){
   vec3 q=p-HP;alb=vec3(0.50,0.07,0.05);
   if(n.z>0.5){
    vec2 w=q.xy-vec2(0.03,0.07);
    if(abs(w.x)<0.022&&abs(w.y)<0.022)return vec3(2.4,1.35,0.5)*(0.75+0.25*step(0.0035,min(abs(w.x),abs(w.y))));
    vec2 dq=q.xy-vec2(-0.045,0.035);if(abs(dq.x)<0.018&&abs(dq.y)<0.04)alb=vec3(0.05,0.16,0.08);}
   if(abs(n.x)>0.5){vec2 w=q.zy-vec2(0.0,0.07);if(abs(w.x)<0.02&&abs(w.y)<0.02)return vec3(2.2,1.2,0.45);}
  }else if(om<3.5){alb=n.y>0.2?vec3(0.95,0.96,1.0):vec3(0.25,0.12,0.07);sp=0.2;}
  else if(om<4.5){alb=n.y>0.6?vec3(0.95):vec3(0.32,0.12,0.08);}
  else if(om<5.5){float s2=ss(0.35,0.75,n.y+0.35*(noise(p.xz*40.0+p.y*30.0)-0.5));alb=mix(vec3(0.03,0.14,0.06),vec3(0.93,0.95,1.0),s2);}
  else{alb=vec3(0.18,0.09,0.04);}
  col=litIn(p,n,alb,d,sp);
 }
 return col*exp(-vec3(0.09,0.045,0.035)*t);}
/* ---- room, table, background ---- */
vec3 bokeh(vec2 p){
 vec3 acc=vec3(0.0);
 for(int k=0;k<3;k++){
  float fk=float(k);float sp=0.78+0.13*fk;float base=floor(p.x/sp);
  for(int j=-1;j<=1;j++){
   float ci=base+float(j);
   float h1=hash12(vec2(ci,fk*7.13));float h2=hash12(vec2(ci*1.71,fk+3.3));
   vec2 c=vec2((ci+0.5)*sp+(h1-0.5)*0.25,1.0+fk*1.05+0.36*sin(ci*sp*0.55+fk*2.1)+(h2-0.5)*0.16);
   float r=0.21+0.07*h2;float dd=length(p-c);float disc=ss(r,r*0.9,dd);
   if(disc>0.0){
    float rim=0.78+0.4*ss(r*0.5,r*0.96,dd);
    vec3 lc=h1<0.22?vec3(1.0,0.12,0.08):(h1<0.42?vec3(0.16,1.0,0.28):(h1<0.62?vec3(1.0,0.62,0.12):(h1<0.8?vec3(0.25,0.45,1.0):vec3(1.0,0.80,0.55))));
    float tw=0.85+0.15*sin(uG.w*1.7+ci*3.1+fk);
    acc+=lc*disc*rim*(1.0+1.3*h2)*tw;}}}
 return acc;}
vec3 env(vec3 d){
 vec3 col=mix(vec3(0.045,0.032,0.026),vec3(0.12,0.10,0.09),ss(-0.2,0.7,d.y));
 if(d.y<0.0)col=mix(col,vec3(0.11,0.06,0.035),ss(0.0,-0.3,d.y));
 vec3 wz=LW;vec3 wx=normalize(cross(vec3(0.0,1.0,0.0),wz));vec3 wy=cross(wz,wx);
 float k=dot(d,wz);
 if(k>0.0){
  vec2 q=vec2(dot(d,wx),dot(d,wy))/k;
  float win=ss(0.36,0.33,abs(q.x))*ss(0.46,0.43,abs(q.y));
  float mull=ss(0.010,0.018,abs(q.x))*ss(0.010,0.018,abs(q.y-0.06));
  vec3 sky=mix(vec3(0.70,0.78,0.92),vec3(1.0),ss(-0.4,0.4,q.y))*3.4;
  col=mix(col,mix(col*0.6,sky,mull),win);}
 float l=max(dot(d,LR),0.0);col+=LRC*(pow(l,48.0)*5.0+pow(l,6.0)*0.4);
 if(d.z<-0.15)col+=bokeh(d.xy/(-d.z)*5.0+vec2(0.0,1.3))*0.7;
 return col;}
vec3 background(vec3 ro,vec3 rd){
 if(rd.z>-0.05)return env(rd);
 float t=(-6.0-ro.z)/rd.z;vec2 p=(ro+rd*t).xy;
 vec3 col=mix(vec3(0.028,0.019,0.015),vec3(0.075,0.052,0.040),ss(-1.0,5.0,p.y));
 float tr=ss(0.9,-0.6,abs(p.x+2.3)-(4.6-p.y)*0.42)*ss(-0.5,0.5,p.y);
 col=mix(col,vec3(0.015,0.045,0.025),tr*0.85);
 return col+bokeh(p);}
vec3 tableWood(vec2 xz){
 float pw=0.62;float zi=floor(xz.y/pw);float zf=fract(xz.y/pw);
 float rnd=hash12(vec2(zi,3.7));float x=xz.x*0.9+rnd*17.0;
 float grain=fbm(vec2(x*0.7,zf*3.0+zi*5.0));
 float lines=sin(zf*42.0+grain*9.0+x*0.4);
 vec3 col=mix(vec3(0.30,0.16,0.075),vec3(0.50,0.29,0.14),0.5+0.3*lines+0.35*(grain-0.5));
 col*=0.82+0.35*rnd;
 col*=mix(0.25,1.0,ss(0.0,0.025,zf)*ss(1.0,0.975,zf));
 return col;}
float shadowAt(vec3 pw,vec3 L){
 vec3 po=oPos(pw);vec3 lo=oDir(L);
 float s=1.0;float t=0.03;
 for(int i=0;i<18;i++){float h=baseSDF(po+lo*t);s=min(s,8.0*h/t);t+=clamp(h,0.03,0.16);if(s<0.02||t>2.4)break;}
 s=clamp(s,0.0,1.0);
 return s*mix(0.42,1.0,sphSoft(po,lo,C,RO,3.0));}
float shadowCheap(vec3 pw,vec3 L){vec3 po=oPos(pw);vec3 lo=oDir(L);return mix(0.42,1.0,sphSoft(po,lo,C,RO,3.0))*mix(0.15,1.0,sphSoft(po,lo,vec3(0.0,0.3,0.0),0.9,2.0));}
float caustic(vec3 pw){
 vec3 po=oPos(pw);vec3 lo=oDir(LW);
 vec3 cp=C-lo*(C.y/lo.y);
 vec2 dd=po.xz-cp.xz;vec2 lh=normalize(lo.xz);vec2 lp=vec2(-lh.y,lh.x);
 vec2 q=vec2(dot(dd,lh)*0.55,dot(dd,lp));float r2=dot(q,q);
 return exp(-r2/0.0045)*1.1+exp(-r2/0.05)*0.28;}
vec3 tableSimple(vec3 p){vec3 alb=tableWood(p.xz);return alb*(vec3(0.11,0.09,0.08)+LWC*LW.y*0.36*shadowCheap(p,LW)+LRC*LR.y*0.85);}
vec3 shadeTable(vec3 p,vec3 ro,vec3 rd){
 vec3 alb=tableWood(p.xz);
 vec3 col=alb*(vec3(0.11,0.09,0.08)+LWC*LW.y*shadowAt(p,LW)*0.36+LRC*LR.y*shadowCheap(p,LR)*0.85);
 col+=alb*LWC*caustic(p)*0.85;
 float F=0.03+0.97*pow(1.0-max(-rd.y,0.0),5.0);
 vec3 rr=reflect(rd,vec3(0.0,1.0,0.0));vec3 rc=env(rr);
 vec3 po=oPos(p);vec3 r2=oDir(rr);
 if(sph(po-C,r2,RO).x>0.0)rc=mix(rc,vec3(0.55,0.6,0.65),0.7);
 else if(hitBaseCyl(po,r2)<1e8)rc=vec3(0.06,0.03,0.015);
 col=mix(col,rc,F*0.55);
 float fade=ss(-1.7,-2.6,p.z);
 if(fade>0.0)col=mix(col,background(ro,rd),fade);
 return col;}
vec3 behind(vec3 Eo,vec3 d2o){
 if(d2o.y<0.0){float t6=(0.6-Eo.y)/d2o.y;vec3 q=Eo+d2o*t6;if(t6>0.0&&length(q.xz)<0.79)return vec3(0.05,0.028,0.016)*(0.5+0.5*fbm(q.xz*9.0));}
 vec3 Ew=wPos(Eo);vec3 dw=wDir(d2o);
 if(dw.y<0.0){float tt=-Ew.y/dw.y;vec3 p=Ew+dw*tt;if(p.z>-2.6)return tableSimple(p);}
 return background(Ew,dw);}
vec3 shadeBase(vec3 p,vec3 rd){
 vec3 n=baseNormal(p);vec3 nw=wDir(n);float rad=length(p.xz);
 vec3 rr=reflect(rd,nw);
 float F=0.04+0.96*pow(1.0-max(dot(-rd,nw),0.0),5.0);
 float dw=max(dot(nw,LW),0.0);float dr=max(dot(nw,LR),0.0);
 vec3 amb=mix(vec3(0.045,0.035,0.03),vec3(0.15,0.14,0.14),nw.y*0.5+0.5);
 vec3 col;
 if(p.y>0.437&&p.y<0.523&&rad>0.862){
  vec3 bc=vec3(0.95,0.70,0.33);
  col=bc*(mix(env(nw),env(rr),0.7)*0.9+amb*0.5);
  vec3 h=normalize(LW-rd);col+=bc*LWC*pow(max(dot(nw,h),0.0),70.0)*0.7;
  h=normalize(LR-rd);col+=bc*LRC*pow(max(dot(nw,h),0.0),40.0)*1.2;
  col*=0.88+0.12*noise(vec2(p.y*900.0,atan(p.z,p.x)*2.0));
 }else{
  float ang=atan(p.z,p.x);
  float g=fbm(vec2(p.y*22.0+fbm(vec2(ang*3.0,p.y*6.0))*2.5,ang*1.3+rad*5.0));
  vec3 alb=mix(vec3(0.15,0.065,0.03),vec3(0.36,0.17,0.075),ss(0.25,0.75,g));
  alb*=0.85+0.25*noise(vec2(ang*60.0,p.y*320.0));
  float ao=1.0;if(p.y>0.598){alb*=0.8;ao=0.35+0.65*ss(0.57,0.72,rad);}
  col=alb*(amb*ao+LWC*dw*0.30*ao+LRC*dr*0.75);
  vec3 h=normalize(LW-rd);col+=LWC*pow(max(dot(nw,h),0.0),90.0)*0.22;
  col=mix(col,env(rr),F*0.7);}
 return col;}
float frost(vec3 n){float f=fbm3(n*3.2+vec3(4.0,1.0,7.0));return ss(0.50,0.72,f+0.28*max(-n.y,0.0)+0.16*(1.0-abs(n.z)))*0.85;}
vec3 shadeGlobe(vec3 P,vec3 od,vec3 rd){
 vec3 n=(P-C)/RO;vec3 nw=wDir(n);
 float F=0.04+0.96*pow(1.0-max(dot(-od,n),0.0),5.0);
 vec3 rr=reflect(rd,nw);vec3 refl=env(rr);
 vec3 h=normalize(LW-rd);refl+=LWC*pow(max(dot(nw,h),0.0),700.0)*3.0;
 h=normalize(LR-rd);refl+=LRC*pow(max(dot(nw,h),0.0),260.0)*4.0;
 vec3 d1=refract(od,n,0.7519);vec3 o1=P-C+d1*0.002;
 float tEx=sph(o1,d1,RO).y;
 float hit;vec3 trans=water(o1,d1,tEx,hit);
 if(hit<0.5){
  vec3 E=o1+d1*tEx;vec3 n2=E/length(E);vec3 d2=refract(d1,-n2,1.33);
  if(dot(d2,d2)<0.01)trans=env(wDir(reflect(d1,-n2)))*0.5;else trans=behind(E+C,d2);
  trans*=exp(-vec3(0.09,0.045,0.035)*tEx);}
 float fm=frost(n);
 vec3 fc=vec3(0.82,0.87,0.94)*(0.16+0.42*max(dot(nw,LW),0.0)+0.30*max(dot(nw,LR),0.0))+trans*0.45;
 fc+=vec3(1.4)*step(0.986,hash13(floor(n*230.0)))*pow(max(dot(rr,LW),0.0),3.0);
 vec3 col=mix(trans,refl,F);
 return mix(col,fc+refl*F*0.5,fm);}
vec3 render(vec3 ro,vec3 rd){
 vec3 oro=oPos(ro);vec3 ord=oDir(rd);
 float tT=rd.y<0.0?-ro.y/rd.y:1e9;
 vec2 ts=sph(oro-C,ord,RO);float tS=ts.x>0.0?ts.x:1e9;
 float tB=hitBase(oro,ord,min(min(tT,tS),20.0));
 if(tB<tS&&tB<tT)return shadeBase(oro+ord*tB,rd);
 if(tS<tT){
  vec3 g=shadeGlobe(oro+ord*tS,ord,rd);
  float dc=length(cross(oro-C,ord));float a=clamp((RO-dc)*1.52*uRes.y/(tS*1.3),0.0,1.0);
  if(a<1.0){vec3 bk=background(ro,rd);if(tT<1e8){vec3 p=ro+rd*tT;if(p.z>-2.6)bk=shadeTable(p,ro,rd);}g=mix(bk,g,a);}
  return g;}
 if(tT<1e8){vec3 p=ro+rd*tT;if(p.z>-2.6)return shadeTable(p,ro,rd);}
 return background(ro,rd);}
void main(){
 vec2 uv=(gl_FragCoord.xy-0.5*uRes)/uRes.y;
 uv*=1.0+0.035*dot(uv,uv);
 vec3 ro=vec3(0.0,1.5,4.75);vec3 ta=vec3(0.0,1.12,0.0);
 vec3 fw=normalize(ta-ro);vec3 rt=normalize(cross(fw,vec3(0.0,1.0,0.0)));vec3 up=cross(rt,fw);
 vec3 rd=normalize(uv.x*rt+uv.y*up+1.52*fw);
 vec3 col=render(ro,rd);
 float br=max(col.r,max(col.g,col.b));
 float glow=clamp((br-0.95)*0.32,0.0,1.0);
 col*=0.92;
 col=(col*(2.51*col+0.03))/(col*(2.43*col+0.59)+0.14);
 col=pow(clamp(col,0.0,1.0),vec3(0.4545));
 gl_FragColor=vec4(col,glow);}
`;
  const FS_POST = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uS;uniform vec2 uRes;uniform vec2 uPx;uniform float uT;uniform float uGr;varying vec2 vUv;
float h(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
void main(){
 vec2 uv=vUv;vec2 cc=uv-0.5;vec3 c;
 c.r=texture2D(uS,0.5+cc*1.0022).r;c.g=texture2D(uS,uv).g;c.b=texture2D(uS,0.5+cc*0.9978).b;
 vec3 nb=texture2D(uS,uv+vec2(uPx.x,0.0)).rgb+texture2D(uS,uv-vec2(uPx.x,0.0)).rgb+texture2D(uS,uv+vec2(0.0,uPx.y)).rgb+texture2D(uS,uv-vec2(0.0,uPx.y)).rgb;
 c+=(c*4.0-nb)*0.20;
 vec3 b=vec3(0.0);
 for(int i=0;i<12;i++){float a=float(i)*2.39996;float r=(i<6)?4.0:11.0;vec4 s=texture2D(uS,uv+vec2(cos(a),sin(a))*r*uPx*1.6);b+=s.rgb*s.a*((i<6)?1.0:0.7);}
 b/=10.2;
 float sm=0.0;
 for(int i=1;i<9;i++){float o=float(i)*3.0*uPx.y;sm+=texture2D(uS,uv+vec2(0.0,o)).a+texture2D(uS,uv-vec2(0.0,o)).a;}
 sm/=16.0;
 c+=b*1.5+vec3(1.0,0.96,0.9)*sm*sm*0.9;
 float l=dot(c,vec3(0.299,0.587,0.114));
 float fr=clamp(dot(b,vec3(0.333))*2.2-l*0.6,0.0,1.0);
 c+=vec3(0.35,0.05,0.55)*fr*0.16;
 c*=vec3(1.05,1.0,0.90);
 c=mix(vec3(l),c,1.06);
 c=clamp(c,0.0,1.0);
 c=mix(c,c*c*(3.0-2.0*c),0.25);
 vec2 vv=cc*vec2(1.05,0.95);c*=clamp(1.0-dot(vv,vv)*1.15,0.0,1.0);
 c+=(h(uv*uRes+fract(uT)*61.0)-0.5)*0.032*uGr;
 gl_FragColor=vec4(clamp(c,0.0,1.0),1.0);}
`;
  function compile(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) || "shader compile failed");
    return s;
  }
  function program(fs, names) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "aP"); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || "link failed");
    const u = {}; names.forEach(n => u[n] = gl.getUniformLocation(p, n));
    return [p, u];
  }
  function mkTex() {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function initGL() {
    const o = { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: "high-performance" };
    gl = cv.getContext("webgl", o) || cv.getContext("experimental-webgl", o);
    if (!gl) return false;
    const maxU = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) || 16;
    NS = Math.max(8, Math.min(40, maxU - 12));
    [P1, U1] = program(FS_SCENE.replace("__NS__", String(NS)), ["uRes", "uG", "uCard", "uP", "uSnow", "uTag"]);
    [P2, U2] = program(FS_POST, ["uS", "uRes", "uPx", "uT", "uGr"]);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    tagTex = mkTex();
    fboTex = mkTex(); fbo = gl.createFramebuffer();
    return true;
  }
  function uploadTag(full) {
    gl.bindTexture(gl.TEXTURE_2D, tagTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    if (full) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tagCv);
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, frontCv);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }
  function ensureFBO(w, h) {
    if (w === fboW && h === fboH) return;
    fboW = w; fboH = h;
    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /* ---------- simulation state ---------- */
  const S = { ang: 0, piv: 1.0, yaw: -0.14, tilt: 0.05, yoff: 0, xoff: 0, A: 0.4, t: 0, shake: -1, swapped: true };
  let flakes = [];
  const snowArr = new Float32Array(40 * 4);
  function gHjs(x, z) { const dx = x - 0.55, dz = z + 0.22; return -0.5 + 0.045 * Math.sin(x * 3.1 + 0.6) * Math.sin(z * 2.7 + 0.3) + 0.07 * Math.exp(-(dx * dx + dz * dz) * 9); }
  function seedFlakes(falling) {
    flakes = [];
    for (let i = 0; i < NS; i++) {
      const r = 0.017 + Math.random() * 0.017;
      let x, y, z;
      do { x = (Math.random() * 2 - 1) * 0.85; z = (Math.random() * 2 - 1) * 0.85; y = falling ? -0.15 + Math.random() * 0.8 : gHjs(x, z) + r; }
      while (x * x + y * y + z * z > (0.93 - r) * (0.93 - r));
      if (!falling) y = gHjs(x, z) + r;
      flakes.push({ x, y, z, vx: 0, vy: 0, vz: 0, r, vs: 0.09 + Math.random() * 0.07, ph: Math.random() * 6.28, rest: !falling });
    }
  }
  function stepFlakes(dt) {
    const A = S.A, t = S.t;
    const s = Math.sin(S.ang), c = Math.cos(S.ang);
    const gx = -s, gy = -c;                 /* gravity in the globe's frame */
    const drag = Math.exp(-2.4 * dt), sink = 1 + 1.8 * (1 - A);
    let moving = 0;
    for (const p of flakes) {
      if (p.rest && A < 0.12) continue;
      p.rest = false;
      const sw = A * 1.7;
      const fx = -p.z * sw + A * 0.55 * Math.sin(t * 3.0 + p.y * 5 + p.ph);
      const fz = p.x * sw + A * 0.55 * Math.cos(t * 2.7 + p.x * 4 + p.ph);
      const fy = A * 0.85 * Math.sin(t * 2.3 + p.x * 3 + p.z * 2 + p.ph);
      const tx = fx + gx * p.vs * sink, ty = fy + gy * p.vs * sink, tz = fz;
      p.vx = tx + (p.vx - tx) * drag; p.vy = ty + (p.vy - ty) * drag; p.vz = tz + (p.vz - tz) * drag;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const lim = 0.955 - p.r, d = Math.hypot(p.x, p.y, p.z);
      if (d > lim) {
        const k = lim / d; p.x *= k; p.y *= k; p.z *= k;
        const nx = p.x / lim, ny = p.y / lim, nz = p.z / lim, vn = p.vx * nx + p.vy * ny + p.vz * nz;
        if (vn > 0) { p.vx -= vn * nx; p.vy -= vn * ny; p.vz -= vn * nz; }
      }
      const gh = gHjs(p.x, p.z) + p.r;
      if (p.y < gh) {
        p.y = gh; if (p.vy < 0) p.vy *= -0.15;
        if (A < 0.12) { p.rest = true; p.vx = p.vy = p.vz = 0; continue; }
      }
      moving++;
    }
    return moving;
  }
  function packSnow() {
    for (let i = 0; i < NS; i++) {
      const p = flakes[i], o = i * 4;
      if (!p) { snowArr[o + 3] = 0; continue; }
      snowArr[o] = p.x; snowArr[o + 1] = p.y; snowArr[o + 2] = p.z; snowArr[o + 3] = p.r;
    }
  }
  function updateMotion(dt) {
    S.t += dt;
    if (S.shake >= 0) {
      S.shake += dt;
      const t = S.shake;
      S.A = Math.max(S.A * Math.exp(-dt / 1.6), Math.exp(-t / 1.6));
      S.ang = 0.15 * Math.sin(15 * t) * Math.exp(-2.6 * t);
      S.piv = S.ang > 0 ? -1.0 : 1.0;
      S.yaw = -0.14 + 6 * Math.PI * (1 - (1 + 2 * t) * Math.exp(-2 * t));
      const E = Math.exp(-t / 1.6);
      S.tilt = 0.05 + 0.12 * Math.sin(t * 3.1) * E;
      S.yoff = 0.04 * Math.sin(t * 2.2) * E;
      S.xoff = 0.03 * Math.sin(t * 1.7) * E;
      const ph = (((S.yaw + 0.14) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      if (!S.swapped && nxt && ph > 1.8 && ph < 4.48) { S.swapped = true; swapIdea(); }
      if (t > 4.2) { S.shake = -1; S.ang = 0; S.yaw = -0.14; S.tilt = 0.05; S.yoff = 0; S.xoff = 0; }
    } else {
      S.A *= Math.exp(-dt / 1.6);
    }
  }

  /* ---------- rendering loop ---------- */
  let raf = 0, last = 0, scale = 0.7, ema = 16, visible = true, quality = 1, ready = false;
  const DPR = () => Math.min(window.devicePixelRatio || 1, 2);
  function sizeCanvas() {
    const r = cv.getBoundingClientRect();
    const w = Math.max(160, Math.round(r.width * DPR())), h = Math.max(160, Math.round(r.height * DPR()));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; return true; }
    return false;
  }
  function draw(sc, grain) {
    if (!gl || gl.isContextLost()) return;
    const W = cv.width, H = cv.height;
    const sw = Math.max(96, Math.round(W * sc)), sh = Math.max(96, Math.round(H * sc));
    ensureFBO(sw, sh);
    packSnow();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, sw, sh);
    gl.useProgram(P1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tagTex);
    gl.uniform1i(U1.uTag, 0);
    gl.uniform2f(U1.uRes, sw, sh);
    gl.uniform4f(U1.uG, Math.cos(S.ang), Math.sin(S.ang), S.piv, S.t);
    gl.uniform4f(U1.uCard, S.yaw, S.tilt, S.yoff, S.xoff);
    gl.uniform4f(U1.uP, S.A, quality, 0, 0);
    gl.uniform4fv(U1.uSnow, snowArr.subarray(0, NS * 4));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    gl.useProgram(P2);
    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.uniform1i(U2.uS, 0);
    gl.uniform2f(U2.uRes, W, H);
    gl.uniform2f(U2.uPx, 1 / sw, 1 / sh);
    gl.uniform1f(U2.uT, S.t);
    gl.uniform1f(U2.uGr, grain);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function frame(now) {
    raf = 0;
    if (!visible) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000 || 0.016)); last = now;
    const t0 = performance.now();
    updateMotion(dt);
    const moving = stepFlakes(dt);
    draw(scale, 1);
    gl.flush && gl.flush();
    const cost = performance.now() - t0;
    ema = ema * 0.85 + Math.max(cost, dt * 1000) * 0.15;
    if (ema > 42 && scale > 0.42) scale = Math.max(0.42, scale * 0.9);
    else if (ema < 20 && scale < 0.9) scale = Math.min(0.9, scale * 1.04);
    if (S.shake >= 0 || moving > 0 || S.A > 0.05) raf = requestAnimationFrame(frame);
    else settle();
  }
  let settleT = 0;
  function settle() { clearTimeout(settleT); settleT = setTimeout(() => { if (!raf) draw(Math.min(1, Math.max(scale * 1.4, 0.8)), 0.6); }, 60); }
  function kick() { if (!ready || raf || !visible) return; last = performance.now(); raf = requestAnimationFrame(frame); }

  /* ---------- ideas in the globe ---------- */
  function showCaption(idea) {
    if (!idea) {
      nameEl.textContent = IDEAS.length ? "You've seen every idea!" : "Loading ideas...";
      priceEl.textContent = ""; noteEl.textContent = "";
      addB.disabled = true; viewA.hidden = true; return;
    }
    nameEl.textContent = idea.name;
    priceEl.textContent = priceTxt(idea.price);
    noteEl.textContent = idea.note || "";
    viewA.hidden = false; viewA.href = safeUrl(idea.url) || "#";
    viewA.textContent = "🛒 Buy it here"; const dm = document.createElement("span"); dm.className = "dom"; dm.textContent = "at " + host(idea.url); viewA.appendChild(dm);
    viewA.setAttribute("aria-label", "Buy " + idea.name + " at " + host(idea.url) + " (opens the store)");
    const on = onList(idea.name, idea.url), owner = window.isOwner && window.isOwner();
    const myId = on && !owner && window.myClaimId ? window.myClaimId(idea.name, idea.url) : null;
    addB.disabled = on;
    addB.className = owner ? "btn" : "btn getbtn";
    addB.textContent = on ? (owner ? "On the list! ✓" : (myId ? "✓ You're getting this" : "Taken ✓")) : (owner ? "+ Add to wish list" : "🎁 I'll get this");
    const unB = $("gun");
    if (unB) {
      unB.hidden = !myId;
      unB.onclick = myId ? async () => { unB.disabled = true; await window.unclaim(myId); unB.disabled = false; msgEl.textContent = ""; showCaption(cur); } : null;
    }
    if (countEl) countEl.textContent = countLeft();
  }
  async function prepNext() {
    nxt = pickNext(cur && cur.id);
    if (!nxt) return;
    try { await loadImg(nxt.img); } catch (e) { /* try another one */ nxt = pickNext(nxt.id); if (nxt) { try { await loadImg(nxt.img); } catch (e2) { nxt = null; } } }
  }
  async function swapIdea() {
    if (!nxt) return;
    cur = nxt; nxt = null;
    let im = null; try { im = await loadImg(cur.img); } catch (e) {}
    drawFront(cur, im);
    if (gl) uploadTag(false); else fallbackShow(cur);
    showCaption(cur);
    prepNext();
  }
  function shake() {
    if (hintEl) hintEl.hidden = true;
    msgEl.textContent = "";
    if (!nxt) prepNext();
    if (!gl) { fallbackShake(); return; }
    if (calm) { S.swapped = true; swapIdea().then(() => { if (!raf) draw(1, 0.6); }); return; }
    S.shake = 0; S.swapped = false; S.A = 1;
    for (const p of flakes) { p.rest = false; p.vy += 0.4 + Math.random() * 0.5; p.vx += (Math.random() - 0.5) * 0.6; p.vz += (Math.random() - 0.5) * 0.6; }
    kick();
  }

  /* ---------- fallback (no WebGL) ---------- */
  let fbImg = null;
  function fallbackShow(idea) { if (fbImg && idea) { fbImg.src = idea.img; fbImg.alt = idea.name; } }
  function fallbackShake() {
    sec.classList.remove("wob"); void sec.offsetWidth; sec.classList.add("wob");
    setTimeout(() => swapIdea(), calm ? 0 : 350);
  }

  /* ---------- I'll get this (family) / add to wish list (Jimmy) ---------- */
  const CATMAP = { car: "Cars & F1", s: "Food & Drink", cook: "Food & Drink", aero: "Tech & Tools", watch: "Watches & Style", fit: "Fitness & Outdoors", space: "Tech & Tools", tech: "Tech & Tools", lake: "Fitness & Outdoors" };
  window.globeRefreshCaption = () => {
    if (nxt && hidIdea(nxt.id)) nxt = null;
    if (cur && hidIdea(cur.id)) { /* Jimmy just hid the one on the tag: quietly swap it */
      nxt = pickNext(cur.id);
      if (nxt) swapIdea().then(() => { if (gl) settle(); });
      else { cur = null; drawFront(null, null); if (gl) { uploadTag(false); settle(); } showCaption(null); }
      return;
    }
    if (cur) showCaption(cur);
  };
  viewA.addEventListener("click", () => { const idea = cur; if (idea && window.noteBuy) window.noteBuy({ kind: "new", item: { name: idea.name, price: idea.price, link: idea.url, notes: idea.note || "", category: CATMAP[idea.cat] || "", img: idea.img } }); });
  /* one friendly shake the first time the globe comes into view, unless someone is already using it */
  let autoShaken = false, touched = false;
  sec.addEventListener("pointerdown", () => { touched = true; }, true);
  sec.addEventListener("keydown", () => { touched = true; }, true);
  const busyElsewhere = () => touched || !!document.querySelector(".ov:not([hidden])");
  function maybeAutoShake() {
    if (autoShaken || calm || !cur || !visible || !ready || busyElsewhere()) return;
    autoShaken = true;
    setTimeout(() => { if (visible && S.shake < 0 && !busyElsewhere()) shake(); }, 900);
  }
  addB.onclick = async () => {
    const idea = cur; if (!idea || onList(idea.name, idea.url)) return;
    if (!(window.isOwner && window.isOwner())) {
      const ok = await window.claimNew({ name: idea.name, price: idea.price, link: idea.url, notes: idea.note || "", category: CATMAP[idea.cat] || "", img: idea.img });
      if (ok) { showCaption(cur); msgEl.textContent = "Thank you! It's marked as taken. Shake again for more ideas."; burst(addB); if (countEl) countEl.textContent = countLeft(); }
      return;
    }
    addB.disabled = true; addB.textContent = "Adding...";
    try {
      const photo = await imgData(idea.img).catch(() => "");
      await api("POST", null, { name: idea.name, price: idea.price, link: idea.url, notes: idea.note || "", forWho: "Jimmy", status: "idea", category: CATMAP[idea.cat] || "", photo });
      addB.textContent = "Added! ✓"; burst(addB);
      msgEl.textContent = "On the list. Shake again for another idea!";
      await refresh();
      if (countEl) countEl.textContent = countLeft();
    } catch (e) {
      addB.disabled = false; addB.textContent = "+ Add to wish list";
      msgEl.textContent = "Couldn't add it: " + e.message;
    }
  };
  shakeBtn.addEventListener("click", shake);

  /* ---------- start ---------- */
  async function start() {
    let ok = false;
    try { ok = initGL(); } catch (e) { console.warn("Snow globe WebGL off:", e); ok = false; gl = null; }
    if (!ok) {
      gl = null;
      sec.classList.add("nogl");
      fbImg = document.createElement("img"); fbImg.className = "gfimg"; fbImg.alt = "";
      shakeBtn.appendChild(fbImg);
    }
    cv.addEventListener("webglcontextlost", e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; ready = false; });
    cv.addEventListener("webglcontextrestored", () => { try { if (initGL()) { composeTag(); uploadTag(true); ready = true; sizeCanvas(); draw(scale, 1); } } catch (e) {} });
    await fontsReady;
    drawFront(null, null); composeTag();
    if (gl) { uploadTag(true); seedFlakes(!calm); sizeCanvas(); ready = true; draw(scale, 1); if (!calm) kick(); else settle(); }
    try { await dataReady; } catch (e) { nameEl.textContent = "Couldn't load gift ideas."; return; }
    order = shuffle(IDEAS.map(i => i.id)); pos = 0;
    await waitForList();
    cur = null; nxt = pickNext();
    if (nxt) { try { await loadImg(nxt.img); } catch (e) {} await swapIdea(); }
    else showCaption(null);
    maybeAutoShake();
    if (gl && !raf) settle();
    const rest = IDEAS.map(i => i.img);
    const go = () => precache(rest, 6);
    ("requestIdleCallback" in window) ? requestIdleCallback(go, { timeout: 2500 }) : setTimeout(go, 800);
  }
  function waitForList() {
    return new Promise(res => { let n = 0; (function chk() { if (loaded || n++ > 40) return res(); setTimeout(chk, 150); })(); });
  }
  if ("ResizeObserver" in window) new ResizeObserver(() => { if (gl && ready && sizeCanvas()) { if (!raf) draw(scale, 1), settle(); } }).observe(cv);
  if ("IntersectionObserver" in window) new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible && (S.shake >= 0 || S.A > 0.05)) kick(); if (visible && es[0].intersectionRatio >= 0.5) maybeAutoShake(); }, { threshold: [0, 0.5] }).observe(sec);
  start();
  if (/globetest/.test(location.hash)) window.__globe = {
    S, flakes: () => flakes, cur: () => cur, nxt: () => nxt, shake,
    stop() { cancelAnimationFrame(raf); raf = 0; visible = false; },
    step(dt, n) { for (let i = 0; i < (n || 1); i++) { updateMotion(dt); stepFlakes(dt); } },
    draw(sc) { draw(sc || 0.8, 1); }, size: () => [cv.width, cv.height], ns: () => NS
  };

  /* =====================================================================
     BUNDLES: 3 matching extras, shown only after someone picks a gift
     ===================================================================== */
  const bov = $("bov"), bgrid = $("bgrid"), bGift = $("bGift"), bMe = $("bMe"), bErr = $("bErr");
  let bFor = null;
  const mine = () => (window.claimIds ? window.claimIds() : []);
  const addMine = (id, made, info) => { if (window.addMine) window.addMine(id, made, info); };
  function catOf(g) {
    const k = linkKey(g.link), n = norm(g.name);
    const hit = IDEAS.find(i => (k && linkKey(i.url) === k) || norm(i.name) === n);
    if (hit && BUNDLES.catPool[hit.cat]) return { pool: BUNDLES.catPool[hit.cat], cat: hit.cat, self: hit.id };
    const text = n + " " + norm(g.notes);
    const P2C = { food: "cook", f1: "car", watch: "watch", tech: "tech", fit: "fit", space: "space", s: "s", book: "book", winter: "fit", edc: "fit", coffee: null };
    for (const [pool, words] of Object.entries(BUNDLES.keywords)) if (words.some(w => text.includes(norm(w)))) return { pool, cat: P2C[pool] || null, self: null };
    return { pool: null, cat: null, self: null };
  }
  function candidates(g) {
    if (!BUNDLES) return [];
    const keys = listKeys(), gid = (g.id || "").replace(/-/g, ""), gn = norm(g.name);
    const ok = it => it && !onList(it.name, it.url, keys) && norm(it.name) !== gn;
    const out = [];
    const push = (key, it) => { if (ok(it) && !hidAddon(key) && !out.some(o => o.key === key) && out.length < 3) out.push(Object.assign({ key }, it)); };
    let entry = BUNDLES.forGifts.find(f => f.ids.some(i => i.replace(/-/g, "") === gid));
    if (!entry) entry = BUNDLES.forGifts.find(f => f.match.some(m => gn.includes(norm(m))));
    if (entry) entry.items.forEach(k => push(k, BUNDLES.items[k]));
    if (out.length < 3) {
      const c = catOf(g);
      if (c.pool) Object.entries(BUNDLES.items).forEach(([k, it]) => { if ((it.pools || []).includes(c.pool)) push(k, it); });
      if (c.cat) IDEAS.filter(i => i.acc && i.cat === c.cat && i.id !== c.self && !hidIdea(i.id)).sort((a, b) => a.price - b.price)
        .forEach(i => push("i" + i.id, { name: i.name, price: i.price, url: i.url, img: i.img, note: i.note }));
    }
    if (out.length < 3) ["c53", "c85", "tonys-holiday", "airtag", "c104"].forEach(k => push(k, BUNDLES.items[k]));
    return out;
  }
  function bundleCard(it, g) {
    const c = document.createElement("div"); c.className = "bcard";
    const im = document.createElement("img"); im.src = it.img; im.alt = it.name; im.width = 180; im.height = 180;
    const h = document.createElement("h3"); h.textContent = it.name;
    const pr = document.createElement("div"); pr.className = "price"; pr.textContent = priceTxt(it.price);
    const nt = document.createElement("p"); nt.className = "notes"; nt.textContent = it.note || "";
    const a = document.createElement("a"); a.className = "btn buybtn"; a.href = safeUrl(it.url) || "#"; a.target = "_blank"; a.rel = "noopener noreferrer";
    a.textContent = "🛒 Buy it here"; const ad = document.createElement("span"); ad.className = "dom"; ad.textContent = "at " + host(it.url); a.appendChild(ad);
    a.addEventListener("click", () => { if (window.noteBuy) window.noteBuy({ kind: "new", item: { name: it.name, price: it.price, link: it.url, notes: "Goes with: " + g.name, category: g.category || "", img: it.img } }); });
    const b = document.createElement("button"); b.type = "button"; b.className = "btn getbtn"; b.textContent = "🎁 I'll get this too";
    b.onclick = async () => {
      bErr.textContent = "";
      const me = bMe.value.trim(); if (me) lsSet("giftMe", me);
      if (window.claimsOff) { bErr.textContent = "🔒 " + window.AREA_MSG; return; }
      b.disabled = true; b.textContent = "Adding...";
      try {
        const r = await api("POST", null, { name: it.name, price: it.price, link: it.url, notes: "Goes with: " + g.name, forWho: "Jimmy", status: "purchased", boughtBy: me, category: g.category || "" });
        const nid = r && r.gift && r.gift.id;
        if (nid) addMine(nid, r.created !== false, { name: it.name, item: { name: it.name, price: it.price, link: it.url, notes: "Goes with: " + g.name, category: g.category || "", img: it.img } });
        b.textContent = "Thank you! ✓"; c.classList.add("got"); burst(b);
        if (nid) {
          const u = document.createElement("button"); u.type = "button"; u.className = "btn unbtn"; u.textContent = "↩ Unclaim";
          u.setAttribute("aria-label", "Unclaim " + it.name);
          u.onclick = async () => { u.disabled = true; if (await window.unclaim(nid)) { u.remove(); b.disabled = false; b.textContent = "🎁 I'll get this too"; c.classList.remove("got"); } else u.disabled = false; };
          c.appendChild(u);
        }
        refresh();
      } catch (e) {
        if (e.code === "already_taken") { b.textContent = "Taken ✓"; c.classList.add("got"); bErr.textContent = e.message; refresh(); return; }
        b.disabled = false; b.textContent = "🎁 I'll get this too"; bErr.textContent = ["bad_input", "out_of_area", "too_many", "forbidden"].includes(e.code) ? e.message : "Couldn't add it: " + e.message;
      }
    };
    c.append(im, h, pr, nt, a, b);
    return c;
  }
  async function showBundle(id) {
    try { await dataReady; } catch (e) { return; }
    const g = gifts.get(id); if (!g) return;
    const items = candidates(g); if (!items.length) return;
    bFor = id; bGift.textContent = g.name; bErr.textContent = "";
    bMe.value = g.boughtBy || lsGet("giftMe");
    bgrid.innerHTML = ""; items.forEach(it => bgrid.appendChild(bundleCard(it, g)));
    bov.hidden = false;
    setTimeout(() => { const f = bgrid.querySelector("button"); if (f) f.focus(); }, 30);
  }
  function closeBundle() {
    if (bov.hidden) return;
    bov.hidden = true;
    if (window.afterBundle) { const f = window.afterBundle; window.afterBundle = null; setTimeout(f, 150); }
    const g = bFor && gifts.get(bFor), me = bMe.value.trim();
    if (me) lsSet("giftMe", me);
    if (g && me && !g.boughtBy && g.status === "purchased") save(bFor, { boughtBy: me });
    bFor = null;
  }
  $("bx").onclick = closeBundle; $("bDone").onclick = closeBundle;
  bov.addEventListener("mousedown", e => { if (e.target === bov) closeBundle(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeBundle(); });

  /* hooks used by the gift cards */
  window.giftPurchased = id => { addMine(id); showBundle(id); };
  window.giftIsMine = id => mine().includes(id);
  window.giftBundle = id => showBundle(id);
  window.giftHasBundle = id => { const g = gifts.get(id); return !!(g && BUNDLES && candidates(g).length); };

  /* warm the cache for bundle photos of gifts already on the list */
  dataReady.then(() => {
    const go = () => {
      const srcs = new Set();
      gifts.forEach(g => candidates(g).forEach(it => srcs.add(it.img)));
      precache([...srcs], 2);
    };
    setTimeout(() => ("requestIdleCallback" in window) ? requestIdleCallback(go, { timeout: 4000 }) : go(), 4000);
  }).catch(() => {});
})();
