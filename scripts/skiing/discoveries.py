"""Run from repo root: blender -b --factory-startup --python scripts/skiing/discoveries.py"""
import sys
from math import sin, cos, tau, pi, sqrt
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, str(Path.cwd() / "scripts/skiing"))
from ski_mesh import Part, parts, surface, matte, tint, lettering

rng = Random(39114)
tile = surface("Glazed earthenware", .29, .08)
brass = surface("Aged brass", .27, .41)
frost = surface("Blue ice", .19, .17)
silk = surface("Balloon silk", .6)
snow, ivory, mist, blue = "f1faff", "fff1d3", "afd1eb", "276998"
gold, lemon, copper, rust = "f0a338", "ffe36e", "b76231", "682e26"
teal, jade, pine, cherry = "098f93", "2f6d58", "123f45", "cc3034"
sky, tealight, orange = "59ceee", "aceedc", "fe6c26"
pink, scarlet, rose = "ed6185", "f43a24", "f09b8a"
ink, navy, slate, silver = "161324", "19294b", "435877", "a4bfd4"
wood, oak, grain, coffee = "a35831", "563123", "d19051", "3b2024"
cream, sunlit = "fee3b5", "ffe495"


# The origin is an attachment point, the viewer is uphill (-Y).
# A shallow bevel on hard edges catches both the sun and the blue bounce.
class Model(Part):
    def __init__(self, name, material=matte):
        super().__init__(name, material=material)

    def plank(self, a, b, depth, width, c):
        """A squared beam in the XZ plane."""
        x,y,z = a
        dx, _, dz = Vector(b)-Vector(a)
        norm = width*.5/sqrt(dx*dx+dz*dz)
        def row(p):
            return [(p[0]+u*dz*norm,p[1]+v*depth*.5,p[2]-u*dx*norm)
                    for u,v in [(-1,-1),(1,-1),(1,1),(-1,1)]]
        self.rings([row(a),row(b)], c, False)

    def path(self, pts, width, c, n=6):
        for a,b in zip(pts,pts[1:]):
            self.tube(a,b,width,c,n)

    def curve(self, pts, width, c, n=8):
        """Sweep round sections along a planar XZ curve."""
        rows=[]
        for i,p in enumerate(pts):
            u=Vector(pts[min(len(pts)-1,i+1)])-Vector(pts[max(i-1,0)])
            u=Vector((u.z,0,-u.x)).normalized()
            rows.append([tuple(Vector(p)+width*(u*cos(tau*j/n)+Vector((0,sin(tau*j/n),0))))
                         for j in range(n)])
        self.rings(rows,c)

    def disc(self, p, r, h, c, n=18, tip=1):
        x,y,z=p
        self.tube((x,y,z-h*.5),(x,y,z+h*.5),r,c,n,tip)

    def bead(self, p, dims, c, n=7):
        w,d,h=dims
        self.loft(p, [(h*a,w*b,d*b) for a,b in
                      ((-.989,.12),(-.52,.88),(.21,1),(.78,.62),(.998,.08))], c,n)

    def wheel(self, p, r, h, c, n=20):
        x,y,z=p
        self.tube((x,y-h*.5,z),(x,y+h*.5,z),r,c,n)

    def hoop(self,p,r,w,c,vertical=False,n=24):
        x,y,z=p
        self.path([(x+r*cos(a),y if vertical else y+r*sin(a),z+r*sin(a) if vertical else z)
                   for a in (tau*i/n for i in range(n+1))],w,c)


def slats(m,x,y,z,w,h,count):
    m.box((x,y,z),(w,.28,h),oak)
    for i in range(count):
        m.box((x,y-.12,z-h*.5+h*(i+.5)/count),(w,.16,h/count-.009),
              tint(wood,rng.uniform(.66,1.14)),.028)


def windows(m,x,y,z,w,h,c=rust):
    m.box((x,y,z),(w+.16,.1,h+.14),coffee)
    for side in [-1,1]:
        for k in [-1,1]:
            m.box((x+side*w*.25,y-.053,z+k*h*.25),(w*.5-.044,.022,h*.5-.05),
                  sunlit if k>0 else "feac40")
        m.box((x+side*(w*.5+.19),y-.06,z),(.26,.114,h+.1),c,.026)
        for dz in [-.32,.32]:
            m.box((x+side*(w*.5+.19),y-.12,z+dz*h),(.26,.05,.06),tint(c,.57))
    m.box((x,y-.09,z-h*.5-.1),(w+.39,.28,.1),oak,.03)
    m.bead((x,y-.15,z-h*.5-.04),(w*.54,.145,.091),snow,12)


def roof(m,x,y,z,w,d,rise,c):
    """A tiled gable with a ridge cap, exposed rafters and an irregular cornice."""
    for side in (-1,1):
        a,b=(x,y,z+rise),(x+side*w*.5,y,z)
        m.plank(a,b,d,.31,c)
        for i in range(7):
            k=(i+.22)/7
            m.box((x+side*w*.5*k,y,z+rise*(1-k)-.155),(.162,d+.14,.18),tint(c,.84),.018)
        for off in (0,.24):
            m.plank((x,y,z+rise+off),(x+side*w*.5,y,z+off),d+.14,.246,snow if off else c)
        m.plank((x,y-d*.5-.058,z+rise),(x+side*w*.5,y-d*.5-.058,z),.15,.23,oak)
        m.plank((x,y-d*.5-.14,z+rise),(x+side*w*.5,y-d*.5-.14,z),.04,.045,grain)
        for i in range(8):
            f=(i+.38)/8
            px=x+side*w*.5*f
            pz=z+rise*(1-f)
            m.bead((px,y-d*.5,pz+.245),(w*.059,.164,.124+rng.random()*.066),snow)
            if i%3!=1 and (w>6 or i>4):
                m.tube((px,y-d*.5-.17,pz+.09),(px,y-d*.5-.17,pz-rng.uniform(.16,.63)),.055,mist,5,.04)
        m.ball((x+side*w*.494,y,z+.146),(.217,d*.51,.219),snow)
    m.box((x,y,z+rise+.18),(.24,d+.16,.22),snow,.089)


# A floating terrace on the downhill side lets the same cabin sit on a
# gentle groomer or a steep face. Lighted windows are separate warm panels.
def cabin(m,w,h,c):
    m.box((0,2,h*.5-.05),(w,4,h),wood,.06)
    slats(m,0,-.05,h*.5,w,h,round(h/.25))
    m.box((0,2,-.31),(w+.41,4.4,.66),slate,.078)
    m.box((0,-.72,.025),(w+.3,2,.16),oak,.038)
    for i in range(6):
        m.box((0,-.13-i*.28,.1),(w+.31,.262,.07),tint(grain,.66+.3*(i%2)))
    for side in [-1,1]:
        for j in range(round(h/.265)):
            m.box((side*w*.5,2,.12+.265*j),(.26,4.42,.254),
                  tint(wood,.86+rng.random()*.6),.031)
        m.box((side*(w*.5-.18),-.3,h*.5),(.21,.21,h+.09),oak,.023)
    m.rings([[(x,y,z) for x,z in [(-w*.5,h),(0,h+w*.274),(w*.5,h)]] for y in [-.22,4]],oak,False)
    roof(m,0,1.62,h-.14,w+1.28,6,w*.299+.4,c)


def entrance(m, x, c):
    m.box((x,-.34,1.27),(1.28,.21,2.36),coffee,.04)
    for i in range(7):
        m.box((x+(i-3)*.15,-.45,1.18),(.144,.044,2.11),tint(c,.87+rng.random()*.3),.012)
    m.box((x,-.49,1.68),(.83,.106,.79),grain,.042)
    for i in [-1,1]:
        for j in [-1,1]:
            m.box((x+i*.178,-.55,1.68+.163*j),(.32,.04,.29),sunlit if j==1 else gold)
    m.ball((x+.38,-.55,1.03),(.065,.088,.065),gold)


