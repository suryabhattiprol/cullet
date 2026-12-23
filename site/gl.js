// WebGL2 renderer for Gather. Glass is drawn as glass: each shape gets a surface normal and a
// thickness, so it refracts whatever is behind it, absorbs light by thickness (Beer-Lambert),
// reflects a small studio of soft lights, and emits its own light when hot.
// All positions passed in are CSS pixels of the canvas, y pointing down.

export const SDF_SPAN = 20; // a piece's distance texture covers -20..20 units each way

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for(int i=0;i<5;i++){ v += a*noise(p); p = p*2.03 + 11.7; a *= 0.5; } return v; }
// light given off by hot material, from dull red to near white
vec3 blackbody(float T){
  vec3 c = vec3(0.0);
  c = mix(c, vec3(0.20,0.012,0.004), smoothstep(500.0, 680.0, T));
  c = mix(c, vec3(0.70,0.070,0.006), smoothstep(680.0, 850.0, T));
  c = mix(c, vec3(1.15,0.280,0.015), smoothstep(850.0, 1020.0, T));
  c = mix(c, vec3(1.35,0.580,0.070), smoothstep(1020.0, 1180.0, T));
  c = mix(c, vec3(1.45,0.950,0.330), smoothstep(1180.0, 1350.0, T));
  c = mix(c, vec3(1.55,1.300,0.800), smoothstep(1350.0, 1500.0, T));
  return c;
}
// what a shiny surface reflects: a dim room with two softboxes and a warm floor
vec3 studio(vec3 r){
  vec3 c = mix(vec3(0.015,0.018,0.028), vec3(0.16,0.20,0.28), smoothstep(-0.6, 0.9, -r.y));
  c += vec3(2.6,2.7,2.9) * smoothstep(0.17, 0.08, abs(r.x+0.52)) * smoothstep(0.30, 0.20, abs(r.y+0.50));
  c += vec3(1.1,1.2,1.4) * smoothstep(0.07, 0.02, abs(r.x-0.66)) * smoothstep(0.50, 0.30, abs(r.y+0.15));
  c += vec3(0.55,0.26,0.10) * smoothstep(0.35, 0.95, r.y);
  return c;
}
float sdBox(vec2 p, vec2 b){ vec2 d = abs(p)-b; return length(max(d,0.0)) + min(max(d.x,d.y),0.0); }
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p-a, ba = b-a; return length(pa - ba*clamp(dot(pa,ba)/dot(ba,ba),0.0,1.0)); }
`;

const QUAD_VS = `#version 300 es
in vec2 aPos;
uniform vec4 uRect;
uniform vec2 uRes;
out vec2 vPx;
void main(){
  vPx = uRect.xy + aPos*uRect.zw;
  gl_Position = vec4(vPx.x/uRes.x*2.0-1.0, 1.0-vPx.y/uRes.y*2.0, 0.0, 1.0);
}`;

// ---------- backdrops: furnace (0), glory hole (1), workbench (2) ----------
const BACK_FS = COMMON + `
in vec2 vPx; out vec4 o;
uniform int uMode, uFront;
uniform vec4 uGeo;   // furnace: cx, floor, px per unit. hole: cx, cy, radius. jar: left, rim, width, bottom
uniform vec4 uPipe;  // axis y, head x, radius
uniform vec3 uPage;
uniform float uT, uHot, uFlare;

vec3 clay(vec2 q, float base){
  float n = fbm(q*0.21) - 0.5, g = hash(floor(q*2.3));
  return vec3(0.44,0.24,0.17)*base*(1.0 + n*0.9 + (g-0.5)*0.18);
}
float flames(vec2 p, float scale){
  float n = fbm(vec2(p.x*0.085, p.y*0.050 - uTime*2.1));
  float n2 = fbm(vec2(p.x*0.21 + 7.0, p.y*0.11 - uTime*3.7));
  float h = (20.0 + 62.0*uHot*uHot) * scale * (0.35 + 1.3*noise(vec2(p.x*0.11, uTime*1.3)));
  float f = 1.0 - (p.y + 14.0 + ((n-0.5)*46.0 + (n2-0.5)*22.0)*min(1.0, scale*2.2)) / h;
  return clamp(f, 0.0, 1.0) * smoothstep(70.0, 50.0, abs(p.x)) * smoothstep(-17.0, -10.0, p.y);
}
vec3 fire(float f){
  vec3 c = vec3(1.0,0.12,0.01)*smoothstep(0.02,0.45,f);
  c = mix(c, vec3(1.25,0.38,0.015), smoothstep(0.40,0.75,f));
  return mix(c, vec3(1.30,0.85,0.22), smoothstep(0.76,1.0,f));
}
float potDist(vec2 p){
  vec2 q = vec2(abs(p.x), p.y);
  return min(min(sdSeg(q, vec2(0,-8), vec2(44,-8)), sdSeg(q, vec2(44,-8), vec2(53,2))), sdSeg(q, vec2(53,2), vec2(59,78)));
}
float potHalf(float y){ return y < 2.0 ? mix(44.0, 53.0, clamp((y+8.0)/10.0,0.0,1.0)) : mix(53.0, 59.0, (y-2.0)/76.0); }

