export function createOrb(THREE, isGL2) {
const PREC='highp';
const RI=.95,RO=1.2,CR=.86,ND=6,NS=10;
const vs='void main(){gl_Position=vec4(position.xy,0.,1.);}';
const fs='#define FW(x) fwidth(x)\n'+`precision ${PREC} float;
#define RI ${RI.toFixed(3)}
#define RO ${RO.toFixed(3)}
#define CR ${CR.toFixed(3)}
uniform vec2 res;uniform float t,amp,tw,rr,dr,pulse,sr;uniform vec3 S;
uniform vec3 base,bodyA,bodyB,emA,emB;
uniform vec4 D[${ND}];uniform vec4 DV[${ND}];uniform float DK[${ND}];uniform vec4 DA[${ND}];uniform vec4 DC[${ND}];uniform vec4 BP[24];
uniform vec4 SC[${NS}];uniform vec4 SM[${NS}];uniform vec4 SP[${NS}];uniform vec4 SK[${NS}];uniform vec4 RC[${NS}];uniform vec4 VL[3];uniform vec4 VW[3];uniform vec4 VP[3];uniform vec4 VE[6];uniform vec4 BC[2];
float h(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);
return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm4(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n3(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
float fbm3(vec3 p){float a=.5,s=0.;for(int i=0;i<3;i++){s+=a*n3(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
vec3 vor(vec3 x){vec3 p=floor(x),f=fract(x);float d1=8.,d2=8.,id=0.;
for(int k=-1;k<=1;k++)for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec3 b=vec3(float(i),float(j),float(k));vec3 o=vec3(h(p+b),h(p+b+11.1),h(p+b+23.7));vec3 r=b+o-f;float d=dot(r,r);if(d<d1){d2=d1;d1=d;id=h(p+b+5.5);}else if(d<d2){d2=d;}}
return vec3(sqrt(d1),sqrt(d2),id);}
vec3 fc(vec3 n,float k){float y=clamp(n.y,-1.,1.);float pol=pow(abs(y),2.2);float ph=atan(n.z,n.x)+rr+k*(.3+3.2*pol)+2.6*pol*sign(y);float th=acos(y)*1.3+k*.18+dr;return vec3(cos(ph)*1.4,th,sin(ph)*1.4);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float sq(float x){return x*x;}
float smin(float a,float b,float k){float hh=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,hh)-k*hh*(1.-hh);}
float rad(vec3 d){float ay=abs(d.y);float ang=acos(ay);
float dent=mix(.5,.6,S.y)-.05*S.z;float fw=mix(.2,.24,S.y);
float r=1.+S.z*(.01+.035*amp)-dent*exp(-ang*ang/(fw*fw));
r+=S.y*.014*sin(ang*14.+t*7.);
r+=S.z*amp*.035*sin(ang*9.-t*10.);
return r;}
float blobC(vec3 d,vec3 c){vec3 m=vec3(0.,0.,t*.12);vec2 q=vec2(n3(c*.75+m)*.62+n3(c*1.52+m+vec3(3.1))*.31,n3(c*.75+vec3(5.2,1.3,2.8)-m)*.62+n3(c*1.52-m+vec3(8.7))*.31);
vec3 c2=c+vec3(q.x,q.y,q.x)*1.5;float l=fbm3(c2*.95+m*1.5);float sw=smoothstep(.55,.95,d.y);return mix(smoothstep(.38,.55,l),.5,sw*.6);}
float bodyD(vec3 p){vec3 q=p/CR;float lq=length(q);if(lq>1.32)return (lq-1.27)*CR;vec3 d=q/lq;vec3 c=fc(d,0.);float bb=blobC(d,c);
float vb=0.;for(int k=0;k<3;k++){vb+=VW[k].w*exp(-2.*(1.-dot(d,VW[k].xyz))/.05);}
vec3 cq=c*1.6+vec3(n3(c*1.1+vec3(t*.1)),n3(c*1.1+vec3(4.,t*.1,2.)),0.)*1.3;
float cu=1.-abs(2.*n3(cq+vec3(0.,0.,t*.12))-1.);cu=cu*cu*(3.-2.*cu);
float body=(length(q)-(rad(d)+(bb-.5)*(.17+.05*S.z*amp)*(1.-.6*min(vb,1.))+(cu-.5)*.075+(1.-bb)*.01*(n3(c*9.)-.5)))*CR;
for(int k=0;k<3;k++){float st=VW[k].w;if(st<.05)continue;vec3 ax=VW[k].xyz;float hh=dot(p,ax);float h0=CR*.78,h1=RI+.04;if(hh<h0-.1||hh>h1+.1)continue;
vec3 rp=p-ax*hh;float rd0=length(rp);vec3 b1=normalize(cross(ax,vec3(0.,1.,.01)));vec3 b2=cross(ax,b1);float an=atan(dot(rp,b2),dot(rp,b1));
float tt=clamp((hh-h0)/(h1-h0),0.,1.);float nr=st*(.055+.075*sq(2.*tt-1.));nr*=1.+.3*sin(an*4.+hh*30.-t*6.5)*smoothstep(0.,.3,tt)*smoothstep(1.,.7,tt);
float dn=max(rd0-nr,abs(hh-.5*(h0+h1))-.5*(h1-h0));body=smin(body,dn,.07);}
return body;}
float dropD(vec3 p,vec4 s,vec4 v){if(s.w<.002)return 9.;vec3 q=p-s.xyz;float al=dot(q,v.xyz);vec3 qq=q+v.xyz*al*(1./v.w-1.);float L=length(qq);if(L>s.w*1.6)return (L-s.w)*min(1.,1./v.w);vec3 u=qq/max(L,1e-4);float wb=(n3(u*2.3+s.xyz*7.+vec3(t*.9))-.5)*.32+(n3(u*5.+s.xyz*3.-vec3(t*1.3))-.5)*.12;return (L-s.w*(1.+wb))*min(1.,1./v.w)*.85;}
float thrD(vec3 p,vec4 s,vec4 a){if(a.w<.002||s.w<.002)return 9.;vec3 pa=p-a.xyz,ba=s.xyz-a.xyz;float hh=clamp(dot(pa,ba)/dot(ba,ba),0.,1.);float r=a.w*(.35+.65*sq(abs(2.*hh-1.)));return length(pa-ba*hh)-r;}
float dropsD(vec3 p){float d=9.;for(int i=0;i<${ND};i++){d=min(d,smin(dropD(p,D[i],DV[i]),thrD(p,D[i],DA[i]),.04));}return d;}
float map(vec3 p){float d=bodyD(p);
for(int i=0;i<${ND};i++){float dd=smin(dropD(p,D[i],DV[i]),thrD(p,D[i],DA[i]),.04);d=smin(d,dd,max(DK[i],.03));}
return d*.25;}
vec3 pat(vec3 dn,float f,float k){vec3 c=fc(dn,f*10.)+vec3(k*13.1);
vec3 q1=vec3(fbm3(c*1.2+vec3(0.,t*.2,0.)),fbm3(c*1.2+vec3(5.2,1.3,2.8)-vec3(t*.15)),fbm3(c*1.2+vec3(1.7,9.2,4.1)+vec3(0.,0.,t*.18)));
vec3 c2=c+q1*3.;
vec3 q2=vec3(fbm3(c2*1.7),fbm3(c2*1.7+vec3(3.1,7.7,1.9)),fbm3(c2*1.7+vec3(8.3,2.2,6.6)));
vec3 c3=c2+q2*1.6;
float w=fbm4(c3*.95);
float b=.5+.5*sin(w*9.+q2.x*4.+c.y*1.2);
return vec3(w,b,fbm3(c3*.8+7.));}
vec3 shd(vec3 q){float w=q.x,b=q.y,z=q.z;
vec3 c=mix(base,bodyA,smoothstep(.3,.9,b));
c=mix(c,bodyB,smoothstep(.55,.85,w)*.75);
c*=mix(.32,1.,smoothstep(.28,.55,w+b*.3));
c+=mix(emA,emB,smoothstep(.3,.75,z))*smoothstep(.955,.992,b)*.55*pulse;
return c;}
vec3 hue(float x){return clamp(.5+.6*cos(6.2832*(x+vec3(0.,.33,.67))),0.,1.);}
vec4 vorN(vec3 x){vec3 p=floor(x),f=fract(x);float d1=8.,d2=8.,id=0.;
for(int k=-1;k<=1;k++)for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec3 b=vec3(float(i),float(j),float(k));vec3 o=vec3(h(p+b),h(p+b+11.1),h(p+b+23.7));vec3 r=b+o-f;float d=dot(r,r);if(d<d1){d2=d1;d1=d;id=h(p+b+5.5);}else if(d<d2){d2=d;}}
return vec4(sqrt(d1),sqrt(d2),id,0.);}
vec3 bolt(vec3 ro,vec3 rd,float tmax,out vec3 bcol){float c=0.,hl=0.;bcol=vec3(0.);
for(int i=0;i<23;i++){if(i==11)continue;vec4 a=BP[i],b=BP[i+1];if(a.w*b.w<.001)continue;
vec3 ba=b.xyz-a.xyz,oa=ro-a.xyz;float bb=dot(ba,ba),bd=dot(ba,rd),od=dot(oa,rd),ob=dot(oa,ba);float s=clamp((ob-od*bd)/max(bb-bd*bd,1e-5),0.,1.);float tt=s*bd-od;if(tt<0.||tt>tmax)continue;
float dd=length(oa+rd*tt-ba*s);float I=mix(a.w,b.w,s);float ci=I*(exp(-dd*dd/8.e-5)+.35*exp(-dd*dd/6.e-4));float hi=I*exp(-dd/.06);c+=ci;hl+=hi;bcol+=(i<11?BC[0].rgb:BC[1].rgb)*(ci*1.2+hi);}
return vec3(c,hl,0.);}
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}

vec3 toL(vec3 v){float c=cos(sr),s=sin(sr);return vec3(v.x*c-v.z*s,v.y,v.x*s+v.z*c);}
vec3 toW(vec3 v){float c=cos(sr),s=sin(sr);return vec3(v.x*c+v.z*s,v.y,-v.x*s+v.z*c);}
vec3 twist(vec3 n,float g){for(int k=0;k<3;k++){float st=VL[k].w;if(st<.002)continue;vec3 ax=VL[k].xyz;float a2=2.*(1.-dot(n,ax));if(a2>1.2)continue;vec4 vp=VP[k];
float an=vp.y*st*(1.+min(vp.x,3.5)*.75)*exp(-a2/(.16*vp.z))/(sqrt(a2)+.2)*.68*g*(1.+.35*sin(dot(n,vec3(7.,5.,3.))+t*1.3));float c=cos(an),s2=sin(an);n=n*c+cross(ax,n)*s2+ax*dot(ax,n)*(1.-c);}
for(int k=0;k<6;k++){float se=VE[k].w;if(abs(se)<.002)continue;vec3 ax=VE[k].xyz;float a2=2.*(1.-dot(n,ax));if(a2>.25)continue;float an=se*exp(-a2/.018)/(sqrt(a2)+.08)*.22*g;float c=cos(an),s2=sin(an);n=n*c+cross(ax,n)*s2+ax*dot(ax,n)*(1.-c);}return n;}
float vac(vec3 n,float inner){float d=0.;for(int k=0;k<3;k++){float st=VL[k].w;if(st<.002)continue;vec3 ax=VL[k].xyz;float a2=2.*(1.-dot(n,ax));if(a2>1.2)continue;float sz=VP[k].z;
float ar=sqrt(a2);d-=st*sz*(.36-inner*.18)*exp(-a2/(.075*sz))*(1.+.3*(n3(n*5.+vec3(t*.3))-.5));
d+=st*.03*exp(-sq((ar-.62*sqrt(sz))/.15))*(1.-inner*.7);}return d;}
float disp(vec3 n,float inner){vec3 nt=twist(n,1.);vec3 g=nt*1.7+vec3(0.,t*.09,t*.04);
vec3 wq=nt*3.6+(vec3(n3(nt*2.+vec3(t*.12)),n3(nt*2.+vec3(3.,t*.12,1.)),n3(nt*2.+vec3(1.,5.,t*.12)))-.5)*1.4;
float r1=n3(wq+vec3(t*.18));float r2=n3(nt*8.+vec3(t*.2));
float s=(.12*(fbm3(g+vec3(fbm3(nt*1.1-vec3(t*.06))*1.5))-.5)*2.+.062*(r1-.5)+.032*(r2-.5)+.009*(n3(n*13.+vec3(t*.3))-.5))*(1.-.45*inner);
s+=vac(n,inner);
for(int i=0;i<${NS};i++){vec4 rc=RC[i];if(rc.w<.001)continue;float a=SP[i].x;float cd=dot(n,rc.xyz);float ang=acos(clamp(cd,-1.,1.));
float fr=.7*a;float env=exp(-sq((ang-fr)/(.2+.25*a)));
float wave=sin(26.*(ang-fr))*env/(1.+2.5*ang)*exp(-a*.75);
float crater=exp(-ang*ang/.035)*exp(-a*3.2)*cos(a*10.);
float wob=(1.5*cd*cd-.5)*exp(-a*1.5)*sin(a*6.);
s+=rc.w*(.024*wave+.07*crater+.014*wob);}
return s;}
float ringE(vec3 n){float s=0.;for(int i=0;i<${NS};i++){vec4 rc=RC[i];if(rc.w<.001)continue;float a=SP[i].x;float ang=acos(clamp(dot(n,rc.xyz),-1.,1.));float fr=.7*a;
s+=rc.w*(exp(-sq((ang-fr)/(.05+.05*a)))*exp(-a*1.1)*.8+exp(-ang*ang/.02)*exp(-a*4.)*1.2);}return s;}
vec3 dnorm(vec3 n,float inner){vec3 t1=normalize(cross(n,abs(n.y)<.95?vec3(0.,1.,0.):vec3(1.,0.,0.)));vec3 t2=cross(n,t1);float e=.008;
float d0=disp(n,inner);float g1=(disp(normalize(n+t1*e),inner)-d0)/e,g2=(disp(normalize(n+t2*e),inner)-d0)/e;return normalize(n-(t1*g1+t2*g2));}
vec4 ink(vec3 n,float r){vec3 wv=(vec3(n3(n*4.+vec3(t*.1)),n3(n*4.+vec3(5.1,t*.08,2.)),n3(n*4.+vec3(1.,3.,t*.09)))-.5)*.12;vec3 nw=normalize(n+wv);
vec3 acc=vec3(0.);float a=0.;
for(int i=0;i<${NS};i++){vec4 c=SC[i];if(c.w<.002)continue;vec4 sp=SP[i];
float rp=exp(-sq((r-sp.y)/sp.z));if(rp<.01)continue;
vec3 dh=nw-c.xyz;float g=exp(-dot(dh,dh)/(sp.w*sp.w));
float tr=0.;float al=SK[i].w;
if(al>.02){vec3 pn=SM[i].xyz;vec3 rc=RC[i].xyz;float dg=dot(nw,pn);
float ia=step(0.,dot(cross(rc,nw),pn))*step(0.,dot(cross(nw,c.xyz),pn));
float fr=clamp(acos(clamp(dot(rc,nw),-1.,1.))/al,0.,1.);
tr=exp(-dg*dg/(SM[i].w*SM[i].w))*ia*(.2+.8*fr*fr)*smoothstep(-.3,.2,dot(nw,c.xyz));}
float dd=(g*1.1+tr*.7)*rp*c.w;acc+=SK[i].rgb*dd;a+=dd;}
return vec4(acc,a);}
vec4 vol(vec3 ro,vec3 rd,float ta,float tb,float jit,float NSm){vec3 col=vec3(0.);float T=1.;if(tb<=ta)return vec4(0.,0.,0.,1.);
float dt=(tb-ta)/NSm;
for(int i=0;i<10;i++){if(float(i)>=NSm)break;float tt=ta+(float(i)+jit)*dt;vec3 q=ro+rd*tt;float r=length(q);vec3 n=q/r;float rel=clamp((r-RI)/(RO-RI),0.,1.);
vec3 q0=q;float vs=0.;
for(int k=0;k<3;k++){float st=VL[k].w;if(st<.002)continue;vs+=st*exp(-2.*(1.-dot(n,VL[k].xyz))/.12);}q=twist(n,1.3)*r;
vec2 w=vec2(fbm3(q*1.25+vec3(0.,t*.06,0.)),fbm3(q*1.25+vec3(4.1,2.3,t*.05)));
float f=fbm3(q*3.2+vec3(w,w.x)*2.4+vec3(0.,0.,t*.05));
float fil=pow(1.-abs(2.*f-1.),6.);
float clump=smoothstep(.42,.58,w.y);
float soot=smoothstep(.55,.68,w.x)*(1.-fil)*(1.-clump*.6);
vec3 ec=mix(emA,emB,smoothstep(.3,.7,w.x+fil*.2));float thk=w.x*2.2+f*1.1+w.y*.8+t*.02;vec3 sf=.5+.5*cos(6.2832*(thk+vec3(0.,.33,.67)));ec=mix(ec,sf*max(max(ec.r,ec.g),ec.b)*1.1,.55);
vec4 k=ink(n,r);
float dens=.55+4.5*clump+2.4*fil+3.5*soot+k.a*2.5+vs*2.;
vec3 em=(ec*(.01+1.6*fil*fil*(.35+clump)+.3*clump)+ec*.36*exp(-rel*3.)*pulse*(.35+clump))*(1.-.9*soot)+mix(ec,vec3(1.),.35)*vs*.75*pulse+k.rgb*8.+mix(k.rgb,vec3(1.),.55)*k.a*k.a*6.;
vec3 neon=mix(emA,emB,.35+.25*sin(t*.4+w.x*3.))*1.3+.08;em+=neon*exp(-rel*9.)*1.5*(.7+.3*pulse);
float inr=exp(-rel*3.2);vec3 qa=q0;float ca=-t*.21;qa.xz=mat2(cos(ca),-sin(ca),sin(ca),cos(ca))*qa.xz;qa+=vec3(sin(t*.37+q0.y*3.),cos(t*.29+q0.z*3.),sin(t*.33+q0.x*3.))*.08;
float cf=fbm3(qa*2.1+vec3(t*.05,-t*.04,t*.06));float pk=.55+.45*sin(t*(1.1+h(floor(qa*1.8))*1.4)+h(floor(qa*1.8)+3.)*6.28);
float cl=smoothstep(.46,.7,cf)*pk;float chalo=smoothstep(.36,.62,cf)*pk;
vec3 clc=.5+.5*cos(6.2832*(cf*3.1+qa.y*.6+t*.07+vec3(0.,.33,.67)));em+=clc*(cl*2.1+chalo*.45)*inr*(.75+.25*pulse);dens+=cl*inr*1.;
for(int j=0;j<${ND};j++){vec4 dj=D[j];if(dj.w<.002)continue;vec3 dpl=toL(dj.xyz);float dq=max(length(q0-dpl)-dj.w,0.);em+=DC[j].rgb*DC[j].w*(exp(-dq*14.)*3.+exp(-dq*5.)*.5);
vec4 aj=DA[j];if(aj.w>.002){vec3 apl=toL(aj.xyz);vec3 pa=q0-dpl,ba=apl-dpl;float hh=clamp(dot(pa,ba)/dot(ba,ba),0.,1.);float ds=max(length(pa-ba*hh)-aj.w*(1.-.6*hh),0.);em+=mix(DC[j].rgb,vec3(1.),.25)*DC[j].w*(exp(-ds*22.)*2.6+exp(-ds*7.)*.35)*(1.-.5*hh);}}
col+=T*em*dt;T*=exp(-1.55*dens*dt);}
return vec4(col,T);}
vec3 film(vec3 n,float cs){float th=fbm3(n*2.2+vec3(0.,t*.04,t*.03));float ct=sqrt(max(0.,1.-(1.-cs*cs)/1.69));
vec3 f=.5+.5*cos(6.2832*(th*3.2*ct+vec3(0.,.33,.67)));return mix(f,mix(emA,emB,th),.32);}
float rfErr;
float dispL(vec3 n,float inner){vec3 nt=twist(n,1.);vec3 g=nt*1.7+vec3(0.,t*.09,t*.04);
vec3 wq=nt*3.6+(vec3(n3(nt*2.+vec3(t*.12)),n3(nt*2.+vec3(3.,t*.12,1.)),n3(nt*2.+vec3(1.,5.,t*.12)))-.5)*1.4;
float s=(.12*(fbm3(g+vec3(n3(nt*1.1-vec3(t*.06))*.75))-.5)*2.+.062*(n3(wq+vec3(t*.18))-.5)+.032*(n3(nt*8.+vec3(t*.2))-.5))*(1.-.45*inner);
return s+vac(n,inner);}
float sF(vec3 ro,vec3 rd,float tt,float R,float k){vec3 p=ro+rd*tt;float r=length(p);return r-(R+disp(p/r,k));}
float sFL(vec3 ro,vec3 rd,float tt,float R,float k){vec3 p=ro+rd*tt;float r=length(p);return r-(R+dispL(p/r,k));}
float nwt(vec3 ro,vec3 rd,float t0,float R,float k,float sg){for(int i=0;i<2;i++){vec3 p=ro+rd*t0;float r=length(p);float f=r-(R+dispL(p/r,k));float fp=dot(p/r,rd);fp=sg<0.?min(fp,-.25):max(fp,.25);t0-=f/fp;}return t0;}
float sMin=9.;
float srch(vec3 ro,vec3 rd,float ta,float tb,float R,float k,float sg){float dt=(tb-ta)/11.;float tp=ta;float hit=-1.;sMin=9.;
for(int i=0;i<11;i++){float tt=ta+dt*float(i+1);float fv=sFL(ro,rd,tt,R,k);sMin=min(sMin,fv);if(fv*sg>0.){hit=tt;break;}tp=tt;}
if(hit<0.)return -1.;float a=tp,b=hit;for(int i=0;i<4;i++){float m=.5*(a+b);if(sF(ro,rd,m,R,k)*sg>0.)b=m;else a=m;}return b;}
float refine(vec3 ro,vec3 rd,float t0,float R,float sg,float k){float f=0.;for(int i=0;i<5;i++){vec3 p=ro+rd*t0;float r=length(p);f=r-(R+disp(p/r,k));float fp=dot(p/r,rd);fp=sg<0.?min(fp,-.2):max(fp,.2);t0-=f/fp;}rfErr=abs(f);return t0;}
vec3 shadeCore(vec3 p,vec3 rd){
vec3 L1=normalize(vec3(.55,.75,.6)),L2=normalize(vec3(-.7,.15,.4)),L3=normalize(vec3(-.2,.3,-.95));
vec2 e=vec2(.0015,-.0015);vec3 nor=normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
float ao=0.,sc=1.;for(int i=1;i<5;i++){float hh=.02+.04*float(i);ao+=(hh-map(p+nor*hh)/.25)*sc;sc*=.7;}ao=clamp(1.-ao*3.2,0.,1.);ao*=ao;
float bd=bodyD(p),ddm=9.;vec4 dcl=vec4(0.);for(int i=0;i<${ND};i++){float dq=smin(dropD(p,D[i],DV[i]),thrD(p,D[i],DA[i]),.04);if(dq<ddm){ddm=dq;dcl=DC[i];}}float wsd=smoothstep(.03,-.03,ddm-bd);
vec3 dn=normalize(p);float ay=abs(dn.y);
vec3 V=-rd;float NV=max(dot(nor,V),0.);float F=.04+.96*pow(1.-NV,5.);
float d1=max(dot(nor,L1),0.),wrap=clamp((dot(nor,L1)+.45)/1.45,0.,1.),rim=sq(max(dot(nor,L3),0.))+pow(1.-NV,3.);
vec3 H1=normalize(L1+V),H2=normalize(L2+V);
float s1=pow(max(dot(nor,H1),0.),110.),s1b=pow(max(dot(nor,H1),0.),22.),s2=pow(max(dot(nor,H2),0.),60.);
vec3 Rf=reflect(rd,nor);vec3 env=mix(base*2.,mix(emA,emB,.5)*.3,smoothstep(-.3,.9,Rf.y))+vec3(1.)*smoothstep(.94,1.,dot(Rf,L1))*.8;
float P=fract(tw*.1),Q=fract(tw*.1+.5),bl=smoothstep(.15,.85,abs(2.*P-1.));
vec3 col;if(bl<.03)col=shd(pat(dn,P,0.));else if(bl>.97)col=shd(pat(dn,Q,1.));else col=mix(shd(pat(dn,P,0.)),shd(pat(dn,Q,1.)),bl);
vec3 liq=col*(.07+.85*d1)*ao+bodyA*wrap*.12*ao+env*F*.5*ao+vec3(1.)*s1*.95+vec3(1.)*s1b*.06+emB*s2*.2;
liq+=mix(emA,emB,.5)*rim*F*.22*ao;
vec3 cc=fc(dn,0.);float bb=blobC(dn,cc);float gm=smoothstep(.42,.8,1.-bb)*(1.-wsd);
vec3 o=liq;
if(gm>.001){
vec3 cw=cc+vec3(fbm3(cc*2.6+vec3(t*.16,0.,0.)),fbm3(cc*2.6+vec3(4.3,1.1-t*.13,7.7)),fbm3(cc*2.6+vec3(2.2,8.8,5.5+t*.14)))*.75-.375;
vec3 v1=vor(cw*2.2+vec3(0.,0.,t*.05));
vec3 cw2=cw+(vec3(n3(cw*9.),n3(cw*9.+3.),n3(cw*9.+7.))-.5)*.12;
vec3 v2=vor(cw2*5.5+vec3(3.3,t*.07,1.1));
float e1=v1.y-v1.x,e2=v2.y-v2.x;
float wv=.45+1.1*fbm3(cw*5.+vec3(t*.1));float along=.55+.45*n3(cw*11.+vec3(0.,t*.3,0.));
float molten=exp(-e1/(.018*wv+FW(e1)+.002))*along;float halo=exp(-e1*9./wv)*.5*along;
float br2=exp(-e1*5.);float molten2=exp(-e2/(.01+FW(e2)))*br2*.8;float halo2=exp(-e2*25.)*br2*.3;
float heat=(.82+.18*n3(cw*4.+vec3(0.,0.,t*1.3)))*(.8+.3*pulse);
vec3 hc1=hue(v1.z+t*.03+S.y*.15+S.z*.3);vec3 hc2=hue(v2.z*1.7+.5+t*.05);
vec3 hot1=mix(hc1,vec3(1.,.96,.88),smoothstep(.45,1.,molten)*.6);
vec3 hot2=mix(hc2,vec3(1.,.95,.9),smoothstep(.5,1.,molten2)*.5);
float bev=smoothstep(0.,.22,e1);
vec3 crust=vec3(.026,.02,.026)*(.6+.8*v1.z)*(.55+.9*n3(cw*34.))*(.25+.9*d1*bev)*ao+vec3(1.)*pow(max(dot(nor,H1),0.),30.)*.06*bev;
crust+=hc1*exp(-e1*7.)*.22*heat*(1.-bev*.5);
vec3 magma=crust+hot1*molten*1.6*heat+hc1*halo*.8*heat+hc1*exp(-e1*3.5)*.12*heat+hot2*molten2*1.*heat+hc2*halo2*heat;
float gm2=smoothstep(.0,1.,gm);gm2=mix(gm2,gm2*(.6+.4*smoothstep(.1,.6,molten+halo)),.5);
o=mix(liq,magma,gm2);
float eb=smoothstep(.28,.5,1.-bb)*smoothstep(.72,.5,1.-bb);
float bleed=smoothstep(.12,.5,1.-bb)*(1.-gm);
o+=mix(hc1,hc2,.35)*(halo*.6+.25)*heat*bleed*.55;
o+=mix(hc1,vec3(1.,.95,.9),.35)*eb*(.18+.5*halo)*heat;
float tw=pow(n3(cw*26.+vec3(t*2.5,-t*1.7,t*2.)),9.)*eb;o+=mix(hue(fract(v1.z*3.+t*.1)),vec3(1.),.5)*tw*6.*heat;}
if(wsd>.01){float sw=fbm3(p*11.+vec3(t*.7,0.,-t*.5));float bnd=.5+.5*sin(sw*14.+NV*4.);vec3 dcol=mix(dcl.rgb,hue(sw*2.2+t*.06)*max(max(dcl.r,dcl.g),dcl.b),.45)*(.65+.55*bnd);float tht=sw*1.4+NV*.8;vec3 film2=.5+.5*cos(6.2832*(tht+vec3(0.,.33,.67)));
vec3 dsh=dcol*(.06+.35*d1)*ao+dcol*(.35+.9*pow(NV,1.5))*dcl.w+mix(dcol,vec3(1.),.4)*pow(1.-NV,2.5)*1.1*dcl.w+film2*(F*.6+.08)+env*F*.9+vec3(1.)*pow(max(dot(nor,H1),0.),220.)*2.2+vec3(1.)*s1b*.22+vec3(1.)*s2*.5;
o=mix(o,dsh,wsd);}
float core=smoothstep(.6,1.,ay)*(1.-wsd);o+=mix(emA,emB,.3)*core*core*.45*pulse;
o+=(mix(emA,emB,.35)*1.3+.08)*pow(1.-NV,2.2)*.75*(.7+.3*pulse);
return o;}
vec3 memb(vec3 nl,float ci){vec3 tq=twist(nl,.6);
float v1=1.-abs(2.*n3(tq*6.+vec3(t*.15,-t*.1,t*.12))-1.);float v2=1.-abs(2.*n3(tq*13.+vec3(-t*.2,t*.17,0.))-1.);
float vein=pow(v1,10.)+pow(v2,14.)*.6;float fl=fbm3(tq*2.4+vec3(t*.05,0.,-t*.04));float ed=1.-ci;
float line=pow(ed,22.),hal=pow(ed,4.5);
vec3 neon=mix(emA,emB,.5+.5*sin(fl*6.+t*.3+nl.y*2.));neon=mix(neon,hue(fl*1.6+ed*.5+t*.04)*max(max(neon.r,neon.g),neon.b),.35);
float wave=.8+.2*sin(t*1.3+fl*10.-ed*6.);
return (neon*(.012+.03*fl+hal*1.05*(1.+vein*1.4)+line*6.)+mix(neon,vec3(1.),.35)*line*2.2+mix(neon,vec3(1.),.5)*vein*.06*(.15+ed*ed))*wave*(.75+.35*pulse);}
void main(){vec2 uv=(gl_FragCoord.xy*2.-res)/res.y;vec3 ro=vec3(0.,0.,3.5),rd=normalize(vec3(uv,-1.75));
float tx=-.3;ro.yz*=rot(tx);rd.yz*=rot(tx);
vec3 L1=normalize(vec3(.55,.75,.6)),L2=normalize(vec3(-.7,.15,.4));
vec3 hz=mix(emA,emB,.5+.5*sin(t*.4+uv.x*1.5));
float BR=RO+.2;float b=dot(ro,rd);float c0=dot(ro,ro)-BR*BR;float disc=b*b-c0;float dl0=sqrt(max(dot(ro,ro)-b*b,0.));
if(disc<0.){vec3 pc=ro+rd*(-b);vec3 npc=normalize(pc);float x=max(max(dl0-RO,0.),sMin<8.?max(sMin,0.):0.);float vb2=0.;for(int k=0;k<3;k++){vb2+=VW[k].w*exp(-2.*(1.-dot(npc,VW[k].xyz))/.25);}
vec3 gc=mix(mix(emA,emB,.5+.5*sin(atan(npc.y,npc.x)*2.+t*.5)),hue(atan(npc.y,npc.x)*.16+t*.04),.3);
float g=(exp(-x*16.)*(.09+.05*pulse)+exp(-x*5.)*.03)*(1.+vb2*.7);gl_FragColor=vec4(aces(gc*g*1.4),min(g*1.2,1.));return;}
vec3 rl=toL(ro),dl=toL(rd);
float tof=srch(rl,dl,-b-sqrt(disc),-b,RO,0.,-1.);
if(tof<0.){vec3 pc=ro+rd*(-b);vec3 npc=normalize(pc);float x=max(max(dl0-RO,0.),sMin<8.?max(sMin,0.):0.);float vb2=0.;for(int k=0;k<3;k++){vb2+=VW[k].w*exp(-2.*(1.-dot(npc,VW[k].xyz))/.25);}
vec3 gc=mix(mix(emA,emB,.5+.5*sin(atan(npc.y,npc.x)*2.+t*.5)),hue(atan(npc.y,npc.x)*.16+t*.04),.3);
float g=(exp(-x*16.)*(.09+.05*pulse)+exp(-x*5.)*.03)*(1.+vb2*.7);gl_FragColor=vec4(aces(gc*g*1.4),min(g*1.2,1.));return;}
vec3 pf=rl+dl*tof;vec3 nl=normalize(pf);vec3 nf=toW(dnorm(nl,0.));vec3 n0=toW(nl);
vec3 pn=vec3(n3(pf*17.+vec3(t*.2)),n3(pf*17.+vec3(5.,1.,3.)),n3(pf*17.+vec3(2.,7.,4.)))-.5;vec3 nfs=normalize(nf+toW(pn)*.08);
float cs=max(dot(nfs,-rd),0.);float F=.03+.97*pow(1.-cs,5.);
vec3 Rs=reflect(rd,nfs);
vec3 ro2=ro+rd*tof;vec3 ra=refract(rd,n0,1./1.04),rb=refract(rd,nf,1./1.04);vec3 rd2=normalize(ra+(rb-ra)*1.5);if(dot(ra,ra)<.5)rd2=rd;
vec3 rl2=toL(ro2),dl2=toL(rd2);
float b2=dot(ro2,rd2);float tca=max(-b2,.02);
float tif=srch(rl2,dl2,0.,tca,RI,1.,-1.);float sMI=sMin;bool hin=tif>0.;float tib=1e5;
float c1=dot(ro2,ro2)-RI*RI;if(hin){float s1=sqrt(max(b2*b2-c1,0.));tib=nwt(rl2,dl2,max(-b2+s1,tca),RI,1.,1.);tib=max(tib,tif+.01);}
float te=-b2+sqrt(max(b2*b2-(dot(ro2,ro2)-BR*BR),0.));
float co=dot(ro2,ro2)-RO*RO;float tob=nwt(rl2,dl2,-b2+sqrt(max(b2*b2-co,0.)),RO,0.,1.);tob=clamp(tob,hin?tib:tca,te);
if(!hin)tif=1e5;
float d=0.,md=9.,bt=0.;bool hit=false;vec3 p;
float CB=1.13;float cbd=b2*b2-(dot(ro2,ro2)-CB*CB);p=ro2;
if(cbd>0.){d=max(-b2-sqrt(cbd),0.);float dend=min(tob,-b2+sqrt(cbd));
for(int i=0;i<120;i++){p=ro2+rd2*d;float m=map(p);if(m<md){md=m;bt=d;}if(m<.0006){hit=true;break;}d+=m>.012?m*1.3:max(m,.0012);if(d>dend)break;}
if(!hit&&md<.0025){hit=true;p=ro2+rd2*bt;d=bt;}}
float jit=.35+.3*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
float th=hit?d:1e5;
float e1=min(hin?tif:tob,th);
vec4 v1=vol(rl2,dl2,0.,e1,jit,10.);
vec3 behind=vec3(0.);
if(hit&&th<=(hin?tif:tob)){behind=shadeCore(p,rd2);}
else if(hin){
 if(hit&&th<tib){behind=shadeCore(p,rd2);}
 else{vec4 v2=vol(rl2,dl2,tib,min(tob,th),jit,6.);vec3 pbm=normalize(rl2+dl2*tib);behind=memb(pbm,abs(dot(pbm,dl2)))*.55+(mix(emA,emB,.35)*1.3+.08)*exp(-max(md,0.)/.25*4.)*.6*(.7+.3*pulse)+v2.rgb+(hit?v2.a*shadeCore(p,rd2):vec3(0.));}
}
vec3 colr=v1.rgb+v1.a*behind;
vec3 bcl;vec3 bg=bolt(ro2,rd2,hit?th:tob,bcl);vec3 bneon=mix(emA,emB,.4)*1.2+.1;
float bv=mix(v1.a,1.,.55);colr+=bv*(vec3(.92,.96,1.)*bg.x*2.4+bcl*1.6+bcl*.12+bneon*bg.y*.06);
if(hin&&tif<th){vec3 pi=rl2+dl2*tif;vec3 ni=toW(dnorm(normalize(pi),1.));float ci=max(dot(ni,-rd2),0.);float Fi=pow(1.-ci,4.);
vec3 Ri=reflect(rd2,ni);colr+=mix(v1.a,1.,.82)*(memb(normalize(pi),ci)+mix(emA,emB,.5)*Fi*.2+vec3(1.)*pow(max(dot(Ri,L1),0.),120.)*.3);}
if(!hin&&sMI<.25){vec3 pcm=normalize(rl2+dl2*tca);colr+=mix(v1.a,1.,.82)*memb(pcm,.0)*.19*(exp(-max(sMI,0.)*65.)+.35*exp(-max(sMI,0.)*16.));}
float rg=ringE(nl);
vec3 env=mix(vec3(.0),mix(emA,emB,.5)*.35,smoothstep(-.2,.8,Rs.y))+vec3(1.)*smoothstep(.85,.97,dot(Rs,normalize(vec3(-.55,.6,.6))))*smoothstep(0.,.25,Rs.y)*.35;
colr=colr*(1.-F*.6)+env*F+film(nl,cs)*F*.35+vec3(1.)*pow(max(dot(Rs,L1),0.),260.)*1.3+vec3(1.)*pow(max(dot(Rs,L1),0.),36.)*.16+mix(emA,vec3(1.),.6)*pow(max(dot(Rs,L1),0.),9.)*.06+mix(emA,vec3(1.),.4)*pow(max(dot(Rs,L2),0.),80.)*.3;
colr+=mix(mix(emA,emB,.5),vec3(1.),.3)*rg*.12;
float vm=0.;for(int k=0;k<3;k++){vm+=VL[k].w*exp(-2.*(1.-dot(nl,VL[k].xyz))/(.22*VP[k].z));}
if(vm>.01){vec3 tw2=twist(nl,1.);float rgl=1.-abs(2.*n3(tw2*7.+vec3(t*.3))-1.);float rg2=1.-abs(2.*n3(tw2*14.-vec3(t*.4))-1.);vec3 vcol=mix(mix(emA,emB,.5)*1.3,hue(rgl+t*.05),.35);
colr+=vcol*(pow(rgl,7.)*1.1+pow(rg2,9.)*.5)*min(vm,1.)*(.8+.4*pulse)+vcol*min(vm,1.)*.06;}
float fmask=smoothstep(.42,.62,fbm3(pf*1.4+vec3(t*.04,0.,t*.03)));
vec3 fq=pf*5.+vec3(fbm3(pf*2.+vec3(t*.1))*1.5,t*.08,0.);vec4 fv=vorN(fq);
float fr=exp(-(fv.y-fv.x)*22.)*.8;float dome=1.-smoothstep(0.,.6,fv.x);
float fth=fv.z*1.7+fbm3(pf*3.+vec3(t*.06))*1.6+t*.03;
vec3 sfc=.5+.5*cos(6.2832*(fth+cs*.7+vec3(0.,.33,.67)));
colr+=sfc*(fr*.22+.05+dome*.06)*fmask*(.55+.45*F)*(.7+.3*pulse);
colr+=sfc*.05*(1.-fmask)*(.4+.6*F);
colr+=vec3(1.)*pow(max(dot(reflect(rd,normalize(nfs+toW(normalize(fract(fq)-.5))*.0)),L1),0.),60.)*fr*.25;
float vd=vac(nl,0.);float occ=clamp(1.+vd*3.,0.,1.);
colr+=mix(emA,emB,.5)*.1*sq(max(dot(nfs,L1)*.5+.5,0.))*(.6+.4*occ);
float rel=dot(nf,L1)-dot(n0,L1);float rel2=dot(nf,L2)-dot(n0,L2);
colr+=mix(mix(emA,emB,.5),vec3(1.),.55)*(max(rel,0.)*1.35+max(rel2,0.)*.5)-colr*min(max(-rel,0.)*1.4,.6);
colr=colr*mix(.62,1.,occ)+mix(emA,emB,.3)*smoothstep(.3,.8,occ)*smoothstep(1.,.85,occ)*.25*pulse;
colr=aces(colr*.9);colr=pow(colr,vec3(1.02));
gl_FragColor=vec4(colr,1.);}`;
const u={};['sr','res','t','amp','tw','rr','dr','pulse','S','base','bodyA','bodyB','emA','emB','D','DV','DK','SC','SM','SP','SK','RC','VL','VW','DA','DC','BP','VP','VE','BC'].forEach(n=>u[n]={value:null});
const PAL={
 base:[[.005,.012,.03],[.02,.0,.035],[.03,.008,.014]],
 bodyA:[[.05,.25,.56],[.42,.05,.55],[.58,.1,.2]],
 bodyB:[[.12,.1,.6],[.2,.08,.72],[.72,.28,.08]],
 emA:[[.1,.8,1.],[1.,.25,.8],[1.,.55,.16]],
 emB:[[.45,.4,1.],[.55,.45,1.],[1.,.24,.36]]};

const st={vx:[null,null,null],vxT:.3,bolts:[null,null],mode:0,S:[1,0,0],sp:1,tw:0,sr:0,rr:0,dr:0,amp:0,time:0,spawnT:1.2,drops:[],stains:[]};
const V={add:(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],sc:(a,s)=>[a[0]*s,a[1]*s,a[2]*s],dot:(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
 cross:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len:a=>Math.hypot(a[0],a[1],a[2]),nrm:a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/l,a[1]/l,a[2]/l];}};
