#!/usr/bin/env python3
"""The fair-weather sky of Tools/day-clouds.js, rendered once, offline.

A field of small cumulus with level bases about 1 km up, marched as volumes
with the sun where `day` has it (presets.day in Tools/daylight.js), seen from
the road as one panorama round the horizon. Everything comes from the noise
below: no photographs, no third-party material.

  u  azimuth, atan(z, x), once round     v  sine of the elevation, 0 to TOP
  R  cover of the cumulus   G  light on it (sun and sky)   B  high cirrus

Run from game/:  python3 Art/day-clouds.py [preview.png]
Writes Tools/day-clouds-map.js. Needs Mesa software EGL and ffmpeg; about half a minute.
"""
import os, sys, base64, subprocess, tempfile
os.environ.update(EGL_PLATFORM='surfaceless', LIBGL_ALWAYS_SOFTWARE='1', LP_NUM_THREADS='4')
from ctypes import *

W = int(os.environ.get('CLOUDS_WIDTH', 2048))   # smaller for a quick look
H, TOP = W//8, .66
SUN = (-.34, .69, .64)

FRAG = '''#version 300 es
precision highp float; precision highp int;
out vec4 o; uniform vec2 size; uniform vec3 sun;
const float TOP = %f, PI = 3.14159265, BASE = 1.0, CEIL = 2.1, CELL = 2.7;
uint mix32(uint h){h^=h>>16;h*=0x7feb352du;h^=h>>15;h*=0x846ca68bu;h^=h>>16;return h;}
float hash(ivec3 p){return float(mix32(uint(p.x)*0x9e3779b1u^mix32(uint(p.y)*0x85ebca77u^mix32(uint(p.z)*0xc2b2ae3du+7u))))/4294967295.;}
float noise(vec3 p){ivec3 i=ivec3(floor(p));vec3 f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  #define N(a,b,c) hash(i+ivec3(a,b,c))
  return mix(mix(mix(N(0,0,0),N(1,0,0),f.x),mix(N(0,1,0),N(1,1,0),f.x),f.y),mix(mix(N(0,0,1),N(1,0,1),f.x),mix(N(0,1,1),N(1,1,1),f.x),f.y),f.z);}
// Billows: rounded heads with creases between them.
float billow(vec3 p){float s=0.,a=.5;for(int k=0;k<5;k++){s+=a*(1.-abs(2.*noise(p)-1.));p=p*2.07+vec3(3.1,1.7,5.3);a*=.5;}return s/.97;}
float fbm(vec3 p){float s=0.,a=.5;for(int k=0;k<4;k++){s+=a*noise(p);p=p*2.1+vec3(1.7,9.2,3.3);a*=.5;}return s/.94;}

// Each cell of the plan holds at most one cloud: low domes along one level base.
float shape(vec3 p){
  ivec2 c=ivec2(floor(p.xz/CELL));float d=-1.;
  for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++){
    ivec2 k=c+ivec2(a,b);ivec3 id=ivec3(k,0);
    float group=noise(vec3(vec2(k)*.31,4.5));
    
    vec2 at=(vec2(k)+.25+.5*vec2(hash(id+ivec3(0,0,1)),hash(id+ivec3(0,0,2))))*CELL;
    float far=length(at);
    // Plenty of blue overhead, and gaps between the far ones too.
    if(far<5.7||hash(id)>smoothstep(.3,.72,group)*mix(.9,.3,smoothstep(9.,30.,far)))continue;
    float R=.34+.44*hash(id+ivec3(0,0,3)),tall=(.4+.3*hash(id+ivec3(0,0,4)))*R,turn=6.28*hash(id+ivec3(0,0,5));
    vec2 axis=vec2(cos(turn),sin(turn));
    for(int j=0;j<7;j++){
      float q=hash(id+ivec3(0,0,10+j)),w=hash(id+ivec3(0,0,20+j)),x=(float(j)-3.)/3.;
      vec2 u=at+axis*R*1.25*(x+.25*(q-.5))+vec2(-axis.y,axis.x)*R*.7*(w-.5);
      float bulk=1.-.6*x*x,r=R*(.3+.3*w)*(.6+.5*bulk),h=tall*(.35+.95*q)*bulk;
      vec3 e=vec3((p.xz-u)/r,(p.y-BASE)/max(h,.06)).xzy;
      d=max(d,1.-length(e));
    }
  }
  return d;
}
float density(vec3 p){
  if(p.y<BASE-.03||p.y>CEIL)return 0.;
  float s=shape(p);if(s<-.45)return 0.;
  float high=clamp((p.y-BASE)/.5,0.,1.);
  float b=billow(p*vec3(4.6,5.2,4.6)+11.);
  float d=s+(b-.6)*mix(.8,1.35,high);
  // Level base, slightly ragged.
  d*=smoothstep(-.03,.05,p.y-BASE+.05*(fbm(p*6.)-.5));
  return clamp(d*3.2,0.,1.);
}
float cirrus(vec3 d){
  // On a layer 9 km up, curved so that it does not crowd at the horizon.
  vec2 q=d.xz/(d.y+.2)*2.4;
  float where=smoothstep(.5,.78,fbm(vec3(q*.42,2.2)));
  if(where<=0.)return 0.;
  vec2 along=normalize(vec2(.83,.56)),side=vec2(-along.y,along.x);
  vec2 w=q+.55*(vec2(fbm(vec3(q*.9,7.)),fbm(vec3(q*.9,17.)))-.5);
  vec2 f=vec2(dot(w,along)*.8,dot(w,side)*5.2);
  float strands=.6*fbm(vec3(f,3.))+.4*fbm(vec3(f*vec2(2.2,3.1),9.));
  return where*smoothstep(.42,.86,strands)*smoothstep(.13,.3,d.y);
}
void main(){
  float az=gl_FragCoord.x/size.x*2.*PI,h=gl_FragCoord.y/size.y*TOP,c=sqrt(1.-h*h);
  vec3 d=vec3(cos(az)*c,h,sin(az)*c);
  float through=1.,light=0.;vec3 L=normalize(sun);
  float a=BASE/max(h,.02)-.05,z=min(CEIL/max(h,.02),58.),n=220.,step=(z-a)/n;
  float phase=.8+.55*pow(max(dot(d,L),0.),5.);
  for(float k=0.;k<n&&through>.01&&a<58.;k++){
    vec3 p=d*(a+(k+.5)*step);float rho=density(p);
    if(rho>0.){
      float toSun=0.;for(int j=0;j<7;j++){float s=.035*(float(j)+.5)*(1.+.35*float(j));toSun+=density(p+L*s)*.035*(1.+.7*float(j));}
      float high=clamp((p.y-BASE)/.55,0.,1.);
      // Direct sun with a second, softer scatter; sky from above; ground bounce below.
      float sunlit=(.72*exp(-9.*toSun)+.28*exp(-2.2*toSun))*phase;
      float s=.66*sunlit+.34*mix(.42,1.,high);
      float t=exp(-rho*step*17.);
      light+=through*(1.-t)*s;through*=t;
    }
  }
  float cover=1.-through;
  o=vec4(cover,cover>.004?light/cover:.5,cirrus(d),1.);
}''' % TOP