vec4 furnace(){
  float s = uGeo.z;
  vec2 p = vec2(vPx.x-uGeo.x, uGeo.y-vPx.y)/s;
  vec3 heat = blackbody(uT);
  if(uFront == 1){
    vec4 c = vec4(0.0);
    if(uHot > 0.02){ // low flames in front of the pot's foot; the walls stay in front of them
      float f = flames(p, 0.24) * smoothstep(0.0,0.25,uHot);
      c = vec4(fire(f), smoothstep(0.02,0.55,f)*0.72*smoothstep(6.0,-8.0,p.y));
    }
    float d = potDist(p) - 4.6;
    if(d < 1.0){
      float round_ = sqrt(clamp(-d/4.6, 0.0, 1.0));
      vec3 wall = clay(p, 0.55 + 0.65*round_);
      wall += heat*0.26*smoothstep(50.0,-10.0,p.y)*(0.4+round_) + heat*0.09;
      wall += vec3(0.20,0.24,0.32)*pow(max(0.0, 1.0-abs(-d/4.6-0.3)*3.0), 3.0)*(1.0-uHot*0.7)*step(p.x,0.0);
      float a = smoothstep(1.0/s, -1.0/s, d);
      c.rgb = mix(c.rgb, wall, a); c.a = a + c.a*(1.0-a);
    }
    return c;
  }
  vec3 col = uPage + vec3(0.22,0.07,0.012)*uHot*uHot*exp(-length(p-vec2(0,40))/55.0);
  float R = 70.0, spring = 60.0;
  float d = p.y > spring ? length(p-vec2(0,spring)) - R : max(abs(p.x)-R, -14.0-p.y);
  if(d < 0.0){ // the refractory hollow
    float n = fbm(p*0.085) , g = fbm(p*0.4);
    vec3 wall = vec3(0.060,0.048,0.050)*(0.55 + 1.1*n + 0.3*g);
    wall += vec3(0.085,0.095,0.12)*(1.0-uHot)*smoothstep(85.0,0.0,length(p-vec2(-6,62)));
    float depth = smoothstep(95.0, 0.0, length((p-vec2(0,26))*vec2(1.0,0.85)));
    wall += heat*(0.10 + 0.55*depth*depth)*(0.55+0.9*n);
    wall *= mix(0.45, 1.0, smoothstep(0.0, 16.0, -d));
    col = wall;
  } else if(d < 18.0 && p.y > -14.0){ // firebricks
    vec2 b; float cell, edge;
    if(p.y > spring){
      float a = atan(p.y-spring, p.x)/3.14159265*11.0;
      cell = floor(a);
      edge = min(min(fract(a), 1.0-fract(a))*3.14159265*(length(p-vec2(0,spring)))/11.0, min(d, 17.0-d));
      b = vec2(a*24.0, d);
    } else {
      float row = (spring-p.y)/14.8;
      cell = floor(row) + (p.x<0.0 ? 20.0 : 40.0);
      edge = min(min(fract(row), 1.0-fract(row))*14.8, min(d, 17.0-d));
      b = vec2(d, p.y);
    }
    edge -= (fbm(b*0.45)-0.5)*1.8;
    float tone = 0.75 + 0.5*hash(vec2(cell, 3.0));
    vec3 br = vec3(0.30,0.125,0.085)*tone*(0.6 + 0.8*fbm(b*0.16 + cell)) * (0.85 + 0.3*hash(floor(p*2.0)));
    br *= 1.0 - 0.35*smoothstep(0.62, 0.75, fbm(p*0.55));
    float bevel = smoothstep(0.0, 2.6, edge);
    br *= mix(0.55, 1.0, bevel);
    br += vec3(0.10,0.09,0.10)*(1.0-bevel)*smoothstep(0.0,0.6,edge)*step(0.0, p.y-40.0)*0.6;
    br *= 1.0 + 0.5*smoothstep(-70.0, 130.0, p.y - p.x);
    br += heat*0.34*exp(-d/4.5)*(0.6+0.6*fbm(b*0.3));
    br += br*heat*0.8*exp(-length(p)/90.0);
    col = mix(vec3(0.035,0.030,0.030), br, smoothstep(-0.1, 0.5, edge));
  }
  // hearth slab
  float hw = 100.0 - (-14.0-p.y)*0.45;
  if(p.y <= -14.0 && p.y > -30.0 && abs(p.x) < hw){
    float n = fbm(p*vec2(0.12,0.3));
    vec3 st = vec3(0.14,0.135,0.140)*(0.55+0.9*n)*(0.85+0.3*hash(floor(p*1.7)));
    float lip = smoothstep(-17.0,-14.0,p.y);
    st *= 0.7 + 1.0*lip;
    st += heat*0.45*exp(-length(p*vec2(0.55,2.0)-vec2(0,-28))/28.0);
    col = st*smoothstep(0.0, 2.0, hw-abs(p.x));
  }
  if(p.y <= -30.0) col *= 1.0 - 0.5*smoothstep(14.0,0.0,-30.0-p.y)*smoothstep(108.0,80.0,abs(p.x));
  // flames behind the pot
  if(uHot > 0.02){
    float f = flames(p, 1.0);
    col = mix(col, fire(f), smoothstep(0.02,0.5,f)*0.88*smoothstep(0.0,0.25,uHot));
  }
  // inside of the pot
  float x = p.x/potHalf(clamp(p.y,-8.0,78.0));
  float arc_ = sqrt(max(0.0, 1.0-x*x));
  if(p.y > -8.0 && p.y < 78.0 + 8.0*arc_ && abs(x) < 1.0){
    float curve = sqrt(max(0.0, 1.0-x*x*0.92));
    vec3 in_ = clay(p*vec2(1.0,1.0), 0.20 + 0.34*curve);
    // cold, the pot is lit softly from above so the glass has something to bend
    in_ += vec3(0.20,0.215,0.24)*curve*(1.0-uHot)*smoothstep(95.0, -20.0, length((p-vec2(-8,24))*vec2(0.9,1.1))+20.0)*(0.7+0.6*fbm(p*0.12));
    in_ *= 1.0 - 0.55*smoothstep(58.0, 78.0, p.y);
    in_ += heat*(0.07 + 0.22*smoothstep(55.0,-8.0,p.y))*curve;
    float lip = smoothstep(3.6, 1.6, 78.0 + 8.0*arc_ - p.y);
    in_ = mix(in_, clay(p, 0.8 + 0.3*noise(p*0.4)) + heat*0.18, lip);
    col = in_;
  }
  return vec4(col, 1.0);
}