const ease=x=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;
const sstep=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
function sph(a,lat,r){return [r*Math.cos(lat)*Math.cos(a),r*Math.sin(lat),r*Math.cos(lat)*Math.sin(a)];}
function toL(v){const c=Math.cos(st.sr),s=Math.sin(st.sr);return [v[0]*c-v[2]*s,v[1],v[0]*s+v[2]*c];}
function bodyR(){const S=st.S;return CR*(1+S[2]*(.01+.035*st.amp))-.01;}
function mixPal(k){const S=st.S;return [0,1,2].map(j=>PAL[k][0][j]*S[0]+PAL[k][1][j]*S[1]+PAL[k][2][j]*S[2]);}
function spawn(){let a,lat,ok=false;const av=st.vx.filter(v=>v&&v.age>v.grow*.6);if(av.length&&Math.random()<.45){const v=av[Math.floor(Math.random()*av.length)];a=v.a-st.rr*.2+(Math.random()-.5)*.3;lat=v.lat+(Math.random()-.5)*.2;ok=true;}
 for(let n=0;n<10&&!ok;n++){a=Math.random()*6.283;lat=(Math.random()*2-1)*1.05;const w=sph(a,lat,1);ok=st.drops.every(d=>V.dot(w,V.nrm(d.p.length?d.p:[1,0,0]))<.6);}
 const ea=mixPal('emA'),eb=mixPal('emB');const m=Math.random();
 st.drops.push({ph:'emerge',t:0,a,lat,s0:.09+Math.random()*.035,glow:1,size:0,k:.18,p:[0,0,0],v:[0,0,0],str:1,col:[0,1,2].map(j=>Math.min(1,(ea[j]*(1-m)+eb[j]*m)*1.05))});}
