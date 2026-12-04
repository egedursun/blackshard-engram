import sys
T=(256,28); B=(256,484); L=(100,256); R=(412,256)
A=(256,124); P=(172,244); Q=(340,244); E=(256,224); F=(256,270); V=(256,340)
Z=(344,290); N=(166,322); M=(346,322)
C={
 "cyanHi":"#a5f3fc","cyan":"#22d3ee","cyanMid":"#06b6d4","cyanDeep":"#0e7490",
 "pinkHi":"#fbcfe8","pink":"#f472b6","pinkMid":"#ec4899","pinkDeep":"#9d174d",
 "violet":"#8b6cff","violetDeep":"#5b3fd6","indigo":"#312e81","navy":"#1e1b4b","ink":"#120f2b","lav":"#ede9fe",
}
def pts(*p): return " ".join(f"{x},{y}" for x,y in p)
def grad(id,a,b,x1=0,y1=0,x2=0,y2=1):
    return f'<linearGradient id="{id}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}"><stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient>'
defs="".join([
 grad("ulo",C["cyanHi"],C["cyan"],0,0,1,1),
 grad("uli",C["navy"],C["indigo"],0,0,0,1),
 grad("uri",C["indigo"],C["violetDeep"],1,0,0,1),
 grad("uro",C["pink"],C["pinkMid"],1,0,0,1),
 grad("cl",C["cyan"],C["cyanMid"],0,0,1,1),
 grad("cr",C["pinkHi"],C["pink"],1,0,0,1),
 grad("bl",C["cyanMid"],C["cyanDeep"],0,0,1,1),
 grad("br",C["pink"],C["pinkMid"],1,0,0,1),
 grad("kl",C["violetDeep"],"#7c3aed",0,0,1,1),
 grad("kr",C["navy"],C["ink"],1,0,0,1),
 grad("ll",C["pink"],C["pinkMid"],0,0,0,1),
 grad("lr",C["cyan"],C["cyanMid"],0,0,0,1),
 grad("llo",C["indigo"],C["ink"],0,0,1,1),
 grad("lro",C["violetDeep"],C["navy"],1,0,0,1),
 grad("lla","#0891b2","#155e75",0,0,1,1),
 grad("lle",C["pink"],C["pinkDeep"],0,0,0,1),
 grad("lra","#7c3aed",C["violetDeep"],1,0,0,1),
 grad("lre",C["cyan"],C["cyanDeep"],0,0,0,1),
 grad("acc",C["lav"],C["violet"],0,0,1,1),
])
faces=[
 ("ulo",(T,L,P)),("uli",(T,P,A)),("uri",(T,A,Q)),("uro",(T,Q,R)),
 ("cl",(A,P,E)),("cr",(A,E,Q)),
 ("bl",(P,E,F)),("br",(E,Q,F)),
 ("kl",(P,F,V)),("kr",(F,Q,V)),
 ("lla",(L,P,N)),("lle",(L,N,B)),("llo",(N,P,B)),
 ("lra",(R,Q,M)),("lre",(R,M,B)),("lro",(M,Q,B)),
 ("ll",(P,V,B)),("lr",(Q,V,B)),
 ("acc",(Q,R,Z)),
]
poly="".join(f'<polygon points="{pts(*p)}" fill="url(#{g})"/>' for g,p in faces)
edges=f'<polyline points="{pts(L,P,E,Q,R)}" fill="none" stroke="#ffffff" stroke-opacity=".18" stroke-width="1.5" stroke-linejoin="round"/>'
outline=f'<polygon points="{pts(T,R,B,L)}" fill="none" stroke="#ffffff" stroke-opacity=".22" stroke-width="2" stroke-linejoin="round"/>'
gem=f'<g>{poly}{edges}{outline}</g>'
def svg_gem():
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="88 16 336 480"><defs>{defs}</defs>{gem}</svg>'
def svg_icon():
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs>{defs}
<radialGradient id="bg" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#231a52"/><stop offset=".55" stop-color="#110d2a"/><stop offset="1" stop-color="#07060f"/></radialGradient>
<radialGradient id="glow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#8b6cff" stop-opacity=".55"/><stop offset=".5" stop-color="#22d3ee" stop-opacity=".16"/><stop offset="1" stop-color="#22d3ee" stop-opacity="0"/></radialGradient>
<linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".22"/><stop offset=".5" stop-color="#ffffff" stop-opacity=".04"/><stop offset="1" stop-color="#ffffff" stop-opacity=".12"/></linearGradient>
</defs>
<rect x="100" y="100" width="824" height="824" rx="184" fill="url(#bg)"/>
<rect x="101" y="101" width="822" height="822" rx="183" fill="none" stroke="url(#rim)" stroke-width="2"/>
<ellipse cx="512" cy="512" rx="330" ry="370" fill="url(#glow)"/>
<g transform="translate(512 512) scale(1.46) translate(-256 -256)">{gem}</g>
</svg>'''
open(sys.argv[1]+"/gem.svg","w").write(svg_gem())
open(sys.argv[1]+"/icon.svg","w").write(svg_icon())