m=Model("Lodge")
cabin(m,8,3.72,cherry)
entrance(m,0,jade)
for side in [-1,1]:
    windows(m,side*2.32,-.26,1.58,1.56,1.45,jade)
    windows(m,side*.74,-.31,4.21,.78,.81,cherry)
    for x in [1.26,2.65,3.87]:
        m.box((x*side,-1.49,.62),(.15,.138,1.13),coffee,.024)
    for i in range(9):
        x=(1.33+i*.3)*side
        m.plank((x,-1.46,.19),(x+.22*side,-1.46,.98),.11,.095,wood)
    m.box((2.59*side,-1.49,1.12),(2.89,.21,.144),grain,.042)
    m.box((2.59*side,-1.49,1.224),(2.89,.23,.116),snow,.054)
    for x in [1,3.29]:
        m.box((x*side,-.48,2.13),(.14,.16,.25),sunlit,.024)
        m.box((x*side,-.48,2.31),(.23,.24,.12),coffee,.055)
for i in range(25):
    x=-3.82+.318*i
    if abs(x)<2.49: continue
    h=3.36-.09*cos(x*2.25)
    m.tube((x,-1.38,h),(x+.318,-1.38,3.36-.09*cos((x+.318)*2.25)),.017,pine,5)
    m.bead((x,-1.38,h-.093),(.051,.051,.081),lemon if i%3 else orange)
m.box((0,-.43,2.89),(4.8,.23,.7),grain,.071)
m.box((0,-.55,2.89),(4.64,.055,.59),pine,.019)
lettering(m,"KETTLE PEAK",0,-.585,2.89,4,.36,ivory)
for i in range(7):
    m.box((-2.97,2.12,4.03+.245*i),(.69,.72,.254),tint(rust,1.3-.34*(i%2)),.032)
m.box((-2.97,2.12,5.644),(.85,.83,.155),slate,.06)
m.box((-2.97,2.12,5.743),(.82,.81,.11),snow,.05)
# Pair of planks against the rail with climbing skins, bindings and tips.
for i in range(2):
    x=2.97+i*.203
    m.plank((x,-1.73,0),(x-.368,-1.73,2.13),.073,.165,teal)
    m.plank((x-.322,-1.74,1.9),(x-.388,-1.72,2.32),.107,.166,orange)
    for z in [.82,1.22]:
        m.box((x-.17*z,-1.81,z),(.143,.136,.176),navy,.032)


m=Model('Shelf')
m.loft((0,0,0),[(-8,5,3.62),(-3,5.89,4.25),(-.25,6,4.65),(-.1,6.02,4.69),(0,5.87,4.56)],
       lambda k,i: snow if k>1 else tint(slate,.61+.25*(i%3)),24,.54,False)
for i in range(17):
    a=tau*i/17
    m.bead((5.64*cos(a),4.36*sin(a),-.15),(1.3,.76,.38+rng.random()*.23),snow)


m=Model('Table')
for i in range(6):
    m.box((0,(i-2.5)*.18,.831),(1.7,.178,.078),tint(grain,.71+rng.random()*.29),.009)
for s in [-1,1]:
    for t in [-1,1]:
        m.box((.69*s,t*.31,.401),(.098,.11,.8),oak,.015)
# Woven check runner.
m.box((0,0,.879),(.62,1.089,.016),ivory)
for i in range(9):
    m.box((-.28+.07*i,0,.888),(.033,1.089,.001),rose)
for i in range(15):
    y=(i-7)*.071
    m.box((0,y,.89),(.62,.034,.001),rose)
    for j in range(9):
        m.box((-.28+.07*j,y,.891),(.032,.034,.001),cherry)
for s in [-1,1]:
    m.box((0,s*.546,.74),(.62,.017,.31),cherry)
    for i in range(9):
        m.box((-.28+.07*i,s*.556,.74),(.033,.003,.31),rose)


def plate(m,r):
    m.loft((0,0,0),[(0,r*.62,r*.62),(.008,r*.7,r*.7),(.014,r*.77,r*.77),
        (.033,r,r),(.04,r,r),(.041,r*.96,r*.96),(.021,r*.62,r*.62)],
        lambda k,i:teal if k==3 else ivory,40)

m=Model("Coffee",tile)
plate(m,.154)
m.loft((0,0,0),[(.023,.05,.05),(.027,.066,.066),(.052,.071,.071),
                 (.14,.084,.084),(.147,.081,.081),(.145,.076,.076),(.13,.076,.076)],
       lambda k,i:[oak,cherry,cherry,ivory,ivory,ivory][k],40)
m.disc((0,0,.135),.076,.003,"9f532a",40)
m.disc((0,0,.137),.069,.001,"c57b46",40)
for k in range(4):
    r=.045-k*.011
    for s in [-1,1]:
        m.ball((s*r*.5,.031-.019*k,.1374+k*.00016),(r*.64,.012,.0012),ivory,12)
m.tube((0,-.056,.14),(0,.052,.14),.003,ivory,6,.18)
m.curve([(.075+.045*cos(a),0,.087+.041*sin(a)) for a in (pi*.66-i*pi*1.32/16 for i in range(17))],.01,cherry)
m.tube((-.184,.028,.047),(-.108,-.092,.047),.006,silver,8)
m.ball((-.093,-.105,.047),(.018,.021,.006),silver)
m.box((.094,-.093,.05),(.075,.058,.026),coffee,.004)
for s in [-1,1]:
    for t in [-1,1]:
        m.box((.094+.018*s,-.093+.014*t,.065),(.034,.025,.012),oak,.004)

m=Model("Rosti",tile)
plate(m,.211)
m.loft((0,0,0),[(.019,.13,.13),(.031,.159,.159),(.058,.16,.16),
                 (.069,.141,.141)],lambda k,i:tint(copper,.66+rng.random()),30,1,False,.052)
# Little browned strands around the golden outer crust.
for i in range(130):
    a=rng.random()*tau
    r=.12+.038*rng.random()
    x,y=r*cos(a),r*sin(a)
    m.tube((x,y,.044+.021*rng.random()),(x-.037*sin(a),y+.032*cos(a),.069),
           .0065,tint(gold,rng.uniform(.37,1.43)),4)
m.ball((.005,.016,.072),(.137,.14,.017),"ffe183",19)
for i in range(7):
    a=tau*i/7
    m.ball((.047*cos(a),.051*sin(a),.084),(.071,.062,.014),ivory,11)
m.ball((.02,0,.094),(.05,.049,.037),"ff9707",26)
for i in range(3):
    x,y=.096-.048*i,.096+.02*i
    m.ball((x,y,.083),(.028,.026,.025),scarlet)
    m.bead((x,y,.105),(.012,.013,.007),jade)
for i in range(29):
    a=tau*rng.random()
    r=rng.uniform(.068,.115)
    m.box((r*cos(a),r*sin(a),.1),(.012,.006,.004),pine if i%4 else jade)
for s in [-1,1]:
    m.tube((s*.236,-.134,.008),(s*.236,.105,.009),.0088,silver,10,.61)
for i in range(4):
    x=-.236+.008*(i-1.5)
    m.tube((-.236,.067,.008),(x,.138,.012),.0028,silver,6,.44)
m.box((.226,.091,.009),(.024,.141,.007),silver,.003)


