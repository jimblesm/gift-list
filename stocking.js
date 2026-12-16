/* Stocking stuffer skyscraper: a 90s flash photo of a knit stocking with the item peeking out.
   Uses page globals from index.html: $, gifts, calm, safeUrl, host, lsGet, onListName, claimNew. */
(function () {
  "use strict";
  const root = document.getElementById("sbox");
  if (!root) return;
  const cv = document.getElementById("scv");
  const nameEl = $("sname"), priceEl = $("sprice"), noteEl = $("snote"), buyA = $("sbuy"), getB = $("sget");
  const prevB = $("sprev"), nextB = $("snext"), posEl = $("spos"), allB = $("sall"), msgEl = $("smsg");
  const sov = $("sov"), sgrid = $("sgrid");

  let ITEMS = [], order = [], idx = 0, cur = null, useWebp = true;
  const imgCache = new Map();

  /* ---------- helpers ---------- */
  const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const money2 = n => "$" + (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, "");
  function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; }
  function taken(it) { return typeof window.onListName === "function" ? window.onListName(it.name, it.url) : false; }
  /* hidden by Jimmy from his workshop page */
  function hid(it) { return !!(it && window.isHiddenExtra && window.isHiddenExtra("stuffer", it.id)); }
  function src(it) { return useWebp ? it.img : it.png; }
  function loadImg(url) {
    if (imgCache.has(url)) return imgCache.get(url);
    const p = new Promise((res, rej) => { const i = new Image(); i.decoding = "async"; i.onload = () => res(i); i.onerror = () => rej(new Error("img")); i.src = url; });
    imgCache.set(url, p); p.catch(() => imgCache.delete(url));
    return p;
  }
  function webpOK() {
    return new Promise(res => { const i = new Image(); i.onload = () => res(i.width === 1); i.onerror = () => res(false); i.src = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA"; });
  }

  /* ---------- WebGL ---------- */
  let gl = null, P1, U1, P2, U2, itemTex, nameTex, fbo, fboTex, fboW = 0, fboH = 0, ready = false;
  const VS = "attribute vec2 aP;varying vec2 vUv;void main(){vUv=aP*0.5+0.5;gl_Position=vec4(aP,0.0,1.0);}";
  const FS_SCENE = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;uniform float uA;uniform float uT;uniform vec4 uSw;uniform vec4 uIR;uniform float uIRot;uniform float uHas;
uniform sampler2D uItem;uniform sampler2D uName;varying vec2 vUv;
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h21(i),h21(i+vec2(1.0,0.0)),f.x),mix(h21(i+vec2(0.0,1.0)),h21(i+vec2(1.0,1.0)),f.x),f.y);}
float fbm(vec2 p){float s=0.0,a=0.5;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+vec2(3.1,1.7);a*=0.5;}return s;}
float sdBox(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.0))+min(max(q.x,q.y),0.0)-r;}
float sdCap(vec2 p,vec2 a,vec2 b,float r){vec2 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/dot(ba,ba),0.0,1.0);return length(pa-ba*h)-r;}
float smin(float a,float b,float k){float h=clamp(0.5+0.5*(b-a)/k,0.0,1.0);return mix(b,a,h)-k*h*(1.0-h);}
const vec2 PIV=vec2(0.47,0.708);
const float CTOP=0.655;const float CBOT=0.52;const float CCX=0.31;const float CHW=0.178;
const float SW=0.0102;const float SH=0.0078;
float sdBody(vec2 q){
 float leg=sdBox(q-vec2(0.31,0.40),vec2(0.137,0.19),0.045);
 float foot=sdCap(q,vec2(0.148,0.165),vec2(0.355,0.175),0.08);
 float heel=length(q-vec2(0.375,0.205))-0.095;
 return smin(smin(leg,foot,0.06),heel,0.045);}
float sdCuff(vec2 q){return sdBox(q-vec2(CCX,(CTOP+CBOT)*0.5),vec2(CHW,(CTOP-CBOT)*0.5),0.04);}
vec2 toLocal(vec2 p){
 vec2 d=p-PIV;float c=cos(-uSw.x),s=sin(-uSw.x);d=vec2(c*d.x-s*d.y,s*d.x+c*d.y);
 d.y/=(1.0+uSw.y);return PIV+d;}
float bean(vec2 f,vec2 c,vec2 dir){vec2 d=f-c;float a=dot(d,dir);float b=dot(d,vec2(-dir.y,dir.x));return 1.0-length(vec2(a/0.6,b/0.24));}
float knitH(vec2 f){
 vec2 dl=vec2(-0.388,0.922),dr=vec2(0.388,0.922);
 float m=max(bean(f,vec2(0.29,0.5),dl),bean(f,vec2(0.71,0.5),dr));
 m=max(m,max(bean(f+vec2(0.0,1.0),vec2(0.29,0.5),dl),bean(f+vec2(0.0,1.0),vec2(0.71,0.5),dr)));
 m=max(m,max(bean(f-vec2(0.0,1.0),vec2(0.29,0.5),dl),bean(f-vec2(0.0,1.0),vec2(0.71,0.5),dr)));
 return sqrt(clamp(m,0.0,1.0));}