E = CDLL('libEGL.so.1'); G = CDLL('libGLESv2.so.2')
E.eglCreateContext.restype = E.eglCreatePbufferSurface.restype = E.eglGetPlatformDisplay.restype = c_void_p
E.eglGetPlatformDisplay.argtypes = [c_uint, c_void_p, c_void_p]
d = E.eglGetPlatformDisplay(0x31DD, None, None)
E.eglInitialize(c_void_p(d), byref(c_int()), byref(c_int())); E.eglBindAPI(0x30A0)
cfg = c_void_p()
E.eglChooseConfig(c_void_p(d), (c_int*11)(0x3040, 0x40, 0x3033, 1, 0x3024, 8, 0x3023, 8, 0x3022, 8, 0x3038), byref(cfg), 1, byref(c_int()))
s = E.eglCreatePbufferSurface(c_void_p(d), cfg, (c_int*5)(0x3057, W, 0x3056, H, 0x3038))
c = E.eglCreateContext(c_void_p(d), cfg, None, (c_int*3)(0x3098, 3, 0x3038))
assert E.eglMakeCurrent(c_void_p(d), c_void_p(s), c_void_p(s), c_void_p(c))

def compiled(kind, src):
    k = G.glCreateShader(kind); p = c_char_p(src.encode()); G.glShaderSource(k, 1, byref(p), None); G.glCompileShader(k)
    ok = c_int(); G.glGetShaderiv(k, 0x8B81, byref(ok)); log = create_string_buffer(3000)
    if not ok.value: G.glGetShaderInfoLog(k, 3000, None, log); sys.exit(log.value.decode())
    return k