# A cedar rotenburo and its regular guests.
m=Model('Bath')
m.disc((0,0,.33),2.62,.68,oak,36)
for i in range(32):
    a=tau*i/32
    x,y=2.57*cos(a),2.57*sin(a)
    z=.68+rng.random()*.13
    m.loft((x,y,z),[(-.73,.33,.36),(-.06,.471,.446),(.19,.348,.384),(.23,.201,.211)],
           tint(slate,rng.uniform(.52,1.38)),7,1,False,.102)
    if i%3:
        m.bead((x,y,z+.213),(.351,.373,.102),snow)
for i in range(24):
    a=.12+2.89*i/23
    x,y=3.65*cos(a),3.5*sin(a)
    h=2.52+rng.random()*.65
    m.tube((x,y,0),(x,y,h),.167,tint(wood,.72+.49*rng.random()),9)
    for k in range(6):
        m.disc((x,y,k*.47+.07),.179,.05,grain,8)
    m.bead((x,y,h),(.187,.19,.109),snow)
for r in [-1,1]:
    x=r*2.11
    m.box((x,1.4,1.35),(.23,.24,2.72),pine)
    m.box((x,1.4,2.74),(.49,.42,.168),oak)
    m.box((x,1.4,2.21),(.424,.424,.56),gold,.081)
    for j in range(6):
        m.box((x,1.4,2.21+.11*(j-2.5)),(.441,.434,.03),rust)
    m.bead((x,1.4,2.86),(.37,.36,.19),snow)
m.tube((-1.83,.89,.48),(-1.83,.89,1.836),.142,pine)
m.tube((-1.83,.91,1.75),(-1.64,.18,1.58),.167,jade)
m.tube((-1.64,.18,1.58),(-1.56,-.13,.63),.108,sky,9,.6)
m.disc((0,0,.713),2.5,.054,"5dc3bb",48)
m.disc((0,0,.742),2.24,.012,"42b2ac",43)
m.disc((0,0,.75),2.01,.008,"39a6a4",41)
m.hoop((-1.56,-.13,.765),.321,.02,tealight)
for i in range(12):
    a=tau*rng.random()
    m.bead((-1.56+cos(a)*.11,-.13+sin(a)*.16,.766),(.086,.086,rng.uniform(.04,.19)),snow)

m=Model("Macaque")
fur="886251"
m.ball((0,.08,.15),(.52,.438,.58),tint(fur,.68),16)
m.ball((0,-.08,.63),(.435,.41,.413),fur,22)
for i in range(14):
    a=tau*i/14
    m.bead((.317*cos(a),-.232,.64+.322*sin(a)),(.135,.138,.181),tint("be926a",rng.uniform(.79,1.28)),8)
m.ball((0,-.409,.61),(.3,.13,.284),rose,18)
m.ball((0,-.491,.53),(.214,.106,.145),"d55d5c")
for r in [-1,1]:
    m.ball((r*.407,-.14,.686),(.102,.071,.131),rose)
    m.ball((r*.348,-.375,.167),(.149,.169,.13),fur)
    m.curve([(r*.134+.064*cos(a),-.547,.692-.023*sin(a))
             for a in (pi*i/6 for i in range(7))],.013,coffee)
    m.bead((r*.042,-.59,.565),(.018,.009,.012),coffee)
m.curve([(.104*cos(a),-.587,.51-.029*sin(a))
         for a in (pi*i/8 for i in range(9))],.008,oak)
for i in range(3):
    m.box((.027*(i%2),-.057,1.032+.051*i),(.51,.384,.084),snow,.039)
    m.box((-.149,-.25,1.032+.051*i),(.063,.005,.059),teal)

m=Model("Yuzu")
m.ball((0,0,.022),(.119,.118,.101),gold)
m.ball((.038,0,.12),(.07,.027,.018),jade)

m=Model("Duck",tile)
m.ball((0,0,.28),(.454,.548,.306),gold,16)
m.ball((0,-.286,.654),(.322,.33,.335),lemon,16)
m.ball((0,.404,.381),(.183,.258,.169),lemon)
m.ball((0,-.594,.564),(.209,.188,.064),orange)
for s in [-1,1]:
    m.ball((.38*s,0,.313),(.101,.315,.191),lemon)
    m.ball((.191*s,-.527,.723),(.043,.043,.06),ink)
    m.bead((.2*s,-.56,.743),(.013,.014,.016),ivory)


# Bernie's off-duty hut. The ears, blaze, bib and barrel read even
# from the chase camera. The tail and toy have separate pivots.
m=Model("Kennel")
cabin(m,3.4,1.7,cherry)
m.box((0,-.292,.602),(1.45,.075,.987),coffee,.036)
m.wheel((0,-.29,1.04),.727,.082,coffee,22)
m.box((0,-.342,1.906),(1.818,.13,.365),jade,.06)
lettering(m,"BERNIE",0,-.411,1.905,1.24,.227,ivory)
for r in [-1,1]:
    m.wheel((r*1.147,-.317,.908),.218,.083,ivory)
    for i in range(3):
        m.bead((r*1.147+.179*(i-1),-.366,1.139+.076*(i%2)),(.073,.041,.104),ivory)

m=Model("Bernie")
tan="a45020"
black="321e21"
m.ball((0,.09,.58),(.331,.647,.399),tan,18)
m.ball((0,-.32,.609),(.343,.414,.398),ivory,18)
m.ball((0,-.593,.667),(.311,.188,.28),ivory)
for s in [-1,1]:
    for y in [.42,-.3]:
        x=.196*s
        m.ball((x,y,.383),(.177,.185,.308),tan if y>0 else ivory)
        m.tube((x,y,.478),(x,y-.021,.094),.128,ivory,10,.73)
        m.ball((x,y-.08,.095),(.128,.169,.1),ivory)
        for i in range(3):
            m.bead((x+.072*(i-1),y-.198,.064),(.046,.055,.05),cream)
m.ball((0,-.491,.986),(.383,.316,.341),tan,20)
for s in [-1,1]:
    m.ball((s*.323,-.521,.955),(.149,.235,.286),black,15)
    m.ball((s*.139,-.728,1.033),(.137,.084,.151),black)
    m.ball((s*.138,-.81,1.044),(.056,.026,.061),ink)
    m.bead((s*.137+.013,-.837,1.058),(.017,.01,.02),snow)
    m.ball((s*.149,-.789,1.15),(.069,.025,.026),copper)
m.ball((0,-.726,1.126),(.084,.122,.187),ivory)
m.ball((0,-.841,.834),(.157,.079,.094),ink)
m.ball((0,-.91,.803),(.073,.039,.103),pink)
for s in [-1,1]:
    m.ball((s*.09,-.806,.926),(.121,.13,.111),ivory)
m.ball((0,-.906,.998),(.101,.068,.071),ink)
m.disc((0,-.455,.724),.342,.103,cherry,18)
m.tube((-.196,-.749,.551),(.196,-.749,.551),.123,wood,14)
for i in [-1,1]:
    m.tube((.136*i,-.749,.551),(.17*i,-.749,.551),.131,slate,14)
m.box((0,-.872,.554),(.177,.015,.144),cherry,.012)
for w,h in [(.126,.041),(.04,.123)]:
    m.box((0,-.883,.554),(w,.013,h),snow,.003)

m=Model("Tail")
m.tube((0,0,0),(0,.286,.225),.088,tan,10,1.28)
m.ball((0,.277,.218),(.103,.114,.143),tan)
m.tube((0,.27,.22),(0,.38,.465),.116,ivory,10,.51)
m.ball((0,.379,.462),(.056,.058,.063),ivory)

m=Model("Tennis")
m.ball((0,0,0),(.098,.098,.098),"c0dc1f",14)
m.path([(.1*sin(a),-.1*cos(a)*cos(.6*sin(a)),.1*cos(a)*sin(.6*sin(a))) for a in
       (tau*i/24 for i in range(25))],.005,snow,5)