vec3 stitchCol(vec2 cell){
 vec3 RED=vec3(0.34,0.008,0.016),WHT=vec3(0.72,0.68,0.60),GRN=vec3(0.008,0.12,0.035);
 vec2 cc=(cell+0.5)*vec2(SW,SH);
 float r=floor((CBOT-0.012-cc.y)/SH);float col=floor((cc.x-CCX)/SW+0.5);
 if(cc.x<0.152&&cc.y<0.24)return WHT;
 if(length(cc-vec2(0.455,0.125))<0.105)return WHT;
 if(cc.x<0.163&&cc.y<0.25)return GRN;
 if(length(cc-vec2(0.455,0.125))<0.115)return GRN;
 if(r>=26.0&&r<=27.0&&mod(col,2.0)==0.0)return WHT;
 if(r==1.0||r==12.0)return GRN;
 if((r==2.0||r==11.0)&&mod(col,2.0)==0.0)return WHT;
 if(r>=3.0&&r<=9.0){
  float dx=mod(col+5.0,10.0)-5.0;float dy=r-6.0;float ax=abs(dx),ay=abs(dy);
  if((dx==0.0&&ay<=3.0)||(dy==0.0&&ax<=3.0)||(ax==ay&&ax<=2.0))return WHT;
  if(ax==5.0&&ay==0.0)return WHT;}
 return RED;}
vec3 lightIt(vec3 alb,vec3 n,float fl,vec3 fire){
 vec3 L=normalize(vec3(-0.22,0.30,1.0));vec3 Lf=normalize(vec3(0.15,-1.0,0.55));
 return alb*(fl*(0.30+0.78*max(dot(n,L),0.0))+fire*max(dot(n,Lf),0.0)*1.2+vec3(0.035,0.03,0.04));}