vec4 hole(){
  vec2 p = (vPx-uGeo.xy)/uGeo.z;
  float r = length(p), a = atan(p.y, p.x);
  vec3 col = uPage + vec3(0.30,0.09,0.012)*(0.6+uFlare)*exp(-max(r-1.0,0.0)*3.0);
  if(r < 1.0){
    float n = fbm(vec2(a*2.5 + uTime*0.25, r*3.5 - uTime*0.55));
    float n2 = fbm(p*5.0 + vec2(0.0, uTime*1.4));
    vec3 g = vec3(0.075,0.020,0.012)*(0.5+1.2*fbm(p*7.0));
    g += vec3(0.62,0.13,0.010)*smoothstep(1.0,0.05,r)*(0.35+1.1*n)*(0.8+0.5*uFlare);
    g += vec3(0.85,0.42,0.05)*smoothstep(0.62,0.0,r)*(0.4+1.2*n2)*(0.55+uFlare);
    g *= mix(0.3, 1.0, smoothstep(1.0, 0.8, r));
    col = g;
  } else if(r < 1.27){
    float k = a/6.2831853*16.0;
    float edge = min(min(fract(k),1.0-fract(k))*r*0.39, min(r-1.0, 1.27-r)) - (fbm(p*14.0)-0.5)*0.035;
    vec3 br = vec3(0.27,0.12,0.082)*(0.7+0.6*hash(vec2(floor(k),1.0)))*(0.55+0.9*fbm(p*6.0))*(0.85+0.3*hash(floor(p*90.0)));
    br *= mix(0.5,1.0,smoothstep(0.0,0.05,edge));
    br += vec3(1.0,0.30,0.03)*exp(-(r-1.0)*20.0)*(0.55+uFlare);
    br *= 1.0 + 0.5*smoothstep(0.6,-1.0,p.y+p.x*0.6);
    col = mix(vec3(0.030,0.024,0.026), br, smoothstep(-0.002,0.015,edge));
  }
  float fl = uFlare*smoothstep(0.85,1.05,r)*smoothstep(1.75,1.05,r + (fbm(vec2(a*6.0, r*4.0-uTime*4.0))-0.5)*1.3);
  col += vec3(1.5,0.55,0.06)*fl;
  // the blowpipe
  float pr = uPipe.z, v = (vPx.y-uPipe.x)/pr;
  if(abs(v) < 1.0 && vPx.x < uPipe.y){
    vec3 n = vec3(0.0, v, sqrt(1.0-v*v));
    vec3 m = studio(reflect(vec3(0,0,-1), n))*vec3(0.36,0.39,0.44) + vec3(0.10,0.11,0.13)*n.z;
    m += vec3(0.75,0.78,0.85)*pow(max(0.0, dot(n, normalize(vec3(0.0,-0.65,0.75)))), 24.0);
    m *= 0.85 + 0.3*hash(floor(vPx*vec2(0.5,1.0)));
    float grip = step(fract((vPx.x + v*pr*0.6)/(pr*1.5)), 0.82)*step(vPx.x, uPipe.y*0.42);
    m = mix(m, vec3(0.13,0.065,0.035)*(0.4+n.z)*(0.6+0.8*noise(vPx*0.25)), grip);
    float warm = smoothstep(uPipe.y-pr*22.0, uPipe.y, vPx.x);
    m += blackbody(uT)*warm*warm*warm*0.85;
    col = mix(col, m, smoothstep(1.0, 1.0-1.5/pr, abs(v)));
  }
  return vec4(col, 1.0);
}

vec4 bench(){
  float x0 = uGeo.x, rim = uGeo.y, w = uGeo.z, bottom = uGeo.w;
  vec2 mid = vec2(x0+w*0.5, (rim+bottom)*0.5);
  vec3 col = uPage;
  float lamp = smoothstep(w*1.25, 0.0, length((vPx-mid)*vec2(1.0,0.72)));
  col += vec3(0.42,0.45,0.50)*lamp*lamp*(0.9+0.2*fbm(vPx*0.012));
  float table = bottom + 8.0;
  if(vPx.y > table){
    float n = fbm(vec2(vPx.x*0.006, vPx.y*0.09));
    vec3 wood = vec3(0.10,0.062,0.040)*(0.5+1.0*n);
    wood *= 0.55 + 0.9*smoothstep(w*1.2, 0.0, abs(vPx.x-mid.x));
    wood *= 1.0 - 0.65*smoothstep(26.0,0.0,vPx.y-table)*smoothstep(w*0.62, w*0.45, abs(vPx.x-mid.x));
    col = mix(col, wood, smoothstep(uRes.y, table, vPx.y));
  }
  return vec4(col, 1.0);
}

void main(){
  vec4 c = uMode == 0 ? furnace() : uMode == 1 ? hole() : bench();
  if(uFront == 0){ // melt into the page at the canvas edges
    vec2 e = min(vPx, uRes-vPx);
    float fade = smoothstep(0.0, 38.0, min(e.x, e.y));
    c.rgb = mix(uPage, c.rgb, fade);
  }
  o = c;
}`;

// ---------- one broken piece, a molten blob of it, or a drip ----------
const SHARD_FS = COMMON + `
in vec2 vPx; out vec4 o;
uniform sampler2D uSdf, uBg;
uniform vec2 uCenter, uScale;
uniform float uAngle, uUnit, uRound, uRad, uSeed, uT, uHot, uAlpha;
uniform int uKind;      // 0 bottle, 1 pane, 2 tube, 3 powder, 4 crystal
uniform vec3 uTint;     // colour of light after crossing one typical thickness