m=Model("Biscuit")
m.box((0,0,0),(.252,.064,.071),grain,.028)
for s in [-1,1]:
    for t in [-1,1]:
        m.bead((s*.128,0,t*.032),(.051,.038,.044),grain)


# Split observatory dome and a brass equatorial telescope.
m=Model("Dome",tile)
m.disc((0,0,1.16),2.3,2.56,ivory,32)
for z,r,h,c in [(0,2.4,.46,slate),(1.84,2.36,.14,teal),
                (2.19,2.51,.19,navy),(2.38,2.46,.2,teal)]:
    m.disc((0,0,z),r,h,c,32)
for i in range(9):
    a=tau*i/9
    x,y=2.24*cos(a),2.24*sin(a)
    m.ball((x,y,1.184),(.354,.285,.566),pine,12,.56)
    m.ball((x*1.028,y*1.028,1.184),(.255,.237,.431),sunlit,10,.64)
m.loft((0,0,2.43),[(2.18*sin(a),2.37*cos(a),2.37*cos(a))
           for a in (pi*.499*i/14 for i in range(15))],
           lambda k,i:navy if i in (22,23,24,25) else tint(teal,.85+(i%3)*.12),32,smooth=False)
for r in [-1,1]:
    m.path([(r*.843*cos(a),-2.27*cos(a),2.48+2.17*sin(a))
            for a in (pi*.47*i/13 for i in range(14))],.062,gold)
for i in range(8):
    a=1.28*i/8
    m.box((0,-2.399*cos(a),2.47+2.18*sin(a)),(1.45*cos(a),.22,.37),navy)
m=Model("Scope",brass)
for a,b,r,c in [(0,2.6,.36,navy),(.86,1.84,.401,copper),
                (1.862,2.11,.418,gold),(2.48,2.8,.48,teal),(2.773,2.867,.49,gold),
                (2.867,2.87,.409,"1158a4")]:
    m.tube((0,-a,0),(0,-b,0),r,c,32)
m.ball((.141,-2.874,.169),(.127,.014,.07),sky)
m.tube((.28,-1.48,.346),(.28,-2.22,.346),.094,gold,12)

m=Model("Saturn")
bands=["c08451","eeb26c","ffe6b3","d99961","ffe9bf","b76c42","d49869","eab87b"]
m.loft((0,0,0),[(.915*sin(a),cos(a),cos(a))
                 for a in (pi*(i/58-.5)*.996 for i in range(59))],
       lambda k,i:bands[int(.46*k+1.6*sin(k*.397))%len(bands)],42)
for r1,r2,c in [(1.1,1.266,"806274"),(1.27,1.765,cream),(1.77,1.823,copper),
                 (1.892,2.091,grain),(2.11,2.18,sunlit)]:
    # Annular face, visible from both sides.
    for i in range(72):
        a,b=tau*i/72,tau*(i+1)/72
        m.rings([[(r*cos(h),r*sin(h),z) for r,z in [(r1,-.008),(r1,.008),(r2,.008),(r2,-.008)]]
                 for h in (a,b)],c,False)
m=Model("Moon")
m.ball((0,0,0),(1,1,1),ivory,40)
for i in range(38):
    a,b=rng.random()*tau,rng.uniform(-.92,.92)
    r=sqrt(1-b*b)
    size=rng.uniform(.028,.174)
    p=Vector((r*cos(a),r*sin(a),b))
    m.tube(p*.962,p*1.002,size,tint(mist,rng.uniform(.6,1.29)),14,.99)
    m.tube(p*1.002,p*1.005,size*.78,slate if i%4==2 else silver,15)


# Chiselled surfaces scatter short blue and white facets.
def crystal(k,i):
    return ["42b4db","c9ecff","66d4ea","8ee9ff","4facdd","bafeff"][(i+2*k)%6]

m=Model("Turntable",tile)
for z,r,h,c in [(0,1.52,.16,pine),(.266,1.28,.422,teal),(.466,1.428,.059,gold),(.56,1.526,.158,navy)]:
    m.disc((0,0,z),r,h,c,28)
for i in range(19):
    a=i*tau/19
    m.bead((1.28*cos(a),1.28*sin(a),.257),(.061,.067,.065),sunlit)
m=Model("Block",frost)
m.loft((0,0,0),[(0,1.26,.87),(.19,1.366,.946),(2.01,1.22,.932),(2.49,.92,.794)],
       crystal,12,.55,False,.09)

m=Model("Swan",frost)
m.loft((0,0,0),[(0,.72,.43),(.23,1.17,.482),(.62,1.37,.603),
               (.87,1.08,.464),(1.014,.58,.29)],crystal,16,.9,False)
m.curve([(-.73,0,.479),(-1.07,0,.883),(-1.1,0,1.23),(-.742,0,1.727),
        (-.694,0,1.982),(-.82,0,2.164),(-1.068,0,2.241)],.176,crystal,10)
m.ball((-1.139,0,2.202),(.285,.175,.168),tealight)
m.tube((-1.31,0,2.18),(-1.629,0,1.96),.111,"3380bd",7,.16)
for s in [-1,1]:
    m.bead((-1.212,.161*s,2.22),(.042,.028,.04),navy)
    for i in range(7):
        x=-.612+i*.217
        m.tube((x,.31*s,.616),(x+.397+i*.073,s*(.897+.126*i),1.26+.206*i),
               .209,crystal,6,.066)

m=Model("Dragon",frost)
m.loft((0,0,0),[(0,.724,.37),(.38,.785,.627),(.879,.557,.474),
                 (1.321,.32,.33),(1.958,.315,.292)],crystal,12,.8,False,.08)
m.loft((-.305,0,2),[(-.2,.671,.29),(.117,.73,.376),(.432,.38,.336)],
       crystal,8,.69,False)
m.tube((.406,.118,.28),(1.306,.182,.116),.271,sky,9,.539)
m.tube((1.27,.18,.118),(1.653,.312,.65),.157,sky,8,.04)
for i in range(7):
    z=i*.248+.51
    m.tube((.58-.058*i,.01,z),(1.06-.073*i,-.03,z+.403),.17,tealight,5,.07)
for s in [-1,1]:
    m.bead((-.44,.351*s,2.17),(.091,.052,.092),ink)
    m.tube((-.038,.204*s,2.265),(.356,.418*s,2.79),.138,tealight,6,.05)
    m.tube((-.81,.198*s,1.94),(-.8,.241*s,1.6),.083,snow,6,.05)
    for i in range(5):
        m.tube((.189,.164*s,1.156),(.535+.224*i,s*(1.27-.106*i),2.37-.31*i),.171,crystal,5,.04)
    m.bead((-.306,s*.385,.125),(.47,.265,.176),sky)


m=Model("Post")
cabin(m,4.31,2.702,teal)
entrance(m,.806,cherry)
windows(m,-.951,-.317,1.323,.979,.827,jade)
m.box((0,-.42,2.776),(3.23,.198,.54),cherry,.035)
lettering(m,"AIR MAIL",0,-.53,2.797,2.479,.312,ivory)
for s in [-1,1]:
    for j in range(3):
        m.box((s*(1.73-.073*j),-.303,2.64+j*.094),(.33,.044,.048),gold)
m.box((-.093,-1.178,.794),(.143,.153,1.199),oak)
m.box((-.085,-1.178,1.313),(.741,.416,.562),cherry,.107)
m.box((-.081,-1.392,1.393),(.506,.051,.087),ink,.02)
m.box((-.107,-1.406,1.351),(.534,.087,.037),gold)
m.box((.366,-1.167,1.662),(.033,.034,.705),navy)
m.box((.495,-1.167,1.91),(.26,.04,.21),cherry)
m=Model("Plane")
for s in [-1,1]:
    a,b,c,d=(0,-.76,0),(0,.56,-.236),(.151*s,.68,.15),(.721*s,.64,.181)
    for tri in [(a,b,c),(a,c,d)]:
        m.rings([tri,[(x,y,z+.009) for x,y,z in tri]],snow if s>0 else ivory,False)
    m.tube(a,d,.021,cherry,5)
    m.tube(a,c,.012,blue,5)
    m.tube(c,d,.013,navy,6)