function addStain(d){const cw=V.nrm(d.p);const c=toL(cw);const vl=toL(d.v);const vt=V.add(vl,V.sc(c,-V.dot(vl,c)));const W=V.sc(V.cross(c,vt),.75/RI);
 const s={c,rc:c.slice(),W,age:0,s0:d.s0/RI*1.25,col:d.col,str:d.s0/.09,pn:[0,1,0],arc:0};st.stains.push(s);if(st.stains.length>NS)st.stains.shift();return s;}
function genBolt(b,fresh){if(fresh){const a=Math.random()*6.283,l=(Math.random()-.5)*2.,da=(.45+Math.random()*.9)*(Math.random()<.5?-1:1),dl=(Math.random()-.5)*.7;b.A=[a,l];b.B=[a+da,l+dl];}
 const rA=bodyR()*1.02,rM=RI-.005;const P=[];const n=12;
 for(let i=0;i<n;i++){const f=i/(n-1);const a=b.A[0]+(b.B[0]-b.A[0])*f,l=b.A[1]+(b.B[1]-b.A[1])*f;const r=rA+(rM-rA)*Math.sin(Math.PI*f)+(i>0&&i<n-1?(Math.random()-.5)*.03:0);
  const j=(i>0&&i<n-1)?.11*(1+Math.random()):0;P.push(sph(a+(Math.random()-.5)*j,l+(Math.random()-.5)*j,r));}
 b.P=P;const k=3+Math.floor(Math.random()*5);const Q=[P[k]];let dir=V.nrm(V.add(V.sub?V.sub(P[k+1],P[k]):[P[k+1][0]-P[k][0],P[k+1][1]-P[k][1],P[k+1][2]-P[k][2]],[(Math.random()-.5)*.08,(Math.random()-.5)*.08,(Math.random()-.5)*.08]));
 for(let i=1;i<12;i++){const pr=Q[i-1];let np=[pr[0]+dir[0]*.035+(Math.random()-.5)*.03,pr[1]+dir[1]*.035+(Math.random()-.5)*.03,pr[2]+dir[2]*.035+(Math.random()-.5)*.03];const rr2=V.len(np);const rc=Math.max(rA,Math.min(rM,rr2));np=V.sc(np,rc/rr2);Q.push(np);}
 b.Q=Q;}
