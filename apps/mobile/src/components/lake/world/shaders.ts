// Camera vectors: target.xz, distance, pitch; then yaw, focal, width,
// height. Use homogeneous depth so bodies can occlude chairs and rail.
export const sceneVertex = `
precision highp float;
attribute vec3 position, normal;
attribute vec4 paint;
uniform vec4 camera, lens;
uniform vec2 origin;
uniform float center, night;
varying vec3 color;
varying float altitude;
varying vec3 local;
void main() {
  vec3 p = position;
  float sy=sin(lens.x), cy=cos(lens.x), st=sin(camera.w), ct=cos(camera.w);
  altitude=p.y;
  local=vec3(p.x,p.z,paint.a);
  vec2 d = origin + p.xz - camera.xy;
  float x = cy*d.x-sy*d.y, z=sy*d.x+cy*d.y, h=p.y-.8;
  float depth = camera.z-ct*z-st*h;
  float y = st*z-ct*h;
  gl_Position=vec4(x*lens.y*2./lens.z,(1.-2.*center/lens.w)*depth-y*lens.y*2./lens.w,
                   depth*1.002-0.4,depth);
  vec3 n=normalize(normal);
  vec3 eye=normalize(vec3(sy*ct,st,cy*ct));
  vec3 light=normalize(vec3(-.49,.88,.42));
  float key=max(dot(n,light),0.);
  float rim=pow(1.-abs(dot(n,eye)),3.);
  float shine=pow(max(0.,dot(n,normalize(eye+light))),22.);
  float ao=.47+.53*smoothstep(.02,.87,p.y);
  vec3 warm=vec3(1.12,.92,.68);
  vec3 fill=mix(vec3(.64,.72,.81),vec3(.39,.57,.68),night);
  color=paint.rgb*(fill + key*warm*.78)*ao;
  color+=vec3(.4,.86,.98)*rim*(.118+.103*night);
  color+=paint.a*(warm*shine+.13*rim);
  float lamp=step(.99,paint.r)*step(.84,paint.g)*(1.-step(.61,paint.b));
  color+=lamp*vec3(.82,.56,.2);
  float side=length(vec2(abs(p.x)-1.49,p.z+.95));
  color+=warm*night*.31*exp(-side*1.95);
  color+=warm*night*.13*max(0.,-n.y)*smoothstep(.6,1.1,p.y);
}`;

export const scenePixel = `
precision highp float;
varying vec3 color;
varying float altitude;
varying vec3 local;

void main(){
  vec3 shaded=color;
  if(local.z<-.5) {
    vec2 p=local.xy;
    float radius=length(p*vec2(.72,1.13));
    float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    float wash=exp(-dot(p*vec2(.67,1.3),p*vec2(.67,1.3)));
    shaded=vec3(.015,.31,.294)*(.84+.58*wash+.09*grain);
    shaded*=1.-.48*smoothstep(.55,.95,radius);
    // Small gold spade inlaid in the centre of the cloth.
    vec2 q=vec2(abs(p.x),p.y);
    float tip=1.-smoothstep(.138,.152,q.x-.86*q.y);
    float spade=max(1.-smoothstep(.079,.09,length(q-vec2(.064,.018))),tip*step(q.y,0.));
    spade=max(spade,step(.044,q.y)*step(q.y,.135)*step(q.x,.43*q.y));
    shaded=mix(shaded,vec3(.78,.75,.51),.58*spade);
  } else if(altitude<.096){
    float r=length(local.xy*vec2(.483,.645));
    shaded*=.63+.59*smoothstep(.61,1.,r);
    shaded+=vec3(.11,.23,.24)*smoothstep(.88,1.,r);
    shaded+=vec3(1.,.59,.16)*exp(-7.*length(vec2(abs(local.x)-1.49,local.y+.95)));
  }
  gl_FragColor=vec4(shaded,1.);
}`;