# Visitors are authored looking uphill. Separate parts pivot on the
# joint and are shared between every instance on screen.
def skis(m,half,front,back,z,c):
    for side in [-1,1]:
        x=half*side
        m.box((x,(back-front)*.5,z),(.238,front+back,.084),c,.024)
        m.box((x,(back-front)*.5,z-.044),(.24,front+back,.022),navy)
        for d,s in [(front,-1),(back,1)]:
            m.rings([[(x+u*.119,y,zz+.031*v) for u,v in
                      [(1,-1),(-1,-1),(-1,1),(1,1)][::(-s)]]
                     for y,zz in [(d*s,z),((d+.17)*s,z+.034),((d+.32)*s,z+.16)]],
                    c,False)
        for y in [-.52,.61]:
            m.box((x,y,z+.179),(.125,.143,.299),slate)


m=Model("Sofa")
skis(m,.831,1.05,.892,.074,orange)
m.box((0,0,.412),(2.536,1.43,.231),coffee,.093)
m.box((0,.512,1.093),(2.563,.367,1.375),rust,.128)
for i in range(3):
    x=(i-1)*.808
    m.ball((x,-.042,.693),(.404,.63,.205),cherry,14,.48)
    m.ball((x,.321,1.303),(.409,.194,.55),cherry,14,.43)
    for r in [-1,1]:
        for t in [-1,1]:
            m.bead((x+.159*r,.129,1.282+t*.243),(.044,.021,.044),gold)
for s in [-1,1]:
    m.ball((s*1.223,-.035,.964),(.22,.753,.445),cherry,16,.52)
    m.wheel((s*1.227,-.785,1.226),.184,.062,copper)
    m.wheel((s*1.227,-.821,1.226),.146,.018,gold)
# The passenger is wrapped in white fur with a blueberry face.
m.ball((-.168,-.08,1.414),(.638,.509,.759),ivory,18)
for i in range(10):
    a=pi*i/9
    x=-.18+.515*cos(a)
    m.tube((x,-.43,1.43),(x+.12*cos(a),-.53,1.09-.16*sin(a)),.153,snow,8,.05)
m.ball((-.168,-.107,2.179),(.686,.558,.632),snow,18)
m.ball((-.168,-.566,2.107),(.51,.232,.435),"465781",16)
m.ball((-.168,-.782,2.038),(.181,.062,.089),navy,10)
m.curve([(-.16+.11*cos(a),-.779,1.928-.043*sin(a)) for a in (pi*i/7 for i in range(8))],.019,ivory)
m.box((-.167,-.816,2.26),(.859,.118,.224),gold,.054)
for s in [-1,1]:
    x=-.17+s*.529
    m.curve([(x,-.046,2.36),(x+.236*s,-.094,2.651),
             (x+.203*s,-.236,2.914)],.126,grain)
    m.tube((x+.2*s,-.214,2.864),(x+.118*s,-.273,3.093),.127,ivory,9,.01)
    m.ball((-.17+.235*s,-.86,2.241),(.218,.091,.166),navy)
    m.tube((-.201+.24*s,-.955,2.166),(-.11+.24*s,-.952,2.303),.022,sky)
    m.ball((x,-.283,1.512),(.262,.461,.271),snow)
    m.ball((x,-.618,1.501),(.187,.232,.216),slate)
    x=-.11+.33*s
    m.ball((x,-.62,.992),(.226,.485,.238),ivory)
    m.ball((x,-.998,.842),(.23,.139,.315),navy)
    for i in range(4):
        m.bead((x+.115*(i-1.5),-1.123,1.012),(.051,.054,.083),slate)
m.disc((.397,-.677,1.751),.119,.29,gold)
m.disc((.397,-.677,1.897),.138,.047,ivory)

m=Model('Penguin')
m.ball((0,0,.32),(.384,.655,.357),navy,16)
m.ball((0,-.152,.198),(.32,.636,.188),snow,16)
m.ball((0,-.442,.634),(.37,.341,.331),navy,16)
for s in [-1,1]:
    m.ball((s*.134,-.712,.634),(.183,.09,.212),ivory)
    m.ball((s*.139,-.804,.664),(.037,.019,.049),ink)
    m.ball((s*.148,.573,.174),(.133,.265,.081),orange)
    m.tube((s*.266,-.237,.432),(s*.741,.202,.225),.129,navy,12,.281)
m.ball((0,-.808,.544),(.147,.132,.068),gold)
m.box((0,-.813,.534),(.24,.211,.012),rust)
m.disc((0,-.432,.859),.28,.123,cherry,16)
m.ball((0,-.432,.945),(.241,.242,.214),teal)
m.ball((.038,-.42,1.159),(.083,.087,.079),snow)

m=Model("Fox")
m.ball((0,0,.618),(.276,.576,.273),orange,17)
m.ball((0,-.388,.642),(.254,.341,.34),ivory,13)
m.ball((0,-.489,.985),(.353,.373,.284),orange,17)
m.tube((0,-.671,.991),(0,-1.009,.896),.193,ivory,11,.37)
m.ball((0,-1.018,.902),(.077,.071,.057),ink)
m.disc((0,-.39,.793),.282,.096,pine,15)
m.tube((.108,-.205,.789),(.493,.433,.673),.088,teal,5,.65)
for s in [-1,1]:
    m.tube((.207*s,-.422,1.14),(.319*s,-.383,1.512),.154,orange,7,.04)
    m.tube((s*.217,-.534,1.142),(s*.309,-.42,1.462),.081,ink,7,.039)
    m.tube((s*.135,-.62,.84),(s*.448,-.481,.89),.161,ivory,7,.053)
    m.ball((.193*s,-.766,1.043),(.043,.035,.059),ink)
    m.bead((.186*s,-.791,1.068),(.015,.015,.013),snow)
m=Model("Paw")
m.tube((0,0,0),(0,.086,-.264),.102,orange,8,.62)
m.tube((0,.086,-.257),(0,0,-.553),.073,coffee,9,.63)
m.ball((0,-.054,-.553),(.076,.137,.051),coffee,10)
m=Model("Brush")
m.path([(0,0,0),(0,.376,.08),(0,.67,.219),(0,.83,.448)],.146,orange,10)
m.tube((0,.737,.316),(0,.951,.675),.157,ivory,10,.49)
m.ball((0,.941,.656),(.086,.08,.112),ivory)

m=Model("Ibex")
m.ball((0,.12,.654),(.339,.573,.336),grain,17)
m.tube((0,-.276,.712),(0,-.527,1.284),.283,grain,12,.77)
m.ball((0,-.58,1.244),(.282,.345,.277),grain)
m.tube((0,-.677,1.224),(0,-.969,1.049),.201,oak,14,.61)
m.ball((0,-.984,1.073),(.132,.091,.092),coffee)
m.tube((0,-.884,.981),(0,-.822,.714),.109,ivory,8,.059)
for s in [-1,1]:
    for t in [-1,1]:
        x=.226*s
        m.tube((x,t*.231+.095,.635),(x,t*.431,.25),.115,grain,8,.61)
        m.tube((x,t*.42,.281),(x,t*.462,.103),.077,coffee,8,.57)
        m.ball((x,t*.464,.077),(.087,.119,.087),ink,9)
    for i in range(13):
        def horn(t):
            return (s*(.154+.373*t),-.27-.19*cos(t*pi),1.411+.738*sin(t*pi*.663))
        m.tube(horn(i/13),horn((i+1)/13),.116*(1-i/13)**.71,ivory if i%3==2 else coffee,8,.88)
    m.tube((s*.261,-.53,1.311),(s*.467,-.342,1.336),.086,grain,7,.17)
    m.ball((s*.179,-.851,1.316),(.135,.095,.108),gold)
    m.ball((s*.179,-.883,1.313),(.114,.102,.082),pine)
    x=s*.222
    m.tube((x,-.281,.988),(x,.713,.988),.169,cherry,14)
    m.tube((x,-.41,.988),(x,-.255,.988),.046,silver,12,3.68)
    m.tube((x,.542,.988),(x,.651,.988),.172,ivory,12)
    m.tube((x,.701,.988),(x,.908,.988),.113,slate,11,1.37)