p = G.glCreateProgram()
G.glAttachShader(p, compiled(0x8B31, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID%2*4-1,gl_VertexID/2*4-1);gl_Position=vec4(p,0.,1.);}'))
G.glAttachShader(p, compiled(0x8B30, FRAG)); G.glLinkProgram(p); G.glUseProgram(p); G.glViewport(0, 0, W, H)
G.glUniform2f(G.glGetUniformLocation(p, b'size'), c_float(W), c_float(H))
G.glUniform3f(G.glGetUniformLocation(p, b'sun'), *[c_float(v) for v in SUN])
G.glEnable(0x0C11)
for y in range(0, H, 16): G.glScissor(0, y, W, 16); G.glDrawArrays(4, 0, 3); G.glFinish()
buf = create_string_buffer(W*H*4); G.glReadPixels(0, 0, W, H, 0x1908, 0x1401, buf)
raw = bytearray(buf.raw)

# Light spreads a little past each edge, so filtering never darkens a rim;
# elsewhere it is flat, which packs to nothing.
rgb = bytearray(W*H*3)
light = [raw[k*4+1] if raw[k*4] > 5 else -1 for k in range(W*H)]
for _ in range(4):
    grown = light[:]
    for y in range(H):
        for x in range(W):
            k = y*W+x
            if light[k] < 0:
                near = [v for v in (light[y*W+(x+1) % W], light[y*W+(x-1) % W], light[k+W] if y < H-1 else -1, light[k-W] if y else -1) if v >= 0]
                if near: grown[k] = sum(near)//len(near)
    light = grown
for y in range(H):
    for x in range(W):
        a, b = (y*W+x), ((H-1-y)*W+x)
        rgb[b*3] = raw[a*4]//4*4 if raw[a*4] > 5 else 0
        rgb[b*3+1] = light[a]//4*4 if light[a] >= 0 else 128
        rgb[b*3+2] = raw[a*4+2]//8*8

with tempfile.TemporaryDirectory() as t:
    size = ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-i', '-']
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *size, '-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6', '-quality', '100', '-pix_fmt', 'bgra', t+'/c.webp'], input=bytes(rgb), check=True)
    if len(sys.argv) > 1:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', *size, '-vf', 'extractplanes=r+g+b[r][g][b];[r][g][b]vstack=3', sys.argv[1]], input=bytes(rgb), check=True)
        open(sys.argv[1]+'.rgb', 'wb').write(rgb)
    webp = open(t+'/c.webp', 'rb').read()
if W == 2048:
    open('Tools/day-clouds-map.js', 'w').write('// Written by Art/day-clouds.py: the fair-weather clouds as a lossless WebP.\n'
        "export default 'data:image/webp;base64," + base64.b64encode(webp).decode() + "';\n")
print(len(webp), 'bytes')