void main(){
 float ox=(uA-0.6)*0.5;
 vec2 p=vec2(vUv.x*uA-ox,vUv.y);
 float px=1.4/uRes.y;
 float flick=0.82+0.12*sin(uT*11.0+uSw.w)+0.06*sin(uT*23.0+1.3);
 vec2 fc=vec2(0.31,0.50);vec2 fd=p-fc;
 float fl=0.16+1.22*exp(-(fd.x*fd.x*3.4+fd.y*fd.y*2.3));
 vec3 fire=vec3(1.0,0.42,0.11)*smoothstep(0.30,-0.08,p.y)*flick*0.7;
 float glow=0.0;vec3 col;
 /* ---- wall: bricks ---- */
 vec2 bs=vec2(0.148,0.05);vec2 b=p/bs;float row=floor(b.y);b.x+=mod(row,2.0)*0.5;vec2 id=floor(b);vec2 f=fract(b);
 float mx=min(f.x,1.0-f.x)*bs.x,my=min(f.y,1.0-f.y)*bs.y;float md=min(mx,my);
 float mort=smoothstep(0.0022,0.0045,md+(vn(p*240.0)-0.5)*0.0018);
 float hv=h21(id*1.7+3.1);
 vec3 brick=mix(vec3(0.14,0.028,0.018),vec3(0.26,0.06,0.032),hv);brick=mix(brick,vec3(0.10,0.05,0.035),step(0.82,h21(id+9.0))*0.7);
 brick*=0.62+0.62*fbm(p*vec2(70.0,110.0)+id*3.7);brick*=0.85+0.3*vn(p*500.0);
 vec3 mortarC=vec3(0.16,0.15,0.13)*(0.7+0.4*vn(p*320.0));
 vec3 wall=mix(mortarC,brick,mort);
 vec3 nW=normalize(vec3((1.0-mort)*sign(f.x-0.5)*0.0+(vn(p*140.0)-0.5)*0.5,(vn(p*130.0+5.0)-0.5)*0.5+(1.0-mort)*0.25,1.0));
 col=lightIt(wall,nW,fl*0.9,fire);
 /* ---- flash shadow of stocking and item on the wall ---- */
 vec2 so=vec2(0.024,-0.03);vec2 qs=toLocal(p-so);
 float sd=min(sdBody(qs),sdCuff(qs));float shw=smoothstep(0.012,-0.008,sd);
 vec2 iqS=qs-vec2(uIR.x,uIR.y-(1.0-uSw.z)*uIR.w);float cr=cos(uIRot),sr=sin(uIRot);iqS=vec2(cr*iqS.x+sr*iqS.y,-sr*iqS.x+cr*iqS.y);
 vec2 iuvS=vec2(iqS.x/uIR.z+0.5,iqS.y/uIR.w);
 if(uHas>0.5&&iuvS.x>0.0&&iuvS.x<1.0&&iuvS.y>0.0&&iuvS.y<1.0)shw=max(shw,texture2D(uItem,vec2(iuvS.x,1.0-iuvS.y)).a*smoothstep(CTOP-0.01,CTOP+0.01,qs.y)*0.9);
shw=max(shw,smoothstep(0.006,0.0,sdCap(p-so,PIV+vec2(0.0,-0.01),vec2(0.462,CTOP-0.01),0.004))*0.8);
 col*=1.0-0.64*shw;
 /* ---- mantel beam + garland ---- */
 {
  float sag=0.958-0.018*sin(clamp((p.x+0.05)/0.7,0.0,1.0)*3.14159);
  float gn=fbm(vec2(p.x*42.0,p.y*60.0));
  float gd=(p.y-sag)/0.05;
  float gar=smoothstep(0.42,0.52,gn+gd*0.55);
  vec3 green=vec3(0.005,0.05,0.016)*(0.5+1.1*vn(p*vec2(300.0,110.0)))*(0.7+0.6*vn(p*vec2(40.0,25.0)));
  col=mix(col*(1.0-0.5*smoothstep(-1.4,0.2,gd)),lightIt(green,normalize(vec3((vn(p*200.0)-0.5),0.5,1.0)),fl*1.1,fire*0.1),gar);}
 for(int i=0;i<7;i++){
  float fi=float(i);float lx=-0.03+fi*0.11;vec2 lp=vec2(lx,0.952-0.018*sin(clamp((lx+0.05)/0.7,0.0,1.0)*3.14159)+0.008*sin(fi*2.3));
  vec3 lc=fi==0.0||fi==4.0?vec3(1.0,0.12,0.08):(fi==1.0||fi==5.0?vec3(0.12,1.0,0.25):(fi==2.0||fi==6.0?vec3(0.15,0.35,1.0):vec3(1.0,0.75,0.12)));
  float tw=0.75+0.25*sin(uT*2.6+fi*1.9);
  float dl=length((p-lp)*vec2(1.0,0.85));
  float core=smoothstep(0.011,0.004,dl);float halo=exp(-dl*dl*2800.0);
  col+=lc*(core*2.2+halo*0.55)*tw;glow+=core*tw*0.9+halo*0.25*tw;}
 /* ---- stocking ---- */
 vec2 q=toLocal(p);
 float furN=fbm(q*vec2(60.0,42.0));
 /* back of cuff, behind the item */
 float bk=sdBox(q-vec2(CCX,CTOP+0.004),vec2(CHW-0.028,0.015),0.011)+(furN-0.5)*0.014;
 float bkA=smoothstep(px,-px,bk);
 vec3 backFur=vec3(0.36,0.33,0.30)*(0.6+0.5*vn(q*vec2(150.0,70.0)));
 col=mix(col,lightIt(backFur,vec3(0.0,0.4,0.9),fl,fire*0.3),bkA);
 /* item */
 float topEdge=CTOP+(furN-0.5)*0.012;
 if(uHas>0.5){
  vec2 iq=q-vec2(uIR.x,uIR.y-(1.0-uSw.z)*uIR.w);iq=vec2(cr*iq.x+sr*iq.y,-sr*iq.x+cr*iq.y);
  vec2 iuv=vec2(iq.x/uIR.z+0.5,iq.y/uIR.w);
  if(iuv.x>0.0&&iuv.x<1.0&&iuv.y>0.0&&iuv.y<1.0){
   vec4 it=texture2D(uItem,vec2(iuv.x,1.0-iuv.y));
   float vis=smoothstep(topEdge-0.004,topEdge+0.006,q.y);
   float ao=mix(0.38,1.0,smoothstep(topEdge,topEdge+0.075,q.y));
   vec3 ic=it.rgb*it.rgb;
   ic=ic*(fl*1.02*ao+fire*0.25*ao)+vec3(0.01);
   float ia=it.a*vis;
   col=col*(1.0-ia)+ic*vis;
   glow+=ia*max(0.0,dot(ic,vec3(0.33))-0.75)*0.6;}}
 /* knit body */
 float dB=sdBody(q);
 float bodyA=smoothstep(px,-px,dB-(vn(q*600.0)-0.5)*0.0025);
 if(bodyA>0.001){
  float e=0.004;vec2 g=vec2(sdBody(q+vec2(e,0.0))-dB,sdBody(q+vec2(0.0,e))-dB)/e;
  float inf=sqrt(clamp(-dB/0.075,0.0,1.0));
  vec3 n=normalize(vec3(g*(1.0-inf)*2.3,0.42+inf));
  vec2 kq=q/vec2(SW,SH);vec2 cell=floor(kq);vec2 kf=fract(kq);
  float kStr=clamp((SW*uRes.y-2.5)/4.0,0.0,1.0);
  float hk=knitH(kf);float hx=knitH(kf+vec2(0.06,0.0));float hy=knitH(kf+vec2(0.0,0.06));
  vec3 kn=normalize(vec3(-(hx-hk)*5.0,-(hy-hk)*4.0,1.0));
  n=normalize(mix(n,normalize(n+vec3(kn.xy*1.1,0.0)),kStr));
  vec3 alb=stitchCol(cell)*(0.5+0.65*mix(0.7,hk,kStr))*(0.86+0.28*vn(kq*vec2(2.0,7.0)))*(0.9+0.2*h21(cell));
  float ao=mix(0.42,1.0,smoothstep(CBOT-0.002,CBOT-0.035,q.y));
  ao*=mix(0.45,1.0,smoothstep(0.0,0.6,inf));
  vec3 kc=lightIt(alb,n,fl,fire)*ao;
  kc+=vec3(0.07,0.03,0.025)*pow(max(dot(n,normalize(vec3(-0.2,0.3,1.0))),0.0),3.0)*fl*0.6*(1.0-mix(0.0,0.6,kStr));
  col=mix(col,kc,bodyA);}
 /* hanging cord + brass hook */
 float cord=sdCap(q,PIV+vec2(0.0,-0.01),vec2(0.462,CTOP-0.01),0.004);
 if(cord<0.01){
  vec2 ca=PIV+vec2(0.0,-0.01),cb=vec2(0.462,CTOP-0.01);float tt=dot(q-ca,cb-ca)/dot(cb-ca,cb-ca);
  float stripe=step(0.5,fract(tt*7.0+(q.x-ca.x)*60.0));
  vec3 cc=mix(vec3(0.55,0.02,0.03),vec3(0.85,0.82,0.78),stripe);
  float cn=clamp(-cord/0.0045,0.0,1.0);
  col=mix(col,lightIt(cc,normalize(vec3(0.0,0.0,1.0)),fl,fire)*(0.55+0.45*sqrt(cn)),smoothstep(px,-px,cord));}
 float hook=abs(length(p-PIV)-0.011)-0.0032;hook=min(hook,sdBox(p-PIV-vec2(0.0,0.016),vec2(0.0034,0.008),0.002));
 if(hook<0.01){
  vec3 brass=vec3(0.45,0.28,0.07);float hl=pow(max(0.0,1.0-abs(hook+0.0016)/0.0016),2.0);
  col=mix(col,brass*fl*0.9+vec3(1.0,0.85,0.5)*hl*0.5*fl,smoothstep(px,-px,hook));glow+=hl*0.15;}
 /* fur cuff with embroidered name */
 float dC=sdCuff(q)+(furN-0.5)*0.02+(vn(q*vec2(190.0,130.0))-0.5)*0.008;
 float cuffA=smoothstep(0.003,-0.004,dC);
 if(cuffA>0.001){
  float cy=(q.y-(CTOP+CBOT)*0.5)/((CTOP-CBOT)*0.5);
  float s1=vn(q*vec2(95.0,62.0)),s2=vn(q*vec2(64.0,140.0)+7.0);
  vec3 n=normalize(vec3((s1-0.5)*1.1+(q.x-CCX)*1.2,clamp(cy,-1.0,1.0)*0.75+(s2-0.5)*0.9,1.0));
  float fao=0.62+0.38*smoothstep(0.2,0.8,fbm(q*vec2(130.0,95.0)));
  vec3 fur=vec3(0.80,0.77,0.70)*fao*mix(0.62,1.0,smoothstep(-1.0,-0.35,cy));
  vec2 nuv=vec2((q.x-(CCX-0.15))/0.30,(q.y-(CBOT+0.026))/(CTOP-CBOT-0.052));
  float na=0.0;vec3 nc=vec3(0.0);
  if(nuv.x>0.0&&nuv.x<1.0&&nuv.y>0.0&&nuv.y<1.0){
   vec4 nt=texture2D(uName,vec2(nuv.x,1.0-nuv.y));na=nt.a;
   float nb=texture2D(uName,vec2(nuv.x+0.004,1.0-nuv.y-0.012)).a;
   nc=nt.rgb*nt.rgb;n=normalize(n+vec3((na-nb)*0.0,(na-nb)*1.4,0.0));}
  vec3 alb=mix(fur,nc,na*0.95);
  vec3 cc=lightIt(alb,n,fl*1.06,fire*0.7);
  cc+=vec3(0.06)*pow(max(n.y*0.5+0.5,0.0),6.0)*fl;
  col=mix(col,cc,cuffA);
  glow+=cuffA*smoothstep(0.82,1.05,dot(cc,vec3(0.33)))*0.35;}
 col=(col*(2.51*col+0.03))/(col*(2.43*col+0.59)+0.14);
 col=pow(clamp(col,0.0,1.0),vec3(0.4545));
 gl_FragColor=vec4(col,clamp(glow,0.0,1.0));}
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
 c.r=texture2D(uS,0.5+cc*1.0025).r;c.g=texture2D(uS,uv).g;c.b=texture2D(uS,0.5+cc*0.9975).b;
 vec3 nb=texture2D(uS,uv+vec2(uPx.x,0.0)).rgb+texture2D(uS,uv-vec2(uPx.x,0.0)).rgb+texture2D(uS,uv+vec2(0.0,uPx.y)).rgb+texture2D(uS,uv-vec2(0.0,uPx.y)).rgb;
 c+=(c*4.0-nb)*0.18;
 vec3 b=vec3(0.0);
 for(int i=0;i<12;i++){float a=float(i)*2.39996;float r=(i<6)?4.0:11.0;vec4 s=texture2D(uS,uv+vec2(cos(a),sin(a))*r*uPx*1.6);b+=s.rgb*s.a*((i<6)?1.0:0.7);}
 b/=10.2;
 float sm=0.0;
 for(int i=1;i<9;i++){float o=float(i)*3.0*uPx.y;sm+=texture2D(uS,uv+vec2(0.0,o)).a+texture2D(uS,uv-vec2(0.0,o)).a;}
 sm/=16.0;
 c+=b*1.4+vec3(1.0,0.96,0.9)*sm*sm*0.8;
 float l=dot(c,vec3(0.299,0.587,0.114));
 float fr=clamp(dot(b,vec3(0.333))*2.2-l*0.6,0.0,1.0);
 c+=vec3(0.35,0.05,0.55)*fr*0.15;
 c*=vec3(1.06,1.0,0.88);
 c=mix(vec3(l),c,1.08);
 c=clamp(c,0.0,1.0);
 c=mix(c,c*c*(3.0-2.0*c),0.22);
 vec2 vv=cc*vec2(1.25,0.9);c*=clamp(1.0-dot(vv,vv)*1.25,0.0,1.0);
 c+=(h(uv*uRes+fract(uT)*61.0)-0.5)*0.036*uGr;
 gl_FragColor=vec4(clamp(c,0.0,1.0),1.0);}