m=Model("Flame")
m.tube((0,0,0),(0,.917,0),.154,orange,11,.04)
m.tube((0,.018,0),(0,.547,0),.172,lemon,11,.026)

m=Model("Fan")
m.ball((0,0,.465),(.65,.611,.64),snow)
m.ball((0,0,1.147),(.504,.49,.511),snow)
m.ball((0,0,1.796),(.428,.426,.413),snow)
m.tube((0,-.395,1.811),(0,-.758,1.856),.07,orange,8,.06)
for s in [-1,1]:
    m.ball((s*.132,-.39,1.939),(.045,.039,.048),ink,8)
for i in range(7):
    x=.192*cos(i*pi/6)
    m.bead((x,-.362,1.703-.081*sin(i*pi/6)),(.024,.024,.026),coffee)
for i in range(3):
    m.bead((0,-.52+abs(i-1)*.109,1.129+.182*(i-1)),(.043,.04,.043),ink)
m.disc((0,0,2.133),.48,.071,ink)
m.disc((0,0,2.313),.354,.382,navy)
m.disc((0,0,2.249),.356,.117,orange)
m.disc((0,0,1.498),.388,.15,teal)
m.box((-.262,-.41,1.236),(.206,.085,.585),teal,.035)
for i in range(3):
    m.box((-.262,-.456,1.001+i*.058),(.203,.018,.032),gold)
m=Model("Mitten")
m.tube((0,0,0),(0,0,1),.042,oak)
m.disc((0,0,.958),.131,.124,cream)
m.ball((0,0,1.157),(.161,.133,.209),cherry,11)
m.ball((-.141,-.042,1.106),(.087,.079,.118),cherry,10)


# A narrow gauge train crosses the player on a trestle. Axles have
# their own mesh so the rod and spokes stay the same phase on both sides.
m=Model("Engine",tile)
m.box((0,0,1.04),(6.52,2.31,.29),navy,.074)
m.box((0,0,1.23),(6.42,2.35,.134),gold,.038)
m.box((-1.792,0,1.973),(2.29,2.187,1.431),cherry,.08)
for r in [-1,1]:
    m.box((-1.807,r*1.103,2.813),(1.83,.042,1.117),sunlit)
    for x in [-2.855,-1.822,-.862]:
        m.box((x,r*1.106,2.808),(.132,.131,1.6),cherry)
    m.box((-1.77,r*1.113,1.795),(1.016,.044,.58),gold)
m.box((-1.74,0,3.476),(2.713,2.638,.28),pine,.126)
m.box((-1.74,0,3.637),(2.66,2.587,.137),snow,.067)
m.tube((-.845,0,2.04),(2.938,0,2.04),.862,teal,22)
for i in range(5):
    x=-.56+.805*i
    m.tube((x,0,2.04),(x+.117,0,2.04),.89,gold,22)
m.tube((2.99,0,2.04),(3.082,0,2.04),.841,navy,23)
m.tube((3.071,0,2.04),(3.112,0,2.04),.581,lemon,23)
m.ball((.54,0,2.927),(.381,.398,.483),gold)
m.disc((2.08,0,3.327),.318,1.256,navy)
m.disc((2.08,0,3.888),.36,.466,ink,16,1.77)
m.disc((2.08,0,4.112),.671,.123,cherry)
for i in range(9):
    y=(i-4)*.25
    m.tube((3.27,y,1.116),(3.75,y,.2),.067,cherry,6)
m.box((3.709,0,.19),(.149,2.418,.185),cherry)
m=Model("Carriage")
m.box((0,0,1.779),(6.456,2.25,1.43),cherry,.08)
m.box((0,0,2.753),(6.37,2.203,1.109),sunlit)
m.box((0,0,3.46),(6.707,2.564,.408),pine,.187)
m.box((0,0,3.706),(6.659,2.507,.17),snow,.081)
for i in range(7):
    m.box((1.041*(i-3),0,2.722),(.197,2.297,1.24),grain)
for h in [1.32,2.16]:
    m.box((0,0,h),(6.481,2.376,.086),gold)
for s in [-1,1]:
    for t in [-1,1]:
        m.wheel((s*2.121,t*1.09,.742),.7,.212,navy,18)
        m.wheel((s*2.121,t*1.171,.742),.376,.132,gold,16)
m=Model('Wheel',brass)
m.wheel((0,0,0),.647,.157,navy)
m.wheel((0,-.074,0),.524,.092,cherry)
m.wheel((0,-.132,0),.164,.126,gold)
for i in range(11):
    a=tau*i/11
    m.tube((0,-.119,0),(.613*sin(a),-.119,.613*cos(a)),.034,copper,5)
m=Model('Trestle')
m.box((0,0,-.39),(14.038,3.66,.602),rust)
for s in [-1,1]:
    m.box((0,1.108*s,.046),(14.04,.162,.092),silver)
    m.box((0,1.702*s,-1.477),(14.049,.24,.133),navy)
    for i in range(8):
        x=-7+i*1.75
        m.plank((x,1.7*s,-.517),(x+.88,1.7*s,-1.51),.144,.128,rust)
        m.plank((x+.88,1.7*s,-1.51),(x+1.75,1.7*s,-.517),.144,.128,rust)
    m.box((0,1.777*s,-.054),(14,.172,.166),snow,.056)
m=Model('Pier')
m.loft((0,0,0),[(-32,2.4,2.643),(-2.4,1.06,1.613),(-2.368,1.421,1.923),
                 (-.74,2.195,2.031),(-.49,2.32,2.114)],slate,8,.441,False)
