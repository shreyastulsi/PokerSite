// The room, its reflection and the contact shadows share one camera.
// Pass 0 mirrors the geometry about the ice, 1 draws pools of light
// on the surface, 2 draws solid furniture and players.
export const sceneVertex = `
precision highp float;
attribute vec3 position, normal;
attribute vec4 paint;
uniform vec4 camera, lens;
uniform float center, pass;
varying vec3 point, surface, eye;
varying vec4 material;
void main() {
  float sy=sin(lens.x), cy=cos(lens.x), st=sin(camera.w), ct=cos(camera.w);
  point=position;
  vec2 d=position.xz-camera.xy;
  float x=cy*d.x-sy*d.y, z=sy*d.x+cy*d.y;
  float h=(pass==0. ? -position.y : position.y)-.8;
  float depth=camera.z-ct*z-st*h;
  float y=st*z-ct*h;
  gl_Position=vec4(x*lens.y*2./lens.z,(1.-2.*center/lens.w)*depth-y*lens.y*2./lens.w,
                   depth*1.002-0.4,depth);
  eye=vec3(sy*ct,st,cy*ct);
  surface=normal;
  material=paint;
}`;

export const scenePixel = `
precision highp float;
uniform float pass, night;
uniform vec4 lens;
varying vec3 point, surface, eye;
varying vec4 material;

vec3 baize(vec2 p, float noise){
  vec2 d=abs(p)*vec2(.69,1.143);
  float r=pow(d.x,2.6)+pow(d.y,2.6);
  float light=exp(-dot(p*vec2(.68,1.3),p*vec2(.68,1.3)));
  vec3 green=mix(vec3(.012,.19,.19),vec3(.02,.46,.385),light);
  green*=(1.+noise*.11)*(1.-.54*smoothstep(.42,.78,r));
  // A fine gold spade woven into the felt.
  vec2 q=vec2(abs(p.x),p.y);
  float tip=1.-smoothstep(.138,.152,q.x-.86*q.y);
  float spade=max(1.-smoothstep(.079,.09,length(q-vec2(.064,.018))),tip*step(q.y,0.));
  spade=max(spade,step(.044,q.y)*step(q.y,.135)*step(q.x,.43*q.y));
  return mix(green,vec3(.89,.76,.45),.59*spade);
}

void main(){
  vec2 uv=gl_FragCoord.xy/lens.zw;
  float border=smoothstep(0.,.042,min(uv.x,1.-uv.x))*smoothstep(0.,.071,uv.y);
  float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
  if(pass==1.) {
    if(point.y>.8) {
      vec2 d=abs(point.xz)*vec2(.69,1.143);
      if(pow(d.x,2.6)+pow(d.y,2.6)>.75) discard;
    }
    float opacity=surface.z*border*(1.-smoothstep(.04,1.,length(surface.xy)));
    gl_FragColor=vec4(material.rgb*opacity,opacity);
    return;
  }
  if(pass==0.) {
    float fade=(1.-smoothstep(.02,1.1,point.y))*border*(.29+.21*grain);
    vec3 reflected=mix(material.rgb,vec3(.03,.22,.26),.52);
    gl_FragColor=vec4(reflected*fade,fade);
    return;
  }
  if(material.a<0.) {
    gl_FragColor=vec4(baize(point.xz,grain),1.);
    return;
  }
  vec3 n=normalize(surface);
  vec3 key=normalize(vec3(-.48,.81,.39));
  vec3 warm=vec3(1.,.79,.5);
  vec3 sky=mix(vec3(.61,.71,.81),vec3(.33,.46,.63),night);
  vec3 tint=mix(vec3(.65,.84,1.),vec3(.26,1.,.9),night);
  float top=.55+.45*n.y;
  float facing=max(0.,dot(n,eye));
  float fresnel=pow(1.-min(facing,1.),3.);
  float sunlight=max(dot(n,key),0.);
  float glint=pow(max(0.,dot(n,normalize(eye+key))),38.);
  float rim=max(0.,dot(n,normalize(vec3(.48,.45,-.86))));
  float side=length(vec3(abs(point.x)-1.49,point.y-.67,point.z+.95));
  vec3 toLight=normalize(vec3(sign(point.x)*1.49,.67,-.95)-point);
  float lantern=(.25+max(0.,dot(n,toLight)))*exp(-2.6*side);
  float ao=.48+.52*smoothstep(0.,.88,point.y);
  vec3 diffuse=sky*(.48+.56*top)+vec3(1.,.9,.76)*sunlight*.79;
  diffuse+=warm*lantern*(1.1+night)+tint*rim*.42;
  // Warm reflected light under the overhanging rail, with a darker
  // ribbed walnut apron and cooler ambient light toward the ground.
  vec2 radial=point.xz*vec2(.82,1.43);
  if(point.y<.64 && length(radial)<1.16){
    float angle=atan(radial.y,radial.x);
    float ribs=smoothstep(.14,.18,point.y)*(1.-smoothstep(.54,.64,point.y));
    diffuse*=1.+.25*ribs*cos(angle*72.);
    diffuse+=warm*(.20+.60*exp(-10.*abs(point.y-.51)));
  }
  vec3 color=material.rgb*diffuse*ao;
  color+=material.a*(vec3(1.,.91,.74)*glint*1.6+sky*fresnel*.59);
  color+=tint*(.26*rim+.08)*fresnel;
  color+=warm*exp(-side*4.5)*.26;
  float lamp=step(.99,material.r)*step(.84,material.g)*(1.-step(.61,material.b));
  color+=lamp*vec3(.99,.68,.27);
  gl_FragColor=vec4(color*(1.+grain*.048),1.);
}`;