float shape(vec2 q){
  float a = atan(q.y, q.x);
  float goo = uRad*(0.92 + 0.13*sin(3.0*a+uSeed) + 0.06*sin(5.0*a + uSeed*2.0 + uTime*1.3));
  float blob = length(q) - goo;
  float sharp = (texture(uSdf, q/40.0+0.5).r - 0.5)*16.0;
  return mix(sharp, blob, uRound);
}
float heightAt(vec2 q){
  float d = shape(q);
  float bw = mix(uKind == 1 ? 1.1 : uKind == 2 ? 2.6 : 2.0, uRad, uRound);
  float t = clamp(-d/bw, 0.0, 1.0);
  float h = sqrt(t*(2.0-t))*bw*0.75;
  if(uRound < 0.99){
    float wob = (uKind == 3 || uKind == 4) ? 2.4*fbm(q*1.3+uSeed) : 0.0;
    if(uKind == 0) wob = (1.1*sin(q.x*0.26 + uSeed) + 0.5*noise(q*0.33+uSeed))*(1.0-uRound);
    if(uKind == 1) wob = 0.30*noise(q*0.22+uSeed) + 0.9*smoothstep(0.55,0.8,noise(q*0.17+uSeed*3.0));
    h += wob*(1.0-uRound)*smoothstep(0.0,-1.0,d);
  }
  return h;
}
void main(){
  vec2 r = (vPx-uCenter)/uUnit;
  float c = cos(uAngle), s = sin(uAngle);
  vec2 sr = r/uScale;
  vec2 q = vec2(c*sr.x + s*sr.y, -s*sr.x + c*sr.y);
  float d = shape(q);
  float aa = 1.0/uUnit;
  if(d > aa) discard;
  float e = 0.45;
  float h = heightAt(q);
  vec2 gq = vec2(heightAt(q+vec2(e,0))-heightAt(q-vec2(e,0)), heightAt(q+vec2(0,e))-heightAt(q-vec2(0,e)))/(2.0*e);
  vec2 g = vec2(c*gq.x - s*gq.y, s*gq.x + c*gq.y);
  vec3 n = normalize(vec3(-g, 1.0));
  vec3 refl = reflect(vec3(0,0,-1), n);
  float fres = 0.04 + 0.96*pow(1.0-n.z, 4.0);
  vec3 L = normalize(vec3(-0.45,-0.65,0.62));
  float spec = pow(max(0.0, dot(n, normalize(L+vec3(0,0,1)))), 90.0);
  vec3 col;
  float alpha = smoothstep(aa, -aa, d)*uAlpha;
  if(uKind == 3 || uKind == 4){ // granules: opaque, rough
    vec2 cellq = floor(q*2.6);
    float grain = hash(cellq+uSeed);
    vec3 nn = normalize(n + vec3(hash(cellq+2.0)-0.5, hash(cellq+5.0)-0.5, 0.0)*1.1);
    col = uTint*(0.14 + 0.62*max(0.0, dot(nn, L)) + 0.22*grain);
    col += step(0.965, grain)*(uKind == 4 ? 0.9 : 0.45);
    col = mix(col, col*0.35 + blackbody(uT)*(0.6+0.4*grain), uHot);
  } else {
    float thick = clamp(h/(uKind == 2 ? 2.0 : 1.7), 0.0, 1.8);
    if(uKind == 1) thick = 0.55 + 0.25*thick;
    vec2 off = n.xy*uUnit*(3.2 + 2.6*h)/uRes;
    off.y = -off.y;
    vec2 uv = vec2(vPx.x/uRes.x, 1.0-vPx.y/uRes.y);
    vec3 bg = vec3(texture(uBg, uv - off*1.06).r, texture(uBg, uv - off).g, texture(uBg, uv - off*0.93).b);
    vec3 tint = max(uTint, vec3(0.02));
    float path = thick*(1.0 + 1.4*(1.0-n.z));
    // window glass looks almost clear face on and deep green along a cut edge
    if(uKind == 1) tint = mix(tint, vec3(0.20,0.62,0.45), smoothstep(-1.6,-0.2,d));
    vec3 through = pow(tint, vec3(path));
    col = bg*through*1.18;
    col += tint*(1.0-through*0.6)*0.14*(1.0-uHot);          // light scattered inside
    float rim = smoothstep(-1.3, -0.15, d)*(1.0-uRound*0.6);
    float face = max(0.0, dot(normalize(vec3(n.xy+1e-4, 0.35)), L));
    col += mix(tint, vec3(1.0), 0.45)*rim*(0.14 + 0.85*pow(face,3.0))*(1.0-uHot*0.7);
    col += studio(refl)*fres*(1.0-uHot*0.55);
    col += vec3(1.0,0.98,0.95)*spec*mix(1.6, 1.1, uHot);
    float inner = smoothstep(0.62,0.8,noise(q*0.9+uSeed*5.0));
    col += inner*0.05*tint*(1.0-uHot);
    if(uHot > 0.0){ // incandescence: brightest where the glass is thick, a darker skin at the edge
      float swirl = fbm(q*0.28 + uSeed + vec2(0.0, -uTime*0.35));
      vec3 glow = blackbody(uT - 110.0 + 150.0*clamp(thick,0.0,1.0) + 150.0*(swirl-0.5));
      glow *= mix(vec3(1.0), tint, 0.22);
      glow *= mix(0.52, 1.0, smoothstep(-0.1, -uRad*0.55, d));
      col = mix(col, col*0.25 + glow, uHot);
    }
    float body = clamp(0.62 + 0.3*path + fres + spec + rim*0.3, 0.0, 1.0);
    if(uKind == 1){ // a flat face mirrors a whole window of light at once
      float band = dot(q, vec2(0.80,0.60)) + 7.0*sin(uAngle*2.0+uSeed);
      float sheen = (smoothstep(3.4,0.6,abs(band+2.0)) + 0.6*smoothstep(1.2,0.2,abs(band-3.5)))*(1.0-uRound)*(1.0-uHot);
      col += vec3(0.34,0.44,0.50)*sheen + vec3(0.045,0.075,0.080)*(1.0-uHot);
      body = max(body, 0.72 + 0.25*sheen);
    }
    alpha *= mix(body, 1.0, max(uHot, uRound*0.5));
  }
  o = vec4(col, alpha);
}`;

// ---------- the gather: a solid of revolution hanging from the pipe ----------
const N = 40;
const GATHER_FS = COMMON + `
in vec2 vPx; out vec4 o;
uniform sampler2D uBg;
uniform float uTop[${N}], uBot[${N}];
uniform float uStart, uLen, uUnit, uT, uFluid, uSpin, uCrack;
uniform vec3 uTint;
uniform vec4 uBubble; // cx, cy, rx, ry