m=Model('Balloon')
def canopy(i,j):
    if i in (0,8):
        return navy
    if i in (1,5):
        return ivory
    return [cherry,orange,gold,teal,blue,cherry][(j//4)%6] if i!=6 else ivory if j%4==0 else cherry

m.loft((0,0,0),[(2.96,.832,.832),(3.239,1.082,1.082),(3.626,1.286,1.286),
                 (5.88,2.873,2.873),(7.479,3.74,3.74),(8.24,3.87,3.87),(8.91,3.79,3.79),
                 (10.365,3.049,3.049),(11.339,1.651,1.651),(11.602,.511,.511)],
                 canopy,36)
for j in range(12):
    a=tau*j/12
    def cord(d,h):
        return (d*cos(a),d*sin(a),h)
    m.path([cord(d,h) for d,h in [(.761,.98),(.84,2.98),(1.312,3.62),(2.884,5.86),
               (3.753,7.47),(3.89,8.232),(3.8,8.917),(3.073,10.37),(1.689,11.35),(.524,11.61)]],.026,rust,4)
m.box((0,0,.509),(1.38,1.389,1.018),wood,.087)
for z in [.126,.829,1.024]:
    m.box((0,0,z),(1.46,1.448,.101),grain,.033)
m.disc((0,0,1.822),.412,.408,navy)
m.disc((0,0,2.386),.179,.718,lemon,11,.492)

# Longitudinal profiles: each ring carries the height of the spine.
def fish(part,profile,paint,n=20):
    part.rings([[(x,w*cos(tau*i/n),z+h*sin(tau*i/n)) for i in range(n)]
                for x,w,h,z in profile],paint)


m=Model('Whale',tile)
deep,azure='144671','3092b9'
def skin(k,i):
    if i<12:
        return deep if i<2 or i>=10 else "1b6186"
    if i<14 or i>=22:
        return azure
    return "f0f9ec" if i%2 else "bddce2"

fish(m,[(-7,.125,.37,1.8),(-6,.57,.55,1.14),(-4.1,.72,.96,.25),
        (-2,1.54,1.88,-.38),(1.1,2.37,2.568,-.14),(3.7,2.39,2.57,0),
        (5.8,2.1,2.17,.19),(7.1,1.43,1.51,.16),(7.82,.47,.74,.146),
        (7.86,.07,.13,.21)],skin,24)
for s in [-1,1]:
    m.ball((4.98,2.238*s,.318),(.326,.144,.35),navy)
    m.bead((5.083,2.355*s,.406),(.1,.068,.12),snow)
    m.path([(5.33,2.13*s,-.322),(5.58,2.034*s,-.62),(6.152,1.768*s,-.682),
            (7.054,1.387*s,-.354),(7.796,.419*s,-.092),(7.883,0,.097)],.056,navy)
    m.loft((2.63,1.64*s,-1.037),[(-1.839,.068,.076,3.771*s),(-1.696,.67,.53,3.118*s),
           (-1.29,1.142,.851,2.21*s),(-.553,1.236,.854,1.28*s),(.491,.541,.71,.08*s)],
           lambda k,i: mist if k==0 else azure,12)
    for j in range(9):
        m.bead((rng.uniform(1.45,3.75),2.37*s,rng.uniform(-.52,.75)),
               (rng.uniform(.047,.118),.045,.091),sky,6)
m.loft((-2.6,0,0),[(.22,1,.51),(1.493,1.27,.341),(2.367,.31,.091)],azure)
for i in range(11):
    m.bead((6.768,.273*(i-5),1.795-.237*abs(i-5)**1.14),(.097,.12,.146),azure)
m=Model('Fluke',tile)
for s in [-1,1]:
    m.loft((0,0,0),[(-.332,.43,.52),(-.052,1.13,1.504,s),
           (.268,1.01,1.267,2.056*s),(.773,.63,.711,3.03*s),(1.488,.054,.14,3.734*s)],azure)


# Koinobori with overlapping scales, paper streamers and an articulated tail.
m=Model('Koi',silk)
fish(m,[(-2.43,.298,.498,0),(-1.46,.52,.79,.065),(.85,.607,1.14,0),
        (1.64,.624,1.176,0),(2.313,.496,.832,0),(2.506,.441,.71,.035)],
        lambda k,i: [cherry,scarlet,cherry,ivory,gold][k],18)
for s in [-1,1]:
    for row in range(3):
        for col in range(6):
            x=-1.92+col*.432+row%2*.219
            y=.485+.051*x
            z=(row-1)*(.5+.068*x)
            m.bead((x,(y+(.12 if row==1 else .024))*s,z),(.283,.051,.248),
                   [gold,orange,ivory][row],8)
            m.bead((x+.049,(y+(.149 if row==1 else .054))*s,z),(.226,.049,.19),
                   [cherry,cherry,orange][row],8)
    for w,c,dy in [(.392,ivory,.587),(.3,navy,.648),(.085,snow,.711)]:
        m.ball((1.346,dy*s,.18), (w,.088,w),c)
    m.loft((0,0,0),[(-1.127,.614,.06,1.21*s),(-.487,.764,.15,.838*s),
                      (-.23,.481,.11,.535*s)],gold,11)
m.loft((0,0,0),[(.615,1.514,.089),(1.254,1.193,.047),(1.42,.592,.027)],cherry,10)
for s in [-1,1]:
    m.tube((2.52,0,s*.68),(3.802,0,0),.033,ivory,6)
m=Model('Streamers',silk)
for s in [-1,1]:
    m.loft((0,0,0),[(s*.012,.333,.18),(s*.33,.73,.17),(s*.952,.32,.12),
                      (s*1.19,.157,.08)][::s],cherry)
    m.path([(-.273,0,.53*s),(-1.209,0,.738*s),(-2.013,0,.644*s),(-2.88,0,1.09*s)],.085,lemon)


# The old clock mill. Door, clock hands and sails have independent pivots.
m=Model('Mill')
m.loft((0,0,0),[(-4,3.44,3.44),(.8,3.14,3.14),(8.31,2.617,2.617)],cream,10,.69,False)
for z in [.48,6.073,8.03]:
    m.disc((0,0,z),3.281,.366,oak,10)
for s in [-1,1]:
    windows(m,s*1.49,-2.992,1.684,.661,1.241,teal)
slats(m,0,-2.375,8.786,6.11,5.31,13)
m.box((0,0,8.42),(5.764,5.043,4.734),wood)
m.wheel((0,-2.62,8.11),1.574,.35,navy,32)
m.wheel((0,-2.8,8.11),1.465,.17,gold,32)
m.wheel((0,-2.904,8.11),1.354,.15,cream,32)
for i in range(12):
    a=tau*i/12
    m.tube((sin(a),-2.992,8.11+cos(a)),(1.258*sin(a),-2.992,8.11+1.258*cos(a)),.054,navy,7)
m.box((0,-2.6,10.518),(1.49,.352,1.632),coffee,.117)
m.wheel((0,-2.65,11.244),.728,.189,coffee)
m.box((0,-3.03,9.841),(1.67,1.198,.14),copper,.04)
for s in [-1,1]:
    m.box((s*1.148,-2.561,10.578),(.735,.204,1.595),cherry)
    m.box((s*1.148,-2.675,10.578),(.541,.072,1.309),rust)
roof(m,0,0,10.672,7.54,6.473,2.897,teal)
m=Model("Hand",brass)
m.wheel((0,0,0),.162,.107,cherry)
m.plank((0,0,-.236),(0,0,1.082),.125,.151,navy)
m=Model('Sails')
m.wheel((0,0,0),.514,.743,oak)
m.wheel((0,-.426,0),.429,.267,gold)
for s in [-1,1]:
    m.box((0,0,2.324*s),(.146,.24,4.653),oak)
    m.box((.512*s,0,2.892*s),(1.094,.121,3.504),ivory)
    m.box((1.024*s,0,2.892*s),(.12,.217,3.564),cherry)
    m.box((2.324*s,0,0),(4.653,.24,.146),oak)
    m.box((2.892*s,0,-.512*s),(3.504,.121,1.094),ivory)
    m.box((2.892*s,0,-1.024*s),(3.564,.217,.12),cherry)
    for k in range(6):
        h=1.154+k*.694
        m.box((.511*s,-.09,h*s),(1.028,.083,.088),cherry)
        m.box((h*s,-.09,-.511*s),(.088,.083,1.028),cherry)
m=Model('Cuckoo')
m.ball((0,0,.477),(.52,.516,.59),cherry)
m.ball((0,-.231,1.076),(.477,.452,.427),lemon)
m.tube((0,-.608,1.048),(0,-1.103,.984),.183,orange,9,.04)
for s in [-1,1]:
    m.ball((.209*s,-.631,1.215),(.086,.059,.116),ink)
    m.ball((.456*s,0,.526),(.155,.316,.398),teal)
    m.bead((.194*s,-.174,.104),(.18,.26,.112),orange)


# Lightweight duplicates for the challenges.
m=Model('Pin',tile)
m.loft((0,0,0),[(0,.31,.31),(.32,.443,.443),(.68,.474,.474),
                  (.941,.403,.403),(1.41,.207,.207),(1.524,.186,.186),(1.578,.186,.186),
                  (1.68,.212,.212),(1.81,.283,.283),(2.018,.291,.291),(2.186,.204,.204),
                  (2.253,.091,.091)],lambda k,i: cherry if k in (4,6) else ivory,14)

m=Model('ChimeGate')
for s in [-1,1]:
    m.disc((4.48*s,0,1.257),.281,10.82,oak,10)
    m.disc((4.48*s,0,.402),.32,5.46,cherry,10)
    for i in range(3):
        m.disc((4.48*s,0,1.89+i*.48),.346,.193,ivory,10)
    m.plank((4.495*s,0,4.359),(2.601*s,0,6.288),.321,.368,copper)
    m.plank((4.489*s,-.163,4.366),(2.6*s,-.163,6.288),.014,.094,gold)
    m.box((4.482*s,0,6.049),(1.032,.781,.254),oak,.043)
    m.bead((4.48*s,0,7.055),(.46,.532,.389),snow)
m.box((0,0,6.456),(10.924,.639,.374),teal,.045)
m.box((0,0,6.764),(10.82,.566,.29),snow,.126)
m.hoop((0,0,5.841),.562,.104,oak,True,12)
m=Model('Bell',brass)
m.loft((0,0,0),[(-1.937,1.039,1.039),(-1.813,1.062,1.062),(-1.644,.917,.917),
               (-1.571,.861,.861),(-1.452,.801,.801),(-.643,.697,.697),
               (-.467,.611,.611),(-.241,.35,.35),(-.192,.128,.128),(-.026,.14,.14)],
               lambda k,i: copper if k in (0,3,5) else gold,18)
m.ball((0,0,-1.969),(.308,.319,.344),oak)
m=Model('Mushroom',tile)
m.disc((0,0,-.549),.832,2.181,ivory,12,.778)
m.loft((0,0,0),[(.27,.828,.828),(.362,2.779,2.779),(.536,2.912,2.912),
                (.66,2.67,2.67),(.977,2.101,2.101),(1.161,1.275,1.275),(1.23,.467,.467)],
                lambda k,i: ivory if k<2 else scarlet,24)
for i in range(10):
    a=tau*i/10
    r=2.345 if i%2 else 1.46
    m.ball((r*sin(a),r*cos(a),.805 if i%2 else 1.104),(.31,.33,.164),ivory,9)
m.ball((0,0,1.232),(.667,.667,.101),ivory)
m=Model('Lander',brass)
m.loft((0,0,0),[(1.26,1.108,1.108),(1.61,2.31,2.31),(3.22,2.31,2.31),
                  (3.49,1.84,1.84)],lambda k,i: copper if i%2 else gold,8,.51,False)
for i in range(4):
    a=tau*(i+.5)/4
    x,y=3.74*cos(a),3.74*sin(a)
    m.disc((x,y,.081),.621,.18,slate,8)
    m.tube((.526*x,.526*y,3.221),(x,y,0),.167,silver,7)
    m.tube((.341*x,.341*y,1.516),(x*.84,y*.84,.977),.13,copper,6)
m.loft((0,0,0),[(3.38,1.481,1.481),(4.311,1.86,1.86),(5.752,1.475,1.475),
                  (6.245,.788,.788)],lambda k,i: silver if k!=1 or i>2 and i<6 else navy,8,.71,False)
m.box((0,-1.626,4.296),(1.078,.322,1.689),navy,.066)
m.disc((0,0,6.672),.066,1.288,slate)
m.tube((0,0,7.07),(0,-.374,7.691),.122,ivory,18,6.69)
m.ball((.0,-.368,7.695),(.141,.156,.141),gold)
for s in [-1,1]:
    m.wheel((.993*s,-1.416,5.09),.429,.307,navy,10)
    m.wheel((.993*s,-1.572,5.09),.307,.079,sky,10)
    m.tube((.493*s,-1.917,3.484),(.493*s,-3.024,0),.071,silver,6)
for i in range(8):
    m.box((0,-3.014+i*.138,.197+i*.43),(1.076,.146,.072),silver)
m.disc((4.4,0,2.327),.064,5.316,slate,8)
m.box((5.431,0,4.177),(2.263,.081,1.358),cherry)
m.box((5.416,-.076,4.177),(.929,.036,.301),snow)
m.box((5.416,-.076,4.177),(.301,.036,.941),snow)


# Narrow flutter flags frame the bowling lines. Secondary mushrooms
# bracket each spring cap so the player can see it beyond the backpack.
m=Model('BowlingFlag',silk)
m.disc((0,0,1.483),.071,5.568,navy,7)
m.ball((0,0,4.321),(.127,.127,.144),gold,8)
for i in range(5):
    h=4.21-i*.443
    m.plank((0,0,h-.2),(.968,0,h-.235),.056,.448,cherry if i%2 else ivory)
m=Model('Button',tile)
m.disc((0,0,.623),.237,1.62,cream,8,.64)
m.loft((0,0,0),[(.872,.424,.424),(.94,.787,.787),(1.16,.785,.785),
       (1.48,.612,.612),(1.614,.271,.271)],lambda k,i: ivory if k==0 else scarlet,12)
for i in range(6):
    a=i*tau/6
    m.bead((.661*cos(a),.661*sin(a),1.334),(.118,.12,.126),snow)
m.bead((0,0,1.612),(.263,.266,.062),snow)


# Game meshes use shared, single-material vertex palettes. Save a separate
# lit Blender catalogue; never export display transforms to the game.
for model in parts:
    model.finish()
bpy.context.view_layer.update()
out=Path.cwd()/"public/skiing/discoveries.glb"
bpy.ops.export_scene.gltf(filepath=str(out), export_vertex_color="ACTIVE",export_format="GLB",export_yup=True)
for material in (matte,tile,brass,silk,frost):
    dye=material.node_tree.nodes.new("ShaderNodeVertexColor")
    dye.layer_name="Dye"
    dye.location=(-580,310)
    material.node_tree.links.new(dye.outputs["Color"],
                                material.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
scene=bpy.context.scene
scene.name="Fall Line | Passports"
for i,m in enumerate(parts):
    span=max(m.obj.dimensions)
    m.obj.scale=(min(5,7.8/span),)*3
    m.obj.location=((i%7)*10,(i//7)*12,0)
scene.world=bpy.data.worlds.new("Sunlit sky")
scene.world.color=(.61,.74,.96)

def place(data,xyz,aim):
    obj=bpy.data.objects.new(data.name,data)
    scene.collection.objects.link(obj)
    obj.location=xyz
    obj.rotation_euler=(Vector(aim)-Vector(xyz)).to_track_quat('-Z','Y').to_euler()
    return obj

light=bpy.data.lights.new("Southern sun","SUN")
light.energy=3.28
light.angle=.094
light.color=(1,.86,.755)
place(light,(4,-4,8),(0,0,1))
fill=bpy.data.lights.new("Soft bounce","AREA")
fill.energy=350
fill.size=5
place(fill,(-4,-7,4),(0,0,2))
lens=bpy.data.cameras.new("Kettle Peak")
lens.lens=48
scene.camera=place(lens,(4.8,-12.7,4.1),(0,0,2.3))
scene.render.resolution_x=1440
scene.render.resolution_y=960
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            view=area.spaces.active
            view.shading.color_type='VERTEX'
            view.region_3d.view_perspective='CAMERA'
print(f"Built {len(parts)} meshes, {sum(len(m.verts) for m in parts):,} vertices")
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(Path.cwd()/"scripts/skiing/discoveries.blend"), compress=True)