`;
  function compile(type, s) {
    const sh = gl.createShader(type); gl.shaderSource(sh, s); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh) || "shader");
    return sh;
  }
  function program(fs, names) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "aP"); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || "link");
    const u = {}; names.forEach(n => (u[n] = gl.getUniformLocation(p, n)));
    return [p, u];
  }
  function mkTex() {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    return t;
  }
  function initGL() {
    const o = { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false };
    gl = cv.getContext("webgl", o) || cv.getContext("experimental-webgl", o);
    if (!gl) return false;
    [P1, U1] = program(FS_SCENE, ["uRes", "uA", "uT", "uSw", "uIR", "uIRot", "uHas", "uItem", "uName"]);
    [P2, U2] = program(FS_POST, ["uS", "uRes", "uPx", "uT", "uGr"]);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    itemTex = mkTex(); nameTex = mkTex(); fboTex = mkTex(); fbo = gl.createFramebuffer(); fboW = fboH = 0;
    return true;
  }
  function upload(tex, source) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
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
  /* embroidered name for the cuff */
  function nameCanvas() {
    const c = document.createElement("canvas"); c.width = 512; c.height = 160;
    const x = c.getContext("2d");
    x.textAlign = "center"; x.textBaseline = "middle";
    x.font = "700 118px 'Mountains of Christmas', 'Comic Sans MS', cursive";
    x.lineJoin = "round"; x.lineWidth = 10; x.strokeStyle = "#5e0710"; x.strokeText("Jimmy", 256, 86);
    const g = x.createLinearGradient(0, 30, 0, 140); g.addColorStop(0, "#e2283a"); g.addColorStop(1, "#a50d1c");
    x.fillStyle = g; x.fillText("Jimmy", 256, 86);
    x.globalCompositeOperation = "source-atop";
    x.lineWidth = 1.6;
    for (let i = -160; i < 680; i += 5) { x.strokeStyle = i % 10 ? "rgba(255,190,190,.22)" : "rgba(90,0,10,.25)"; x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 70, 160); x.stroke(); }
    x.globalCompositeOperation = "source-over";
    return c;
  }

  /* ---------- motion ---------- */
  const S = { ang: 0, sq: 0, rise: 1, t: 0, ph: "idle", tp: 0, kick: -1, flick: Math.random() * 6 };
  let IR = [0.3, 0.7, 0.3, 0.3], IROT = 0, DROP = 0.3, hasItem = 0, pending = null;
  const CTOP = 0.655, CCX = 0.31;
  function rectFor(it) {
    const a = (it.w || 1) / (it.h || 1);
    const r = hash(it.id), side = r < 0.5 ? -1 : 1, j = hash(it.id + "r");
    let w, h, rot;
    if (a > 1.6) { rot = side * (0.95 + 0.2 * j); w = 0.40; h = w / a; }
    else if (a > 1.2) { rot = side * (0.46 + 0.16 * j); w = 0.33; h = w / a; }
    else { rot = side * (0.03 + 0.08 * j); h = 0.33; w = h * a; if (w > 0.30) { w = 0.30; h = w / a; } }
    const c = Math.cos(rot), s = Math.sin(rot);
    const xs = [-w / 2 * c, w / 2 * c, -w / 2 * c - h * s, w / 2 * c - h * s];
    const ys = [-w / 2 * s, w / 2 * s, -w / 2 * s + h * c, w / 2 * s + h * c];
    const top = Math.max(...ys), bot = Math.min(...ys), ext = top - bot;
    const ax = CCX - (Math.min(...xs) + Math.max(...xs)) / 2 + (hash(it.id + "x") - 0.5) * 0.04;
    const ay = CTOP - ext * 0.34 - bot;
    /* how far it has to fall to vanish below the fur cuff (66% of it sticks out, plus the fluff) */
    return { ir: [ax, ay, w, h], rot, drop: ext * 0.66 + 0.035 };
  }
  const easeIn = t => t * t * t;
  const easeOutBack = t => { const c = 1.7; t -= 1; return 1 + (c + 1) * t * t * t + c * t * t; };

  /* ---------- render ---------- */
  let raf = 0, last = 0, visible = true, scale = 0.72, idleT = 0;
  function sizeCanvas() {
    const r = cv.getBoundingClientRect();
    if (!r.width) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(80, Math.round(r.width * dpr)), h = Math.max(120, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; return true; }
    return false;
  }
  function draw() {
    if (!gl || !ready) return;
    const W = cv.width, H = cv.height;
    const sw = Math.max(64, Math.round(W * scale)), sh = Math.max(96, Math.round(H * scale));
    ensureFBO(sw, sh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, sw, sh);
    gl.useProgram(P1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, itemTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, nameTex);
    gl.uniform1i(U1.uItem, 0); gl.uniform1i(U1.uName, 1);
    gl.uniform2f(U1.uRes, sw, sh); gl.uniform1f(U1.uA, W / H); gl.uniform1f(U1.uT, S.t);
    gl.uniform4f(U1.uSw, S.ang, S.sq, 1 - (1 - S.rise) * (DROP / IR[3]), S.flick);
    gl.uniform4f(U1.uIR, IR[0], IR[1], IR[2], IR[3]); gl.uniform1f(U1.uIRot, IROT); gl.uniform1f(U1.uHas, hasItem);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    gl.useProgram(P2);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.uniform1i(U2.uS, 0); gl.uniform2f(U2.uRes, W, H); gl.uniform2f(U2.uPx, 1 / sw, 1 / sh);
    gl.uniform1f(U2.uT, S.t); gl.uniform1f(U2.uGr, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function step(dt) {
    S.t += dt;
    if (S.kick >= 0) { S.kick += dt; const k = S.kick; S.ang = 0.075 * Math.sin(k * 8.5) * Math.exp(-k * 3.2); S.sq = 0.05 * Math.sin(k * 14) * Math.exp(-k * 6); if (k > 2.4) { S.kick = -1; S.ang = 0; S.sq = 0; } }
    /* plop: falls out of sight into the stocking, the stocking jiggles from the weight, then the next one pops out */
    if (S.ph === "sink") { S.tp += dt; S.rise = 1 - easeIn(Math.min(1, S.tp / 0.4)); if (S.tp >= 0.4) { S.rise = 0; applyPending(); S.ph = "wait"; S.tp = 0; S.kick = 0; } }
    else if (S.ph === "wait") { S.tp += dt; S.rise = 0; if (S.tp >= 0.18) { S.ph = "pop"; S.tp = 0; } }
    else if (S.ph === "pop") { S.tp += dt; S.rise = easeOutBack(Math.min(1, S.tp / 0.55)); if (S.tp >= 0.55) { S.rise = 1; S.ph = "idle"; } }
  }
  function busy() { return S.ph !== "idle" || S.kick >= 0; }
  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    step(dt);
    const t0 = performance.now(); draw(); const cost = performance.now() - t0;
    if (cost > 30 && scale > 0.5) scale *= 0.88; else if (cost < 12 && scale < 0.8) scale = Math.min(0.8, scale * 1.05);
    if (busy() && visible) raf = requestAnimationFrame(frame);
    else ambient();
  }
  function kickLoop() { if (!gl || !ready || raf || !visible) return; clearTimeout(idleT); last = performance.now(); raf = requestAnimationFrame(frame); }
  /* gentle twinkle/fire flicker at a low frame rate, like an old camcorder */
  function ambient() {
    clearTimeout(idleT);
    if (calm || !visible || document.hidden) return;
    idleT = setTimeout(() => { if (raf) return; S.t += 0.12; draw(); ambient(); }, 125);
  }

  /* ---------- items ---------- */
  function pickable() { return order.map(i => ITEMS[i]).filter(it => !taken(it) && !hid(it)); }
  function applyPending() {
    if (!pending) return;
    const { it, img } = pending; pending = null;
    if (gl && img) { upload(itemTex, img); hasItem = 1; }
    const r = rectFor(it); IR = r.ir; IROT = r.rot; DROP = r.drop;
    if (pendingReveal) { const f = pendingReveal; pendingReveal = null; f(); }
  }
  function showText(it, n, total) {
    if (!it) { nameEl.textContent = ITEMS.length ? "Every stocking stuffer is taken!" : "Loading..."; priceEl.textContent = ""; noteEl.textContent = ""; buyA.hidden = true; getB.hidden = true; posEl.textContent = ""; return; }
    nameEl.textContent = it.name; priceEl.textContent = money2(it.price); noteEl.textContent = it.note || "";
    buyA.hidden = false; buyA.href = safeUrl(it.url) || "#"; buyA.dataset.id = it.id;
    buyA.querySelector(".dom").textContent = "at " + host(it.url);
    getB.hidden = false; getB.disabled = false; getB.textContent = "🎁 I'll get this";
    posEl.textContent = (n + 1) + " of " + total;
    if (fbImg) { fbImg.src = src(it); fbImg.alt = it.name; }
  }
  /* The words under the stocking switch when the new item pops out, not while the old one is still
     falling, so what you read always matches what you see. A tap that lands just after an automatic
     switch still counts for the item that was showing when the finger went down. */
  let target = null, prevItem = null, changedAt = 0, changedByTimer = false, pendingReveal = null;
  const GRACE = 900;
  function shownItem() {
    if (changedByTimer && prevItem && Date.now() - changedAt < GRACE && !taken(prevItem)) return prevItem;
    return cur;
  }
  async function go(dir, instant, auto) {
    const list = pickable();
    if (!list.length) { cur = null; target = null; showText(null); hasItem = 0; if (gl) draw(); return; }
    const base = target || cur;
    let i = base ? list.findIndex(x => x.id === base.id) : -1;
    i = i < 0 ? 0 : (i + dir + list.length) % list.length;
    const it = list[i], n = list.length;
    target = it; if (!auto) msgEl.textContent = "";
    let img = null; try { img = await loadImg(src(it)); } catch (e) {}
    if (target !== it) return;
    pendingReveal = () => { target = null; prevItem = cur; cur = it; changedAt = Date.now(); changedByTimer = !!auto; showText(it, i, n); if (auto) msgEl.textContent = ""; };
    if (!gl) { pending = { it, img }; applyPending(); return; }
    pending = { it, img };
    if (instant || calm || !hasItem) { applyPending(); S.rise = 1; S.ph = "idle"; if (!calm) { S.kick = 0; kickLoop(); } else draw(); return; }
    S.ph = "sink"; S.tp = 0; kickLoop();
    const nx = list[(i + 1) % list.length]; if (nx) loadImg(src(nx)).catch(() => {});
  }

  /* ---------- auto-rotation that stays out of the way ---------- */
  const PERIOD = 4000, barEl = $("sbar"), barFill = $("sbarFill");
  let timer = 0, holdUntil = 0, hover = false, elapsed = 0;
  function paused() { return document.hidden || hover || !sov.hidden || Date.now() < holdUntil || !visible || !!document.querySelector(".ov:not([hidden])"); }
  function schedule() {
    clearInterval(timer);
    if (calm) { barEl.hidden = true; return; }
    timer = setInterval(() => {
      const p = paused(); barEl.classList.toggle("paused", p);
      if (!p) { elapsed += 250; if (elapsed >= PERIOD) { elapsed = 0; quiet(true); go(1, false, true); } }
      barFill.style.transform = "scaleX(" + Math.min(1, elapsed / PERIOD).toFixed(3) + ")";
    }, 250);
  }
  function hold(ms) { holdUntil = Date.now() + ms; elapsed = 0; }
  root.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") hover = true; });
  root.addEventListener("pointerleave", () => { hover = false; });
  root.addEventListener("focusin", () => { hover = true; });
  root.addEventListener("focusout", () => { hover = false; hold(4000); });
  root.addEventListener("touchstart", () => hold(25000), { passive: true });
  /* screen readers hear the item only when someone changes it on purpose, not on every auto-turn */
  const liveBox = $("sname").parentElement;
  function quiet(q) { liveBox.setAttribute("aria-live", q ? "off" : "polite"); }
  prevB.onclick = () => { quiet(false); hold(20000); go(-1); };
  nextB.onclick = () => { quiet(false); hold(20000); go(1); };
  cv.addEventListener("click", () => { quiet(false); hold(20000); go(1); });
  const asItem = it => ({ name: it.name, price: it.price, link: it.url, notes: "Stocking stuffer. " + (it.note || ""), category: it.cat, img: it.png || it.img, source: "stocking" });
  buyA.addEventListener("click", () => {
    const it = shownItem(); if (!it) return; hold(60000);
    if (it !== cur) { buyA.href = safeUrl(it.url) || "#"; setTimeout(() => { if (cur) buyA.href = safeUrl(cur.url) || "#"; }, 0); }
    if (window.noteBuy) window.noteBuy({ kind: "new", item: asItem(it) });
  }, true);
  getB.onclick = async () => {
    const it = shownItem(); if (!it) return; hold(60000);
    const ok = await window.claimNew({ name: it.name, price: it.price, link: it.url, notes: "Stocking stuffer. " + (it.note || ""), category: it.cat, img: it.png || it.img, source: "stocking" });
    if (ok) thanksMsg(it); /* the list refresh already plops it into the stocking and brings out the next one */
  };
  function unBtn(id, name, done) {
    const u = document.createElement("button"); u.type = "button"; u.className = "btn unbtn"; u.textContent = "↩ Unclaim";
    u.setAttribute("aria-label", "Unclaim " + name);
    u.onclick = async () => { u.disabled = true; if (await window.unclaim(id)) done(); else u.disabled = false; };
    return u;
  }
  function thanksMsg(it) {
    msgEl.textContent = "Thank you! " + it.name + " is marked as taken.";
    const id = window.myClaimId && window.myClaimId(it.name, it.url);
    if (id) { msgEl.appendChild(document.createElement("br")); msgEl.appendChild(unBtn(id, it.name, () => { msgEl.textContent = ""; })); }
  }

  /* ---------- see them all ---------- */
  function renderAll() {
    sgrid.innerHTML = "";
    ITEMS.forEach(it => {
      if (hid(it)) return;
      const t = taken(it);
      const c = document.createElement("div"); c.className = "scard" + (t ? " got" : "");
      const fig = document.createElement("div"); fig.className = "simg";
      const im = document.createElement("img"); im.src = src(it); im.alt = ""; im.loading = "lazy"; fig.appendChild(im);
      const h = document.createElement("h3"); h.textContent = it.name;
      const pr = document.createElement("div"); pr.className = "price"; pr.textContent = money2(it.price);
      const nt = document.createElement("p"); nt.className = "notes"; nt.textContent = it.note || "";
      c.append(fig, h, pr, nt);
      if (t) {
        const myId = window.myClaimId && window.myClaimId(it.name, it.url);
        const d = document.createElement("p"); d.className = "takenmsg"; d.textContent = myId ? "✓ You're getting this" : "✓ Already taken"; c.appendChild(d);
        if (myId) c.appendChild(unBtn(myId, it.name, renderAll));
      }
      else {
        const a = document.createElement("a"); a.className = "btn buybtn"; a.href = safeUrl(it.url) || "#"; a.target = "_blank"; a.rel = "noopener noreferrer";
        a.innerHTML = "🛒 Buy it here <span class=\"dom\"></span>"; a.querySelector(".dom").textContent = "at " + host(it.url);
        a.addEventListener("click", () => { if (window.noteBuy) window.noteBuy({ kind: "new", item: asItem(it) }); });
        const b = document.createElement("button"); b.type = "button"; b.className = "btn getbtn"; b.textContent = "🎁 I'll get this";
        b.onclick = async () => {
          const ok = await window.claimNew({ name: it.name, price: it.price, link: it.url, notes: "Stocking stuffer. " + (it.note || ""), category: it.cat, img: it.png || it.img, source: "stocking" });
          if (ok) renderAll();
        };
        c.append(a, b);
      }
      sgrid.appendChild(c);
    });
  }
  allB.onclick = () => { renderAll(); sov.hidden = false; const f = sov.querySelector(".x"); if (f) f.focus(); };
  function closeAll() { if (!sov.hidden) { sov.hidden = true; allB.focus(); } }
  $("sx").onclick = closeAll; $("sdone").onclick = closeAll;
  sov.addEventListener("mousedown", e => { if (e.target === sov) closeAll(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeAll(); });

  /* ---------- 2D fallback without WebGL ---------- */
  let fbImg = null;
  function fallback() {
    root.classList.add("nogl");
    fbImg = document.createElement("img"); fbImg.className = "sfimg"; fbImg.alt = "";
    cv.parentNode.insertBefore(fbImg, cv);
  }

  /* ---------- start ---------- */
  window.stockingRefresh = () => {
    if (!ITEMS.length) return;
    if (cur && (taken(cur) || hid(cur)) && !target) go(1, !visible);
    const n = pickable().length;
    allB.textContent = "See all " + n + " ›";
    if (window.setStuffCount) window.setStuffCount(n);
    if (!sov.hidden) renderAll();
  };
  async function start() {
    let ok = false;
    try { ok = initGL(); } catch (e) { console.warn("Stocking WebGL off:", e); ok = false; }
    if (!ok) { gl = null; fallback(); }
    useWebp = await webpOK();
    try { await (document.fonts && document.fonts.load ? document.fonts.load("700 40px 'Mountains of Christmas'") : null); } catch (e) {}
    if (gl) { upload(nameTex, nameCanvas()); sizeCanvas(); ready = true; draw(); }
    try {
      const r = await fetch("/stuffers.json"); const j = await r.json(); ITEMS = j.items || [];
    } catch (e) { nameEl.textContent = "Couldn't load stocking stuffers."; return; }
    order = ITEMS.map((_, i) => i).sort(() => Math.random() - 0.5);
    await new Promise(res => { let n = 0; (function chk() { if ((typeof loaded !== "undefined" && loaded) || n++ > 40) return res(); setTimeout(chk, 150); })(); });
    await go(0, true);
    allB.textContent = "See all " + pickable().length + " ›";
    if (window.setStuffCount) window.setStuffCount(pickable().length);
    schedule(); ambient();
    const warm = () => ITEMS.forEach(it => loadImg(src(it)).catch(() => {}));
    ("requestIdleCallback" in window) ? requestIdleCallback(warm, { timeout: 4000 }) : setTimeout(warm, 1500);
  }
  cv.addEventListener("webglcontextlost", e => { e.preventDefault(); ready = false; cancelAnimationFrame(raf); raf = 0; });
  cv.addEventListener("webglcontextrestored", () => { try { if (initGL()) { upload(nameTex, nameCanvas()); ready = true; if (cur) { pending = null; loadImg(src(cur)).then(i => { upload(itemTex, i); hasItem = 1; draw(); }); } } } catch (e) {} });
  if ("ResizeObserver" in window) new ResizeObserver(() => { if (gl && ready && sizeCanvas()) draw(); }).observe(cv);
  if ("IntersectionObserver" in window) new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible) { if (busy()) kickLoop(); else ambient(); } }).observe(root);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) ambient(); });
  start();
  if (/stockingtest/.test(location.hash)) window.__stocking = {
    S, IR: () => IR, stop() { cancelAnimationFrame(raf); raf = 0; clearTimeout(idleT); clearInterval(timer); visible = false; },
    step(dt, n) { for (let i = 0; i < (n || 1); i++) step(dt); }, draw(sc) { scale = sc || 1; draw(); }, go, cur: () => cur, size: () => [cv.width, cv.height]
  };
})();