function rotv(v,k,an){const c=Math.cos(an),s=Math.sin(an);const kv=V.cross(k,v);const kd=V.dot(k,v)*(1-c);return [v[0]*c+kv[0]*s+k[0]*kd,v[1]*c+kv[1]*s+k[1]*kd,v[2]*c+kv[2]*s+k[2]*kd];}
function step(dt){
 st.time+=dt;const tg=[0,0,0];tg[st.mode]=1;for(let i=0;i<3;i++)st.S[i]+=(tg[i]-st.S[i])*Math.min(1,dt*3);
 const S=st.S;const tsp=S[0]*1.+S[1]*2.4+S[2]*1.8;st.sp+=(tsp-st.sp)*Math.min(1,dt*2);
 const CK=st.coreK||1;st.tw+=dt*st.sp*CK;st.sr+=dt*st.sp*.16;st.rr+=dt*st.sp*1.1*CK;st.dr+=dt*st.sp*.45*CK;
 const ts=st.time*1000;const raw=Math.abs(Math.sin(ts*.009)*Math.sin(ts*.0037))*(.6+.4*Math.abs(Math.sin(ts*.0013)));st.amp+=(raw-st.amp)*Math.min(1,dt*12);
 const om=st.sp*1.1;const rs=bodyR();
 const active=S[1]+S[2];
 if(active>.55){st.spawnT-=dt;if(st.spawnT<=0&&st.drops.length<4){spawn();st.spawnT=S[2]>.5?(1.2+Math.random()*1.2)*(1.15-.45*st.amp):(2.4+Math.random()*1.5);}}
 for(let i=st.drops.length-1;i>=0;i--){const d=st.drops[i];d.t+=dt;const pp=d.p.slice();
  if(d.ph==='emerge'){const Te=.95;const e=ease(Math.min(1,d.t/Te));d.a-=om*dt;
   const r=rs-d.s0*.85+d.s0*1.05*e;d.size=d.s0*(.55+.45*e);d.k=.17;d.p=sph(d.a,d.lat,r);d.str=1+.18*e;d.dir=V.nrm(d.p);d.thr=0;
   if(d.t>=Te){d.ph='rise';d.t=0;d.r0=r;d.anc={a:d.a,lat:d.lat};d.wa=Math.max(.12,Math.min(.4,.22*om));d.hitS=false;}}
  else if(d.ph==='rise'){const Tr=1.25;const e=Math.min(1,d.t/Tr);const re=1-Math.pow(1-e,3);
   const r=d.r0+(RI+.11-d.r0)*re;d.a-=d.wa*dt*(1-.5*e);d.anc.a-=om*dt*.8;d.p=sph(d.a,d.lat,r);
   const snap=.6;d.thr=d.s0*.55*Math.pow(Math.max(0,1-e/snap),.8);d.k=.17*(1-sstep(0,.35,e));
   const ts2=Math.max(0,e-snap)*Tr;d.str=e<snap?1+.4*Math.sin(Math.min(e/snap,1)*Math.PI*.5):1+.32*Math.exp(-4*ts2)*Math.cos(14*ts2);
   d.size=d.s0*(1-.12*e);const ap=sph(d.anc.a,d.anc.lat,rs*.97);d.ap=ap;
   d.dir=e<snap?V.nrm(V.add(d.p,V.sc(ap,-1))):V.nrm(V.add(d.p,V.sc(pp,-1)));
   if(!d.hitS&&r+d.size*.2>=RI){d.v=V.sc(V.add(d.p,V.sc(pp,-1)),1/dt);d.stain=addStain(d);d.hitS=true;d.glow=1.6;}
   if(d.stain)d.stain.c=toL(V.nrm(d.p));d.glow+=(1-d.glow)*Math.min(1,dt*3);
   if(e>=1){d.ph='melt';d.t=0;d.thr=0;d.tg=null;}}
  else{const Tm=1.8;const e=Math.min(1,d.t/Tm);if(!d.tg){const sg=Math.random()<.5?1:-1;d.tg={a:d.a-sg*(.35+Math.random()*.3)-d.wa*.4,lat:d.lat+(Math.random()-.5)*.5};}
   const tp=sph(d.tg.a,d.tg.lat,RI+.17);d.ap=tp;const pull=1-Math.pow(1-e,2.2);
   const r=RI+.11+.04*pull;const ca=d.a+(d.tg.a-d.a)*pull*.55,cl2=d.lat+(d.tg.lat-d.lat)*pull*.55;d.p=sph(ca,cl2,r);
   const m=Math.pow(1-e,1.35);d.size=d.s0*.9*Math.cbrt(Math.max(m,0.0001))*(1+.08*Math.sin(d.t*9));d.thr=d.size*.75*(1-sstep(.75,1,e));
   d.dir=V.nrm(V.add(tp,V.sc(d.p,-1)));d.str=1+.55*sstep(0,.3,e)*(1-.4*e)+.08*Math.sin(d.t*11);d.glow=1.25*(.4+.6*m);d.k=0;
   if(d.stain)d.stain.boost=1+1.5*(1-m);
   if(d.stain)d.stain.c=toL(V.nrm(d.p));
   if(e>=1){if(d.stain){const s=d.stain;const tg=V.nrm([Math.sin(d.a),0,-Math.cos(d.a)]);const vl=toL(V.sc(tg,d.wa*r));const vt=V.add(vl,V.sc(s.c,-V.dot(vl,s.c)));s.W=V.add(s.W,V.sc(V.cross(s.c,vt),.9/RI));s.free=true;}st.drops.splice(i,1);continue;}}
 }
 for(let i=0;i<st.drops.length;i++){const d=st.drops[i];if(d.ph==='rise'&&!d.split&&d.t>.35&&d.t<.6&&st.drops.length<5&&Math.random()<dt*.9){d.split=true;const ns=d.s0*.78;d.s0=ns;const c=JSON.parse(JSON.stringify(d));c.a+=.12+Math.random()*.1;c.lat+=(Math.random()-.5)*.25;c.wa*=1.25;c.thr=0;c.stain=null;c.hitS=d.hitS;c.anc={a:d.anc.a+.05,lat:d.anc.lat};c.col=d.col.map((x,j)=>Math.min(1,x*(.85+.3*Math.random())));c.glow=1.4;st.drops.push(c);}}
 for(let i=0;i<st.drops.length;i++)for(let j=i+1;j<st.drops.length;j++){const a=st.drops[i],b=st.drops[j];if(a.ph==='emerge'||b.ph==='emerge')continue;const dd=V.len(V.add(a.p,V.sc(b.p,-1)));if(dd<(a.size+b.size)*.75){const nv=Math.cbrt(a.s0**3+b.s0**3);a.s0=nv;a.col=a.col.map((x,k)=>(x+b.col[k])*.5);a.glow=1.5;if(!a.stain&&b.stain)a.stain=b.stain;else if(b.stain)b.stain.free=true;st.drops.splice(j,1);j--;}}
 const bact=.9+S[1]*1.2+S[2]*(1.8+2.2*st.amp);
 for(let k=0;k<2;k++){let b=st.bolts[k];if(b){b.t+=dt;b.rt-=dt;if(b.rt<=0){genBolt(b,false);b.rt=.03+Math.random()*.05;}b.I=(.5+.5*Math.random())*(1-Math.pow(Math.min(1,b.t/b.life),3));if(b.t>=b.life){st.bolts[k]=null;b=null;st['bT'+k]=(.08+Math.random()*.5)/bact;}}
  else{st['bT'+k]=(st['bT'+k]===undefined?.2+k*.3:st['bT'+k])-dt;if(st['bT'+k]<=0){const hb=Math.random();const nb={t:0,I:0,life:.12+Math.random()*.28,rt:.04,col:hb<.45?[.35+Math.random()*.2,.6+Math.random()*.25,1.]:hb<.8?[.55+Math.random()*.2,.45+Math.random()*.15,1.]:[.3,.95,1.]};genBolt(nb,true);st.bolts[k]=nb;}}}
 const want=S[0]>.6?2:3;st.vxT-=dt;
 for(let k=0;k<3;k++){const v=st.vx[k];if(v){v.age+=dt;if(v.age>=v.life)st.vx[k]=null;}}
 const nAct=st.vx.filter(Boolean).length;
 if(nAct<want&&st.vxT<=0){const k=st.vx.findIndex(v=>!v);let a,lat,ok=false;for(let n=0;n<10&&!ok;n++){a=Math.random()*6.283;lat=(Math.random()*2-1)*1.0;const w=sph(a-st.rr*.2,lat,1);ok=st.vx.every(v=>!v||V.dot(w,sph(v.a-st.rr*.2,v.lat,1))<.55);}
  st.vx[k]={a,lat,age:0,life:4+Math.random()*5,grow:1.2+Math.random()*1.2,decay:1.5+Math.random()*1.5,dir:Math.random()<.5?-1:1,size:.7+Math.random()*.7,ph0:Math.random()*6.28};st.vxT=.8+Math.random()*2.2;}
 for(let i=st.stains.length-1;i>=0;i--){const s=st.stains[i];s.age+=dt;
  if(s.free){const w=V.len(s.W);if(w>1e-5){const k=V.sc(s.W,1/w);s.c=V.nrm(rotv(s.c,k,w*dt));}s.W=V.sc(s.W,Math.exp(-.3*dt));}
  const ca=Math.max(-1,Math.min(1,V.dot(s.rc,s.c)));s.arc=Math.acos(ca);if(s.arc>.02)s.pn=V.nrm(V.cross(s.rc,s.c));
  s.I=sstep(0,.45,s.age)*Math.exp(-s.age/7.5)*(1+.5*Math.exp(-s.age*2))*Math.min(1.6,(s.boost||1)*.7+.3);
  s.hs=s.s0*1.2*(1+.13*s.age);s.tw=s.s0*.6*(1+.12*s.age);
  s.dc=RI+.03+.07*(1-Math.exp(-s.age*.5));s.dw=.04+.03*Math.min(s.age,5)/5;
  s.rip=s.age<6?s.str:0;
  if(s.age>16){st.stains.splice(i,1);}}
}
const fDA=new Float32Array(ND*4),fDC=new Float32Array(ND*4),fBP=new Float32Array(96);const fD=new Float32Array(ND*4),fDV=new Float32Array(ND*4),fDK=new Float32Array(ND),fSC=new Float32Array(NS*4),fSM=new Float32Array(NS*4),fSP=new Float32Array(NS*4),fSK=new Float32Array(NS*4),fRC=new Float32Array(NS*4);
const fVL=new Float32Array(12),fVW=new Float32Array(12),fVP=new Float32Array(12),fBC=new Float32Array(8),fVE=new Float32Array(24),PL=new Float32Array(15);
function s4(a,o,x,y,z,w){a[o]=x;a[o+1]=y;a[o+2]=z;a[o+3]=w;}
function draw(W,H){
 fD.fill(0);fDV.fill(0);fDK.fill(0);fSC.fill(0);fSM.fill(0);fSP.fill(0);fSK.fill(0);fRC.fill(0);fDA.fill(0);fDC.fill(0);fBP.fill(0);fVL.fill(0);fVW.fill(0);fVP.fill(0);fBC.fill(0);fVE.fill(0);
 const nd=Math.min(ND,st.drops.length);
 for(let i=0;i<nd;i++){const d=st.drops[i],o=i*4,dr=d.dir||[0,1,0];s4(fD,o,d.p[0],d.p[1],d.p[2],d.size);s4(fDV,o,dr[0],dr[1],dr[2],Math.max(.55,d.str));fDK[i]=d.k;if(d.thr>.002&&d.ap)s4(fDA,o,d.ap[0],d.ap[1],d.ap[2],d.thr);s4(fDC,o,d.col[0],d.col[1],d.col[2],d.glow||1);}
 for(let k=0;k<2;k++){const b=st.bolts[k];if(!b||!b.P)continue;const I=b.I||0;for(let i=0;i<12;i++){const p=b.P[i];s4(fBP,(k*12+i)*4,p[0],p[1],p[2],I*(.55+.45*Math.sin(Math.PI*i/11)));}if(b.col)s4(fBC,k*4,b.col[0],b.col[1],b.col[2],1);}
 for(let i=0;i<st.stains.length;i++){const s=st.stains[i],o=i*4;s4(fSC,o,s.c[0],s.c[1],s.c[2],s.I||0);s4(fSM,o,s.pn[0],s.pn[1],s.pn[2],s.tw||.03);s4(fSP,o,s.age,s.dc||RI,s.dw||.03,s.hs||.05);s4(fSK,o,s.col[0],s.col[1],s.col[2],s.arc||0);s4(fRC,o,s.rc[0],s.rc[1],s.rc[2],s.rip||0);}
 const S=st.S;const pulse=S[0]*(.6+.1*Math.sin(st.time*1.2))+S[1]*(.85+.15*Math.sin(st.time*6))+S[2]*(.65+.45*st.amp);
 const act=.75+.25*Math.min(1,(st.sp-1)/1.4);
 for(let k=0;k<3;k++){const v=st.vx[k];if(!v)continue;const s=sstep(0,v.grow,v.age)*(1-sstep(v.life-v.decay,v.life,v.age))*act;const w=sph(v.a-st.rr*.2,v.lat,1);const wl=toL(w);
  s4(fVW,k*4,w[0],w[1],w[2],s);s4(fVL,k*4,wl[0],wl[1],wl[2],s);s4(fVP,k*4,v.age,v.dir,v.size,0);
  const up=Math.abs(w[1])<.95?[0,1,0]:[1,0,0];const b1=V.nrm(V.cross(w,up)),b2=V.cross(w,b1);
  for(let j=0;j<2;j++){const ang=v.age*(1.4+j*.6)*v.dir+j*3.14+v.ph0;const r2=.18*v.size*(1+.3*Math.sin(v.age*1.7+j));const ca=Math.cos(ang)*r2,sa=Math.sin(ang)*r2;
   const e=V.nrm([w[0]+b1[0]*ca+b2[0]*sa,w[1]+b1[1]*ca+b2[1]*sa,w[2]+b1[2]*ca+b2[2]*sa]);const el=toL(e);s4(fVE,(k*2+j)*4,el[0],el[1],el[2],s*(j?-.8:1)*v.dir*(.7+.3*Math.sin(v.age*2.3+j)));}}
 const S0=S[0],S1=S[1],S2=S[2];
 u.res.value.set(W,H);u.t.value=st.time;u.sr.value=st.sr;u.amp.value=st.amp;u.tw.value=st.tw;u.rr.value=st.rr;u.dr.value=st.dr;u.pulse.value=pulse;u.S.value.set(S0,S1,S2);
 for(let n=0;n<5;n++){const P=PAL[PK[n]];u[PK[n]].value.set(P[0][0]*S0+P[1][0]*S1+P[2][0]*S2,P[0][1]*S0+P[1][1]*S1+P[2][1]*S2,P[0][2]*S0+P[1][2]*S1+P[2][2]*S2);}}
const PK=['base','bodyA','bodyB','emA','emB'];
u.res.value=new THREE.Vector2(1,1);u.S.value=new THREE.Vector3();PK.forEach(k=>u[k].value=new THREE.Vector3());
u.D.value=fD;u.DV.value=fDV;u.DK.value=fDK;u.SC.value=fSC;u.SM.value=fSM;u.SP.value=fSP;u.SK.value=fSK;u.RC.value=fRC;u.VL.value=fVL;u.VW.value=fVW;u.VP.value=fVP;u.VE.value=fVE;u.BC.value=fBC;u.DA.value=fDA;u.DC.value=fDC;u.BP.value=fBP;
const material=new THREE.ShaderMaterial({uniforms:u,vertexShader:vs,fragmentShader:fs,depthTest:false,depthWrite:false,transparent:false});
if(!isGL2)material.extensions.derivatives=true;
return {st,step,draw,material,setMode:m=>{st.mode=m;}};
}