vec2 edge(float u){
  float k = clamp(u,0.0,1.0)*float(${N - 1});
  int i = int(floor(k)); int j = min(i+1, ${N - 1});
  return mix(vec2(uTop[i],uBot[i]), vec2(uTop[j],uBot[j]), fract(k));
}
vec2 cell(vec2 p){ // distance to the nearest two seeds, for cracks
  vec2 i = floor(p), f = fract(p); float a = 8.0, b = 8.0;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g = vec2(x,y); vec2 r = g + vec2(hash(i+g), hash(i+g+19.1)) - f; float d = dot(r,r);
    if(d < a){ b = a; a = d; } else if(d < b) b = d;
  }
  return vec2(sqrt(a), sqrt(b));
}
void main(){
  float u = (vPx.x-uStart)/uLen;
  if(u < 0.0 || u > 1.0) discard;
  vec2 ed = edge(u);
  float mid = (ed.x+ed.y)*0.5, h = max((ed.y-ed.x)*0.5, 0.001);
  float q = (vPx.y-mid)/h;
  float inside = (1.0-abs(q))*h;
  float aa = smoothstep(-0.8, 0.8, inside);
  if(aa <= 0.0) discard;
  float z = sqrt(max(0.0, 1.0-q*q));
  float du = 1.0/float(${N - 1});
  vec2 ea = edge(u-du), eb = edge(u+du);
  float dh = ((eb.y-eb.x)-(ea.y-ea.x))*0.5/(2.0*du*uLen);
  vec3 n = normalize(vec3(clamp(-dh,-3.0,3.0)*abs(q) - dh*0.4, q, max(z, 0.04)));
  float thick = z*h/(uUnit*19.0);
  float hot = smoothstep(520.0, 820.0, uT);
  vec2 off = n.xy*h*(0.55 + 0.35*(1.0-z))/uRes; off.y = -off.y;
  vec2 uv = vec2(vPx.x/uRes.x, 1.0-vPx.y/uRes.y);
  vec3 bg = vec3(texture(uBg, uv-off*1.05).r, texture(uBg, uv-off).g, texture(uBg, uv-off*0.95).b);
  vec3 tint = max(uTint, vec3(0.02));
  vec3 col = bg*pow(tint, vec3(0.5 + 1.7*thick))*1.2 + tint*0.06*thick;
  // incandescence, stirred slowly as the pipe turns
  vec2 sp = vec2(u*5.0, asin(clamp(q,-1.0,1.0))*2.2 + uSpin*1.4);
  float swirl = fbm(sp + fbm(sp*1.7 + uTime*0.25));
  float streak = fbm(vec2(u*2.0, sp.y*3.0));
  float core = clamp(thick, 0.0, 1.0)*z;
  vec3 glow = blackbody(uT - 120.0 + 210.0*core + 190.0*(swirl-0.5) + 80.0*(streak-0.5));
  glow *= mix(vec3(1.0), tint, 0.20);
  float opacity = hot*(0.62 + 0.30*core);
  col = col*(1.0-opacity) + glow*opacity;
  col *= 1.0 - 0.22*hot*pow(1.0-z, 2.0); // the chilled outer skin is darker
  // the trapped bubble
  vec2 b = (vPx-uBubble.xy)/max(uBubble.zw, vec2(0.001));
  float br = length(b);
  if(br < 1.0){
    float bz = sqrt(1.0-br*br);
    vec2 o2 = b*uBubble.zw*0.45/uRes; o2.y = -o2.y;
    vec3 hollow = texture(uBg, uv+o2).rgb*tint*0.9 + glow*0.35;
    col = mix(col, hollow, 0.55*bz);
    col += (glow*0.9 + vec3(0.25))*pow(br, 9.0)*0.75;
    col += vec3(1.2)*smoothstep(0.17,0.0,length(b-vec2(-0.45,-0.55)))*0.5;
  }
  vec3 refl = reflect(vec3(0,0,-1), n);
  float fres = 0.04 + 0.96*pow(1.0-n.z, 4.0);
  col += studio(refl)*fres*(1.0-hot*0.45);
  vec3 H = normalize(vec3(-0.45,-0.65,0.62)+vec3(0,0,1));
  col += vec3(1.1,1.08,1.05)*(pow(max(0.0,dot(n,H)), 140.0)*1.5 + pow(max(0.0,dot(n,H)), 18.0)*0.10);
  col += vec3(0.9,0.95,1.0)*smoothstep(0.035,0.0,abs(q+0.62+0.05*sin(u*7.0)))*smoothstep(0.2,0.45,u)*smoothstep(0.86,0.6,u)*0.45;
  if(uCrack > 0.0){
    vec2 p = (vPx - vec2(uStart+uLen*0.56, mid))/(uUnit*7.0);
    p += (vec2(fbm(p*2.3), fbm(p*2.3+9.0))-0.5)*0.55;
    vec2 v = cell(p*1.15 + 3.0);
    float reach = smoothstep(uCrack*4.6, uCrack*4.6-1.0, length(p));
    float line_ = smoothstep(0.055, 0.0, v.y-v.x)*reach;
    col = mix(col, vec3(0.95,0.98,1.05) + glow*0.3, line_*0.85);
    col *= 1.0 - 0.35*smoothstep(0.16,0.055,v.y-v.x)*(1.0-line_)*reach;
    col += step(0.55, hash(floor(v*6.0)))*0.05*reach;
  }
  o = vec4(col, aa);
}`;

// ---------- the pool of melted glass in the pot ----------
const POOL_FS = COMMON + `
in vec2 vPx; out vec4 o;
uniform sampler2D uBg;
uniform vec3 uGeo, uTint;
uniform float uDepth, uFlow, uT;
void main(){
  float s = uGeo.z;
  vec2 p = vec2(vPx.x-uGeo.x, uGeo.y-vPx.y)/s;
  float half_ = (p.y < 2.0 ? mix(44.0,53.0,clamp((p.y+8.0)/10.0,0.0,1.0)) : mix(53.0,59.0,(p.y-2.0)/76.0)) - 2.0;
  float wave = uFlow*(1.3*sin(p.x*0.13 + uTime*2.4) + 0.7*sin(p.x*0.31 - uTime*3.6) + 1.6*(noise(vec2(p.x*0.09, uTime*0.9))-0.5));
  float meniscus = 2.2*smoothstep(half_-7.0, half_, abs(p.x));
  float surf = -7.0 + uDepth + wave + meniscus;
  float below = surf - p.y;
  if(below < -1.0/s || abs(p.x) > half_ || p.y < -6.0) discard;
  float lip = smoothstep(4.5, 0.0, below);
  vec3 n = normalize(vec3(-wave*0.08 + noise(p*0.2+uTime*0.3)*0.2-0.1, -lip*1.6, 1.0));
  vec2 uv = vec2(vPx.x/uRes.x, 1.0-vPx.y/uRes.y);
  vec2 off = n.xy*s*9.0/uRes; off.y = -off.y;
  vec3 tint = max(uTint, vec3(0.03));
  vec3 col = texture(uBg, uv - off + vec2(0.0, noise(p*0.11 - uTime*0.4)*0.012)).rgb * pow(tint, vec3(1.6))*0.9;
  float hot = smoothstep(520.0, 820.0, uT);
  vec2 sp = p*0.07;
  float swirl = fbm(sp + vec2(fbm(sp*1.6 + uTime*0.18), fbm(sp*1.6 - uTime*0.22))*1.7);
  float x = p.x/half_;
  vec3 glow = blackbody(uT - 90.0 + 320.0*(swirl-0.5) + 80.0*(1.0-x*x) - 90.0*smoothstep(20.0,0.0,p.y+6.0));
  glow *= mix(vec3(1.0), tint, 0.22);
  col = col*(1.0-hot*0.85) + glow*hot*0.95;
  col *= 0.72 + 0.28*sqrt(max(0.0, 1.0-x*x*0.85));
  col += studio(reflect(vec3(0,0,-1), n))*(0.05 + 0.5*pow(1.0-n.z,3.0))*(1.0-hot*0.4);
  col += (glow*0.7 + 0.25)*smoothstep(1.1, 0.0, abs(below-0.6));
  float bub = smoothstep(0.80, 0.88, noise(p*0.33 + vec2(0.0,-uTime*1.3)));
  col += bub*(glow*0.35+0.05)*uFlow;
  o = vec4(col, smoothstep(-1.0/s, 1.0/s, below)*0.96);
}`;

// ---------- a bed of powder in the jar, and the jar's own glass ----------
const GRAIN_FS = COMMON + `
in vec2 vPx; out vec4 o;
uniform vec4 uBed; // left, top, width, bottom
uniform vec3 uTint;
uniform float uSeed;
void main(){
  float top = uBed.y + (fbm(vec2(vPx.x*0.025, uSeed))-0.5)*9.0;
  if(vPx.y < top || vPx.y > uBed.w || vPx.x < uBed.x || vPx.x > uBed.x+uBed.z) discard;
  vec2 c = floor(vPx/2.2);
  float a = hash(c+uSeed), b = noise(vPx*0.11+uSeed);
  float x = (vPx.x-uBed.x)/uBed.z*2.0-1.0;
  vec3 col = uTint*(0.22 + 0.42*a*a + 0.30*b) + step(0.975, a)*0.45;
  col *= 0.55 + 0.45*sqrt(max(0.0,1.0-x*x*0.9));
  col *= 1.0 + 0.35*smoothstep(7.0,0.0,vPx.y-top);
  o = vec4(col, smoothstep(0.0,1.5,vPx.y-top));
}`;

const JAR_FS = COMMON + `
in vec2 vPx; out vec4 o;
uniform vec4 uGeo; // left, rim, width, bottom
void main(){
  float w = uGeo.z, x0 = uGeo.x, rim = uGeo.y, bot = uGeo.w;
  float cx = x0+w*0.5, x = (vPx.x-cx)/(w*0.5+9.0);
  vec3 col = vec3(0.0); float a = 0.0;
  float ry = w*0.055;
  float top = rim - 14.0;
  float d = sdBox(vPx - vec2(cx, (top+bot+9.0)*0.5), vec2(w*0.5+9.0-16.0, (bot+9.0-top)*0.5-16.0)) - 16.0;
  float within = step(top, vPx.y)*step(vPx.y, bot+9.0)*step(abs(x), 1.0);
  if(within > 0.0 && d < 1.0){
    float side = smoothstep(0.86, 1.0, abs(x));
    a = side*0.45;
    col = mix(vec3(0.28,0.42,0.45), vec3(0.85,0.95,1.0), smoothstep(0.95,1.0,abs(x)));
    float s1 = smoothstep(0.045,0.0,abs(x+0.78))*0.55, s2 = smoothstep(0.015,0.0,abs(x+0.68))*0.5, s3 = smoothstep(0.10,0.0,abs(x-0.80))*0.16;
    float fadeY = smoothstep(top+12.0, top+70.0, vPx.y)*smoothstep(bot-6.0, bot-50.0, vPx.y);
    float streak = (s1+s2+s3)*fadeY;
    col = mix(col, vec3(1.0), clamp(streak*1.8,0.0,1.0)); a = max(a, streak);
    float base = smoothstep(bot-2.0, bot+4.0, vPx.y);
    a = max(a, base*0.6); col = mix(col, vec3(0.45,0.65,0.68)*(0.6+0.8*noise(vec2(vPx.x*0.03,0.0))), base*0.8);
    a = max(a, smoothstep(1.0,0.0,abs(d+1.0))*0.75);
  }
  float ring = abs(length((vPx-vec2(cx, top))/vec2(w*0.5+9.0, ry)) - 1.0)*ry;
  float lip = smoothstep(3.5, 0.5, ring);
  if(lip > 0.0){ col = mix(col, vec3(0.75,0.90,0.95) + 0.3*smoothstep(0.4,0.9,-x*0.8+0.3), lip); a = max(a, lip*0.85); }
  o = vec4(col, a);
}`;

const SPARK_VS = `#version 300 es
in vec4 aSpark; // x, y, size, brightness
uniform vec2 uRes; uniform float uDpr;
out float vLife;
void main(){
  vLife = aSpark.w;
  gl_PointSize = aSpark.z*uDpr;
  gl_Position = vec4(aSpark.x/uRes.x*2.0-1.0, 1.0-aSpark.y/uRes.y*2.0, 0.0, 1.0);
}`;
const SPARK_FS = `#version 300 es
precision highp float;
in float vLife; out vec4 o;
void main(){
  float d = length(gl_PointCoord-0.5)*2.0;
  o = vec4(vec3(2.0,1.05,0.30)*smoothstep(1.0,0.0,d)*vLife, 1.0);
}`;

const POST_VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos; gl_Position = vec4(aPos*2.0-1.0, 0.0, 1.0); }`;
const BRIGHT_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex;
void main(){ vec3 c = texture(uTex, vUv).rgb; float m = max(c.r, max(c.g, c.b)); o = vec4(c*smoothstep(0.55, 1.35, m), 1.0); }`;
const BLUR_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep;
void main(){
  vec3 c = texture(uTex, vUv).rgb*0.227;
  float w[4] = float[](0.1946, 0.1216, 0.054, 0.0162);
  for(int i=0;i<4;i++){ vec2 d = uStep*float(i+1)*1.4; c += (texture(uTex, vUv+d).rgb + texture(uTex, vUv-d).rgb)*w[i]; }
  o = vec4(c, 1.0);
}`;
const FINAL_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex, uGlow, uWide; uniform vec3 uPage;
void main(){
  vec3 c = texture(uTex, vUv).rgb;
  vec3 glow = texture(uGlow, vUv).rgb*0.55 + texture(uWide, vUv).rgb*0.55;
  vec2 e = min(vUv, 1.0-vUv);
  c += glow*smoothstep(0.0, 0.07, min(e.x, e.y));
  c = mix(c, 1.0 - exp(-(c-0.7)*1.6)*0.3 - 0.0, step(0.7, c)); // soft shoulder, so bright glass does not clip flat
  c += (fract(sin(dot(vUv, vec2(12.9898,78.233)))*43758.5453)-0.5)/255.0;
  o = vec4(c, 1.0);
}`;

export function createRenderer(canvas, page) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
  if (!gl) return null;
  const hdr = gl.getExtension("EXT_color_buffer_float") ? [gl.RGBA16F, gl.HALF_FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    }
    gl.bindAttribLocation(p, 0, vs === SPARK_VS ? "aSpark" : "aPos");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p));
    const where = {};
    return { p, at: (n) => (n in where ? where[n] : (where[n] = gl.getUniformLocation(p, n))) };
  }
  const programs = {
    back: program(QUAD_VS, BACK_FS), shard: program(QUAD_VS, SHARD_FS), gather: program(QUAD_VS, GATHER_FS),
    pool: program(QUAD_VS, POOL_FS), grain: program(QUAD_VS, GRAIN_FS), jar: program(QUAD_VS, JAR_FS),
    spark: program(SPARK_VS, SPARK_FS), bright: program(POST_VS, BRIGHT_FS), blur: program(POST_VS, BLUR_FS), final: program(POST_VS, FINAL_FS),
  };

  const quad = gl.createVertexArray(), quadBuf = gl.createBuffer();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const sparkVao = gl.createVertexArray(), sparkBuf = gl.createBuffer();
  gl.bindVertexArray(sparkVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

  function texture(w, h, internal, format, type, data) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }
  function target(w, h) {
    const tex = texture(w, h, hdr[0], gl.RGBA, hdr[1], null), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  }

  let W = 0, H = 0, dpr = 1, targets = null, time = 0;
  function resize(w, h) {
    const d = Math.min(1.5, devicePixelRatio || 1);
    if (w === W && h === H && d === dpr) return;
    W = w; H = h; dpr = d;
    canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
    if (targets) for (const t of Object.values(targets)) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    const half = (k) => [Math.max(2, canvas.width >> k), Math.max(2, canvas.height >> k)];
    targets = { bg: target(...half(0)), scene: target(...half(0)), a: target(...half(2)), b: target(...half(2)), c: target(...half(3)), d: target(...half(3)) };
  }

  const bind = (t) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : canvas.width, t ? t.h : canvas.height); };
  function use(name, textures = {}) {
    const p = programs[name];
    gl.useProgram(p.p);
    gl.uniform2f(p.at("uRes"), W, H);
    gl.uniform1f(p.at("uTime"), time);
    Object.entries(textures).forEach(([n, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.at(n), i); });
    return p;
  }
  function draw(p, x, y, w, h) {
    gl.uniform4f(p.at("uRect"), x, y, w, h);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  function backdrop(o, front) {
    const p = use("back");
    gl.uniform1i(p.at("uMode"), o.mode);
    gl.uniform1i(p.at("uFront"), front);
    gl.uniform4f(p.at("uGeo"), ...o.geo);
    gl.uniform4f(p.at("uPipe"), ...(o.pipe || [-999, -999, 1]), 0);
    gl.uniform3f(p.at("uPage"), ...page);
    gl.uniform1f(p.at("uT"), o.T ?? 20);
    gl.uniform1f(p.at("uHot"), o.hot || 0);
    gl.uniform1f(p.at("uFlare"), o.flare || 0);
    draw(p, 0, 0, W, H);
  }

  return {
    resize,
    /** A distance field (n x n, -20..20 units, stored as 0..255) for one piece outline. */
    distanceTexture: (data, n) => texture(n, n, gl.R8, gl.RED, gl.UNSIGNED_BYTE, data),
    begin(o, t) {
      time = t;
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      bind(targets.bg);
      backdrop(o, 0);
      bind(targets.scene);
      backdrop(o, 0);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    },
    front: (o) => backdrop(o, 1),
    shard(o) {
      const p = use("shard", { uSdf: o.sdf, uBg: targets.bg.tex });
      gl.uniform2f(p.at("uCenter"), o.x, o.y);
      gl.uniform2f(p.at("uScale"), o.sx ?? 1, o.sy ?? 1);
      gl.uniform1f(p.at("uAngle"), o.angle);
      gl.uniform1f(p.at("uUnit"), o.unit);
      gl.uniform1f(p.at("uRound"), o.round || 0);
      gl.uniform1f(p.at("uRad"), o.rad);
      gl.uniform1f(p.at("uSeed"), o.seed);
      gl.uniform1f(p.at("uT"), o.T ?? 20);
      gl.uniform1f(p.at("uHot"), o.hot || 0);
      gl.uniform1f(p.at("uAlpha"), o.alpha ?? 1);
      gl.uniform1i(p.at("uKind"), o.kind);
      gl.uniform3f(p.at("uTint"), ...o.tint);
      const reach = (o.rad * 1.9 + 3) * o.unit * Math.max(o.sx ?? 1, o.sy ?? 1);
      draw(p, o.x - reach, o.y - reach, reach * 2, reach * 2);
    },
    gather(o) {
      const p = use("gather", { uBg: targets.bg.tex });
      gl.uniform1fv(p.at("uTop[0]"), o.top);
      gl.uniform1fv(p.at("uBot[0]"), o.bot);
      for (const [n, v] of [["uStart", o.start], ["uLen", o.len], ["uUnit", o.unit], ["uT", o.T], ["uFluid", o.fluid], ["uSpin", o.spin], ["uCrack", o.crack]]) gl.uniform1f(p.at(n), v);
      gl.uniform3f(p.at("uTint"), ...o.tint);
      gl.uniform4f(p.at("uBubble"), ...o.bubble);
      const y0 = Math.min(...o.top) - 2, y1 = Math.max(...o.bot) + 2;
      draw(p, o.start - 2, y0, o.len + 4, y1 - y0);
    },
    pool(o) {
      const p = use("pool", { uBg: targets.bg.tex });
      gl.uniform3f(p.at("uGeo"), o.cx, o.floor, o.unit);
      gl.uniform3f(p.at("uTint"), ...o.tint);
      gl.uniform1f(p.at("uDepth"), o.depth);
      gl.uniform1f(p.at("uFlow"), o.flow);
      gl.uniform1f(p.at("uT"), o.T);
      draw(p, o.cx - 62 * o.unit, o.floor - (o.depth + 4) * o.unit, 124 * o.unit, (o.depth + 12) * o.unit);
    },
    grain(o) {
      const p = use("grain");
      gl.uniform4f(p.at("uBed"), o.left, o.top, o.width, o.bottom);
      gl.uniform3f(p.at("uTint"), ...o.tint);
      gl.uniform1f(p.at("uSeed"), o.seed);
      draw(p, o.left, o.top - 8, o.width, o.bottom - o.top + 8);
    },
    jar(geo) {
      const p = use("jar");
      gl.uniform4f(p.at("uGeo"), ...geo);
      draw(p, geo[0] - 14, geo[1] - geo[2] * 0.12 - 20, geo[2] + 28, geo[3] - geo[1] + geo[2] * 0.12 + 36);
    },
    clip(x, y, w, h) {
      const k = canvas.width / W;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.round(x * k), Math.round((H - y - h) * k), Math.round(w * k), Math.round(h * k));
    },
    unclip: () => gl.disable(gl.SCISSOR_TEST),
    sparks(data) {
      if (!data.length) return;
      const p = use("spark");
      gl.uniform1f(p.at("uDpr"), canvas.width / W);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(sparkVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW);
      gl.drawArrays(gl.POINTS, 0, data.length / 4);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    },
    /** Bloom the bright parts, then put the picture on screen. */
    end() {
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      const pass = (name, out, textures, step) => {
        bind(out);
        const p = use(name, textures);
        if (step) gl.uniform2f(p.at("uStep"), ...step);
        if (name === "final") gl.uniform3f(p.at("uPage"), ...page);
        draw(p, 0, 0, W, H);
      };
      const { scene, a, b, c, d } = targets;
      pass("bright", a, { uTex: scene.tex });
      pass("blur", b, { uTex: a.tex }, [1 / a.w, 0]);
      pass("blur", a, { uTex: b.tex }, [0, 1 / a.h]);
      pass("blur", d, { uTex: a.tex }, [1.6 / c.w, 0]);
      pass("blur", c, { uTex: d.tex }, [0, 1.6 / c.h]);
      pass("final", null, { uTex: scene.tex, uGlow: a.tex, uWide: c.tex });
    },
  };
}
