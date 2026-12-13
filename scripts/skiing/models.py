"""Run from repo root: blender -b --factory-startup --python scripts/skiing/models.py"""
import math
from math import cos, sin, pi, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector, Euler

bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path.cwd() / "public/skiing"
rng = Random(7361)


def surface(name, roughness, metallic=0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return material


matte = surface("Powder", .84)
cloth = surface("Woven ripstop", .76)
enamel = surface("Enamel", .34, .14)
lens = surface("Polarized", .15, .45)
texture = bpy.data.images.new("Ripstop", 128, 128)
pixels = []
for y in range(128):
    for x in range(128):
        shade = .99 - .045*((x+y) % 2) - .038*rng.random()
        if x % 32 == 0 or y % 32 == 0:
            shade *= .89
        pixels.extend((shade, shade, shade, 1))
texture.pixels[:] = pixels
texture.pack()
nodes = cloth.node_tree.nodes
weave = nodes.new("ShaderNodeTexImage")
weave.image = texture
cloth.node_tree.links.new(weave.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])


def color(c):
    if isinstance(c, tuple):
        return c
    return tuple((int(c[i:i+2], 16) / 255) ** 2.2 for i in (0, 2, 4))


def tint(c, k):
    return tuple(min(1., t*k) for t in color(c))


def signed(n, power):
    return abs(n)**power * (-1 if n < 0 else 1)


class Part:
    """Rings describe cut-and-sewn panels or solid scenery."""
    def __init__(self, name, parent=None, origin=(0, 0, 0), material=matte):
        self.data = bpy.data.meshes.new(name)
        self.obj = bpy.data.objects.new(name, self.data)
        bpy.context.collection.objects.link(self.obj)
        if parent:
            self.obj.parent = parent.obj
        self.obj.location = origin
        self.data.materials.append(material)
        self.verts, self.faces, self.colors, self.smooth = [], [], [], []
        parts.append(self)

    def finish(self):
        m = self.data
        m.from_pydata(self.verts, [], self.faces)
        m.update()
        attr = m.color_attributes.new("Dye", "FLOAT_COLOR", "CORNER")
        uv = m.uv_layers.new(name="Fabric") if m.materials[0] == cloth else None
        for poly, smooth, c in zip(m.polygons, self.smooth, self.colors):
            poly.use_smooth = smooth
            for j in poly.loop_indices:
                attr.data[j].color = (*color(c), 1.)
                if uv:
                    x, y, z = self.verts[m.loops[j].vertex_index]
                    uv.data[j].uv = (3*(x+y), 3*z)

    def rings(self, rows, c, smooth=True):
        offset = len(self.verts)
        n = len(rows[0])
        for row in rows:
            self.verts.extend(row)
        def face(indices, layer, i):
            self.faces.append(tuple(indices))
            self.colors.append(c(layer, i) if callable(c) else c)
            self.smooth.append(smooth)
        face(reversed(range(offset, offset+n)), 0, 0)
        for k in range(len(rows)-1):
            for i in range(n):
                a, b = offset+i, offset+(i+1) % n
                face((a, b, b+n, a+n), k, i)
            offset += n
        face(range(offset, offset+n), len(rows)-2, 0)

    def loft(self, p, profile, c, n=16, power=1., smooth=True, fold=0):
        rows = []
        for k, (z, w, d, *shift) in enumerate(profile):
            row = []
            for i in range(n):
                a = tau*i/n
                r = 1+fold*cos(a*5+k*1.8)
                row.append((p[0]+w*r*signed(cos(a), power),
                            p[1]+d*r*signed(sin(a), power)+(shift[0] if shift else 0),
                            p[2]+z+fold*.18*sin(3*a+k)))
            rows.append(row)
        self.rings(rows, c, smooth)

    def ball(self, p, dims, c, n=12, power=1):
        w, d, h = dims
        self.loft(p, [(h*signed(sin(a), power), w*abs(cos(a))**power,
                       d*abs(cos(a))**power) for a in
                      [pi*(i/8-.5)*.994 for i in range(9)]], c, n, power)

    def box(self, p, dims, c, bevel=0):
        w, d, h = [v/2 for v in dims]
        b = min(bevel, w*.9, d*.9, h*.9)
        profile = [(-h, w-b, d-b), (h, w-b, d-b)]
        if b:
            profile[1:1] = [(-h+b, w, d), (h-b, w, d)]
        self.rings([[(p[0]+x, p[1]+y, p[2]+z)
                     for x, y in ((-a,-f), (a,-f), (a,f), (-a,f))]
                    for z, a, f in profile], c, False)

    def tube(self, p, end, width, c, n=8, taper=1):
        axis = (Vector(end)-Vector(p)).normalized()
        u = axis.orthogonal().normalized()
        v = axis.cross(u)
        self.rings([[tuple(Vector(q)+(cos(i*tau/n)*u+sin(i*tau/n)*v)*r)
                     for i in range(n)] for q,r in [(p,width), (end,width*taper)]], c)


parts = []
red, vermilion, darkred = "f93813", "ff5420", "a31712"
ink, navy, slate = "121929", "202a41", "40516a"
white, gold, metal = "fffae9", "ffb010", "b5ccc9"
zero = (0, 0, 0)
# The bind pose is in metres, +Y down the fall line. The GLB contains the
# actual armature, joint limits in the solver use the lengths of these bones.
hip_z = 1.0
thigh_length, calf_length = .432, .426
ankle_z = hip_z-thigh_length-calf_length
arm_z = hip_z+.417
elbow_z, grip_z = arm_z-.308, arm_z-.308-.324
shoulder, hip_spacing = .213, .096
neck = hip_z+.508
sides = [(-1,"L"),(1,"R")]
rig = bpy.data.objects.new("Freerider", bpy.data.armatures.new("Freerider"))
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")


def joint(name, p, q, parent=None):
    bones = rig.data.edit_bones
    bone = bones.new(name)
    bone.head, bone.tail = p, q
    if parent:
        bone.parent = bones[parent]
        bone.use_connect = (bone.head - bone.parent.tail).length < .00001


joint("Hips", (0,0,hip_z),(0,0,hip_z+.105))
joint("Spine", (0,0,hip_z+.105),(0,0,neck),"Hips")
joint("Head", (0,0,neck),(0,0,neck+.236),"Spine")
for s,k in sides:
    x = s*hip_spacing
    joint("Thigh"+k,(x,0,hip_z),(x,0,hip_z-thigh_length),"Hips")
    joint("Shin"+k,(x,0,hip_z-thigh_length),(x,0,ankle_z),"Thigh"+k)
    joint("Ski"+k,(x,0,ankle_z),(x,.45,ankle_z),"Shin"+k)
    x = s*shoulder
    joint("Arm"+k,(x,0,arm_z),(x,0,elbow_z),"Spine")
    joint("Elbow"+k,(x,0,elbow_z),(x,0,grip_z),"Arm"+k)
    joint("Grip"+k,(x,0,grip_z),(x,0,grip_z-1.205),"Elbow"+k)
bpy.ops.object.mode_set(mode='OBJECT')
rig.data.display_type='STICK'


def transition(a, b, lo, hi):
    """Smooth joint gradient over a strip of fabric."""
    def weights(z,x,y):
        t = min(1., max(0., (z-lo)/(hi-lo)))
        u = t*t*(3-2*t)
        return [(a,1-u),(b,u)]
    return weights


class Skin(Part):
    def __init__(self, name, material):
        super().__init__(name, material=material)
        self.weights = []
        self.dye = {}
        self.bind = "Hips"
        self.obj.parent = rig

    def rings(self, rows, c, smooth=True):
        super().rings(rows,c,smooth)
        for row in rows:
            for x,y,z in row:
                self.weights.append(self.bind(z,x,y) if callable(self.bind) else [(self.bind,1.)])

    def finish(self):
        super().finish()
        dye=self.data.color_attributes["Dye"].data
        if self.dye:
            for i,loop in enumerate(self.data.loops):
                if loop.vertex_index in self.dye:
                    dye[i].color=(*self.dye[loop.vertex_index],1.)
        groups = {b.name:self.obj.vertex_groups.new(name=b.name) for b in rig.data.bones}
        for i, weights in enumerate(self.weights):
            for name, weight in weights:
                if weight > 0:
                    groups[name].add([i], weight, 'REPLACE')
        self.obj.modifiers.new(name="Freerider",type="ARMATURE").object = rig


suit = Skin("Shell",cloth)
hardware = Skin("Equipment",enamel)
glass = Skin("Lens",lens)

def ramp(lo, hi, x):
    t = max(0., min(1.,(x-lo)/(hi-lo)))
    return t*t*(3-2*t)


def section(profile,z):
    # Monotone cubic interpolation avoids the stacked rings of a piecewise
    # cylindrical limb. Radii and seam offsets have independent tangents.
    def slope(a,b,j):
        return (b[j]-a[j])/(b[0]-a[0])
    for i in range(1,len(profile)):
        a,b=profile[i-1],profile[i]
        if z<=b[0]+.00001:
            gap=b[0]-a[0]
            t=(z-a[0])/gap
            def sample(j):
                dv=slope(a,b,j)
                l=slope(profile[i-2],a,j) if i>1 else dv
                r=slope(b,profile[i+1],j) if i+1<len(profile) else dv
                m=2*l*dv/(l+dv) if l*dv>0 else 0
                n=2*r*dv/(r+dv) if r*dv>0 else 0
                return (a[j]+(b[j]-a[j])*t*t*(3-2*t) +
                        gap*t*(1-t)*(m*(1-t)-n*t))
            return [sample(j) for j in range(1,5)]


def tailor(center, profile, material, pleats, rings, n, side=1, hem=None, power=.92):
    """Cut a shell along a curved centreline. Pinches radiate away from
    the elbows, belt, knees and gaiters. Each crease has a ridge and valley
    that die out independently at either end rather than circling a limb.
    """
    offset=len(suit.verts)
    rows=[]
    for j in range(rings+1):
        row=[]
        z=profile[0][0]+(profile[-1][0]-profile[0][0])*j/rings
        w,d,cx,cy=section(profile,z)
        for i in range(n):
            a=tau*i/n
            u=side*cos(a)
            v=sin(a)
            ca=math.atan2(v,u)
            dr,shade=0,1.
            for level,direction,reach,skew,width,volume in pleats:
                dz=z-level
                if abs(dz)>abs(skew)+width*3: continue
                diff=(ca-direction+pi)%tau-pi
                if abs(diff)>reach: continue
                along=diff/reach
                f=(dz+skew*along+.008*sin(a*3+level*17))/width
                p=(1-along*along)**2
                valley=math.exp(-f*f*1.9)
                lip=math.exp(-((f-.96)**2)*1.2)
                dr+=p*volume*(lip-.76*valley)
                shade-=p*valley*.12
            softness=ramp(0.,.09,j/rings)*ramp(0.,.11,1-j/rings)
            fine=(.0027*sin(7*ca+8*z)+.0019*cos(12*ca-14*z)+.0014*sin(15*a+23*z))
            dr=(dr*.69+fine*.81)*softness
            x=center[0]+cx+signed(cos(a),power)*(w+dr)
            y=center[1]+cy+signed(sin(a),power)*(d+dr)
            h=center[2]+z+(hem(z,u,v) if hem else 0)
            suit.dye[offset+j*n+i]=tint(material(z,u,v),shade)
            row.append((x,y,h))
        rows.append(row)
    suit.rings(rows,navy)


def crease_set(seed, zones):
    r=Random(seed)
    folds=[]
    for height,spread,number,amount in zones:
        for i in range(number):
            folds.append((height+r.uniform(-spread,spread),r.uniform(-pi,pi),
                          r.uniform(.64,1.97),r.choice((-1,1))*r.uniform(.023,.091),
                          r.uniform(.011,.029),amount*r.uniform(.48,1.18)))
    return folds


# Leg panels are continuous across the knees, including the storm cuffs,
# reinforced inside edges, asymmetric fabric folds and taped thigh vents.
graphite, seam = "142036", "354960"
for s,k in sides:
    x = s*hip_spacing
    knee = hip_z-thigh_length
    suit.bind = transition("Shin"+k,"Thigh"+k,knee-.105,knee+.113)
    pants = [(.067,.083,.094,0.,0.),(.077,.096,.104,0.,0.),
             (.117,.096,.096,0.,.003),(.179,.091,.099,0.,.002),
             (.248,.098,.104,s*.003,-.008),(.332,.094,.094,0.,-.004),
             (.416,.092,.101,0.,.008),(.448,.092,.104,0.,.012),
             (.506,.095,.106,0.,.002),(.619,.103,.119,0.,-.005),
             (.728,.11,.124,0.,-.007),(.837,.107,.126,0.,-.013),
             (.898,.077,.081,0.,0.)]
    def leg_panel(z,u,v):
        if z<.076: return "141d24"
        if z<.22 and u<-.57: return "131d26"
        if u>.997 and z>.23: return "141f2a"
        if z<.43 and v<-.78: return "1c2b37"
        return "263542"
    knots=crease_set(121+s,[(.155,.067,15,.012),(.31,.04,5,.006),
                             (.418,.072,16,.011),(.543,.064,6,.009),(.71,.1,8,.007)])
    tailor((x,0,ankle_z),pants,leg_panel,knots,103,46,s,
           lambda z,u,v:.011*cos(5*u+3*v)*ramp(.181,.067,z))
    suit.bind="Thigh"+k
    suit.ball((x+s*.087,0,.827), (.027,.081,.111), "202f47",16,.48)
    suit.tube((x+s*.113,-.053,.9),(x+s*.114,.063,.885),.006,ink)
    suit.tube((x+s*.114,-.051,.899),(x+s*.112,-.044,.859),.006,gold)
    suit.tube((x+s*.113,.056,.883),(x+s*.104,.057,.755),.003,seam)
    suit.bind = "Hips"
    suit.ball((x*.78,-.012,.985),(.119,.128,.125),"1e2f46",24,.84)

# Pelvis, torso and hood move independently. Deep orange shell, reinforced
# yoke, hem, front pockets, collar and black gaiter around the neck.
jacket = [(-.103,.217,.152,0.,-.018),(-.095,.217,.151,0.,-.018),
          (-.052,.217,.155,0.,-.008),(.018,.214,.158,0.,.003),
          (.065,.184,.132,0.,0.),(.102,.177,.125,0.,0.),
          (.154,.196,.144,0.,0.),(.213,.193,.143,0.,.001),
          (.288,.208,.151,0.,.007),(.368,.225,.149,0.,.008),
          (.407,.23,.136,0.,.001),(.44,.213,.122,0.,.002),
          (.478,.144,.102,0.,0.),(.495,.091,.085,0.,0.)]
def jacket_color(z,u,v):
    if z<-.093: return "8f240b"
    if z<-.084: return "e54b1a"
    if z>.346+.07*u*u: return "ff691c"
    if abs(u)>.95: return "c42c0c"
    return "f43e0c"
def hem(z,u,v):
    return (.091*ramp(-.45,.77,v)+.01*sin(6*u+v*2))*ramp(.105,-.103,z)
def lower_jacket(z,x,y):
    above=transition("Hips","Spine",.98,1.204)(z,x,y)
    if z>.999 or y<-.13: return above
    w=.45*ramp(1.,.906,z)*ramp(-.13,.1,y)
    return [("Hips",1-w),("ThighR" if x>=0 else "ThighL",w)]
suit.bind=lower_jacket
folds=crease_set(875,[(.024,.077,14,.013),(.147,.055,18,.011),
                     (.275,.089,8,.008),(.377,.05,10,.009)])
tailor((0,0,hip_z),jacket,jacket_color,folds,87,72,hem=hem,power=.82)
suit.bind=transition("Hips","Spine",.975,1.20)
for z0,z1,y in [(.99,1.062,.161),(1.097,1.202,.156),(1.202,1.38,.169),
                 (1.38,1.464,.125)]:
    suit.tube((0,y,z0),(0,y,z1),.008,"681f21")
suit.tube((.004,.173,1.356),(.012,.163,1.403),.006,white)
for s in [-1,1]:
    suit.tube((s*.114,.131,1.29),(s*.086,.124,1.406),.005,ink)
    suit.tube((s*.164,.105,1.074),(s*.125,.126,1.217),.005,darkred)
suit.bind="Spine"
# High storm collar, cinched hood, folded rim and adjustable pull cords.
collar=[(-.043,.107,.121,0.,.005),(.014,.137,.144,0.,.001),(.069,.137,.14,0.,0.),
        (.084,.124,.127,0.,0.)]
tailor((0,0,1.45),collar,lambda z,u,v:"98200e" if z>.078 else "e83713",
       crease_set(442,[(.01,.03,7,.007)]),17,48,hem=lambda z,u,v:.015*v)
hood=[(-.086,.085,.06,0.,-.016),(-.047,.153,.096,0.,-.023),
      (.02,.174,.114,0.,-.008),(.05,.156,.094,0.,.008),
      (.07,.113,.072,0.,.023)]
tailor((0,-.105,1.463),hood,lambda z,u,v:"b71e06" if z>.046 else "ff510e",
       crease_set(475,[(.01,.056,14,.011)]),26,52,
       hem=lambda z,u,v:(.044*v-.009*sin(u*5+.7)))
for s,k in sides:
    suit.tube((s*.084,.112,1.497),(s*.094,.112,1.451),.005,ink)
    suit.box((s*.091,.112,1.464),(.016,.012,.016),graphite,.002)
suit.loft((0,0,neck),[(-.063,.082,.093),(.008,.094,.102),(.098,.101,.113)],ink)

# A close-fitting touring pack with side cinches, ice-blue piping and
# webbing. The waist strap follows the lower back when folding into a tuck.
suit.bind=transition("Hips","Spine",1.032,1.238)
suit.loft((0,0,1.087),[(-.027,.204,.151),(-.022,.207,.155),(.023,.201,.152),
                       (.027,.199,.145)],ink,32,.86)
suit.box((0,.156,1.087),(.08,.018,.047),navy,.005)
# A single long avalanche pack with a tapered lid, reinforced base,
# compression straps, daisy chains, lash points and zipper garages.
pack=[(-.222,.056,.055,0.,0.),(-.193,.11,.086,0.,.003),(-.146,.138,.103,0.,-.004),
      (-.095,.143,.103,0.,-.01),(.034,.14,.106,0.,-.014),
      (.105,.125,.098,0.,-.006),(.151,.105,.077,0.,.005),(.174,.051,.049,0.,.014)]
def pack_color(z,u,v):
    if z<-.142 or v>-.47: return "17242e"
    if v<-.825: return "344a50"
    return "24343c"
tailor((0,-.168,1.245),pack,pack_color,crease_set(622,[(.012,.144,12,.004)]),
       50,56,power=.67)
def strap(a,b,w,d,c):
    v=Vector(a)
    end=Vector(b)
    axis=(end-v).normalized()
    y=Vector((0,0,1)) if abs(axis.z)<.62 else Vector((1,0,0))
    n=axis.cross(y).normalized()
    m=n.cross(axis)
    suit.rings([[tuple(pt+m*i*w*.5+n*j*d*.5) for i,j in [(1,1),(-1,1),(-1,-1),(1,-1)]]
                for pt in (v,end)],c,False)
for s,k in sides:
    for z,y in [(1.135,-.267),(1.303,-.271)]:
        strap((s*.135,-.125,z+.01),(s*.147,-.22,z),.024,.008,"080e13")
        strap((s*.147,-.22,z),(s*.113,y,z-.012),.024,.008,"080e13")
        suit.box((s*.14,-.249,z-.006),(.026,.019,.036),slate,.004)
        suit.box((s*.14,-.255,z-.006),(.028,.018,.018),ink,.004)
        strap((s*.148,-.246,z),(s*.169,-.225,z-.068),.014,.005,graphite)
    path=[(s*.054,-.247,1.076),(s*.085,-.277,1.129),(s*.088,-.289,1.254),
          (s*.078,-.283,1.319),(s*.052,-.261,1.364),(s*.014,-.255,1.373)]
    for a,b in zip(path,path[1:]):
        suit.tube(a,b,.005,ink)
        suit.tube((a[0]+s*.009,a[1],a[2]),(b[0]+s*.009,b[1],b[2]),.0024,"629596")
    suit.tube((s*.08,-.288,1.311),(s*.075,-.291,1.263),.003,"df732c")
    suit.box((s*.079,-.289,1.313),(.009,.011,.016),metal,.002)
    # Webbing loops sit proud of the rear panel.
    x=s*.053
    for i in range(4):
        z=1.132+i*.041
        y=-.284-min(i,2)*.004
        strap((x,y,z),(x,y-.005,z+.035),.015,.004,"131a1f")
        strap((x,y-.005,z+.035),(x,y,z+.04),.017,.005,"1c272c")
    for z in [1.162,1.244]:
        suit.box((x,-.297,z),(.016,.004,.005),"92a29d",.001)
    strap((s*.104,-.165,1.355),(s*.136,-.05,1.481),.043,.019,graphite)
    strap((s*.136,-.05,1.481),(s*.134,.09,1.447),.043,.024,graphite)
    strap((s*.134,.09,1.447),(s*.131,.157,1.342),.046,.021,"273843")
    strap((s*.131,.157,1.342),(s*.146,.139,1.217),.038,.019,"273843")
    strap((s*.146,.139,1.217),(s*.19,.056,1.09),.021,.015,graphite)
    suit.box((s*.132,.16,1.313),(.043,.018,.044),ink,.005)
    suit.box((s*.132,.171,1.312),(.029,.005,.017),slate,.002)
strap((-.131,.166,1.34),(.131,.166,1.34),.02,.011,graphite)
suit.box((.012,.175,1.34),(.044,.009,.026),slate,.004)
strap((-.08,-.288,1.31),(.076,-.288,1.328),.014,.006,ink)
suit.tube((-.047,-.293,1.314),(-.042,-.294,1.282),.003,gold)
# Elastic keeper and tension toggle on the outer rescue-tools sleeve.
for z1,z2 in [(1.141,1.18),(1.18,1.223),(1.223,1.269)]:
    for s,k in sides:
        suit.tube((s*.052,-.301,z1),(-s*.052,-.301,z2),.0028,"789da0")
suit.box((0,-.304,1.248),(.021,.01,.023),graphite,.003)
suit.tube((0,-.308,1.248),(0,-.31,1.204),.003,"c06e1e")

# Helmet shell with vent channels, goggle strap, ear pads, mirror lens.
suit.bind=hardware.bind=glass.bind="Head"
suit.ball((0,.024,neck+.085),(.106,.122,.135),ink,24,.86)
hardware.loft((0,.007,neck),[(.06,.116,.137),(.073,.124,.148),(.083,.127,.15),
                    (.155,.13,.154),(.178,.128,.153),(.211,.115,.139),
                    (.239,.098,.12),(.261,.069,.088),(.269,.043,.055),(.274,.009,.014)],
              lambda j,i: ink if j<2 else ("202b36" if j<4 else "384452"),40)
hardware.loft((0,.007,neck),[(.094,.126,.151),(.098,.133,.154),
                          (.14,.134,.156),(.145,.127,.151)],
              lambda j,i: graphite if j==1 else slate,40)
hardware.box((0,-.149,neck+.123),(.039,.012,.079),ink,.003)
hardware.box((0,-.157,neck+.126),(.022,.007,.035),"757e83",.003)
hardware.tube((0,-.134,neck+.063),(0,-.15,neck+.063),.021,ink,18)
hardware.tube((0,-.149,neck+.063),(0,-.155,neck+.063),.015,slate,18)
for j in range(2):
    for i in range(36):
        a=-pi+i*pi/36
        b=a+pi/36
        z=neck+.101+.036*j
        hardware.tube((.134*cos(a),.007+.156*sin(a),z),
                      (.134*cos(b),.007+.156*sin(b),z),.0017,"536473",5)
for s,k in sides:
    suit.ball((s*.103,.017,neck+.065),(.023,.054,.068),navy)
    for j in range(3):
        hardware.ball((s*.045,(j-1)*.039,neck+.269-(j-1)**2*.009),(.008,.017,.005),ink)
        hardware.tube((s*.131,-.04+.014*j,neck+.102),
                      (s*.132,-.023+.014*j,neck+.137),.002,"515861")
    hardware.ball((s*.103,-.045,neck+.212),(.008,.023,.007),"0f131a")
    for i in range(2):
        x=s*(.034+i*.02)
        hardware.tube((x,-.123,neck+.211),(x,-.106,neck+.23),.005,"0d191f")
    for i in range(3):
        a=.47+i*.079
        hardware.tube((s*.134*sin(a),.007-.156*cos(a),neck+.102),
                      (s*.134*sin(a+.125),.007-.156*cos(a+.125),neck+.138),.0028,"879697")
hardware.ball((0,.117,neck+.108),(.132,.059,.067),ink,32,.73)
# A toric mirror lens, radiused corners and a soft notch over the nose.
# Bake distant ridges into the blue coating around its reflected horizon.
lens_rows=[]
for j in range(26):
    t=j/25
    row=[]
    for i in range(52):
        a=tau*i/52
        w=.128*(1.-.215*(2*t-1)**8)
        x=w*signed(cos(a),.84)
        y=.121+.066*(1.-.229*(2*t-1)**2)*signed(sin(a),.88)
        z=neck+.055+.103*t+.014*math.exp(-(x/.034)**2)*(1.-t)**4
        row.append((x,y,z))
        horizon=.53+.075*sin(7*a)+.034*cos(23*a)+.036*sin(31*a)
        tone=color("193358")
        if t>horizon:
            tone=tuple(c*(1.-.74*(t-horizon)) for c in color("40cbdf"))
        elif t>.35+.054*sin(a*11):
            tone=tint("237ca5",.6+.34*cos(a*15))
        elif t>.26:
            tone=color("c0e8ef")
        else:
            tone=tint("3392b1",.38+2.25*t)
        glint=math.exp(-((a-1.18)/.061)**2-((t-.72)/.081)**2)
        glass.dye[j*52+i]=tuple(min(1.,c*(.48+.54*sin(a)**2)+glint) for c in tone)
    lens_rows.append(row)
glass.rings(lens_rows,"209cc1")

for s,k in sides:
    x=s*shoulder
    # The sleeve runs from the glove all the way over the shoulder cap.
    # Bias weights into the upper sleeve to keep the elbow full when flexed.
    arm_joint=transition("Elbow"+k,"Arm"+k,elbow_z-.097,elbow_z+.078)
    shoulder_joint=transition("Arm"+k,"Spine",arm_z-.032,arm_z+.094)
    suit.bind=lambda z,x,y: shoulder_joint(z,x,y) if z>arm_z-.06 else arm_joint(z,x,y)
    sleeve = [(-.586,.049,.054,0.,0.),(-.572,.059,.061,0.,0.),
              (-.542,.063,.067,0.,0.),(-.497,.071,.069,0.,.001),
              (-.424,.074,.077,0.,0.),(-.358,.071,.075,0.,-.004),
              (-.315,.076,.085,0.,-.005),(-.291,.077,.079,0.,-.007),
              (-.235,.074,.076,0.,0.),(-.139,.083,.09,0.,.001),
              (-.057,.086,.098,0.,0.),(.005,.092,.098,-s*.004,0.),
              (.039,.077,.086,-s*.01,0.),(.066,.049,.054,-s*.014,0.),
              (.079,.015,.018,-s*.022,0.)]
    def arm_color(z,u,v):
        if z<-.554: return "1a242f"
        if z>=-.112-.058*v: return "ff6b1e"
        if z>=-.121-.058*v and u>.035: return "c4340c"
        if u<-.56: return "bc2b0f"
        if -.436<z<-.217 and v<-.75: return "c3310c"
        if z<-.52 and v<0.: return "a32b0d"
        return "f24110"
    folds=crease_set(268+s, [(-.493,.065,10,.008),(-.324,.092,19,.01),
                           (-.269,.04,7,.007),(-.122,.091,10,.006)])
    tailor((x,0,arm_z),sleeve,arm_color,folds,82,42,s)
    suit.bind="Arm"+k
    suit.tube((x+s*.086,.014,arm_z-.08),(x+s*.081,.023,arm_z-.193),.004,"81220f")
    suit.tube((x+s*.09,.014,arm_z-.087),(x+s*.091,.002,arm_z-.113),.004,graphite)
    # Shoulder patch pocket, bonded flap and a small cord pull.
    if s<0:
        suit.ball((x+s*.081,-.024,arm_z-.176),(.012,.053,.067),"db390e",16,.52)
        suit.tube((x+s*.094,.012,arm_z-.136),(x+s*.085,-.058,arm_z-.148),.004,graphite)
        suit.tube((x+s*.088,-.056,arm_z-.149),(x+s*.092,-.049,arm_z-.183),.003,"fb9922")
    suit.bind="Elbow"+k
    suit.loft((x,0,grip_z),[(.019,.041,.038),(.052,.052,.048),(.122,.063,.068)],
              ink,16,.78)
    suit.box((x+s*.062,0,grip_z+.099),(.012,.057,.026),ink,.003)
    # Glove fingers wrap the shaft. Articulate grip and pole together.
    suit.bind=hardware.bind="Grip"+k
    suit.ball((x,-.014,grip_z),(.052,.066,.067),graphite,16,.75)
    suit.ball((x+s*.025,-.013,grip_z+.003),(.033,.063,.052),"bf733b",16,.8)
    suit.ball((x-s*.033,.016,grip_z+.022),(.024,.04,.035),"d99757")
    for i in range(4):
        suit.ball((x,.033,grip_z+.036-i*.024),(.038,.025,.014),"b8733b",12,.77)
    hardware.tube((x,0,grip_z+.086),(x,0,grip_z-.137),.018,ink)
    hardware.ball((x,0,grip_z+.078),(.024,.024,.015),slate)
    hardware.tube((x,0,grip_z-.108),(x,0,grip_z-1.196),.009,graphite,10,.68)
    for a,b,c in [(.128,.192,"f66020"),(.199,.22,white),(.82,.88,"ff601d")]:
        hardware.tube((x,0,grip_z-a),(x,0,grip_z-b),.0094,c)
    hardware.tube((x,0,grip_z-1.116),(x,0,grip_z-1.095),.017,ink)
    for j in range(8):
        q=(x+.056*cos(j*pi/4),.056*sin(j*pi/4),grip_z-1.103)
        hardware.tube((x,0,grip_z-1.111),q,.006,ink,5)
        hardware.tube(q,(x+.056*cos((j+1)*pi/4),.056*sin((j+1)*pi/4),grip_z-1.103),.006,ink,6)
    hardware.tube((x,0,grip_z-1.181),(x,0,grip_z-1.205),.007,metal,8,.65)

    # Buckled shell boots, articulated cuffs, toe wings and heel pieces.
    x=s*hip_spacing
    hardware.bind="Ski"+k
    hardware.box((x,.016,.057),(.116,.334,.034),ink,.009)
    hardware.ball((x,.018,.103),(.064,.146,.054),"d6dcd8",20,.68)
    hardware.loft((x,-.038,.07),[(0,.058,.092),(.039,.062,.098),(.095,.064,.085,.012),
                  (.125,.065,.082,.019)],"dfdfd0",20,.76)
    hardware.box((x,-.12,.135),(.065,.018,.104),"da5518",.009)
    hardware.bind="Shin"+k
    hardware.loft((x,0,ankle_z),[(-.042,.05,.062),(-.015,.063,.078),(.025,.065,.082),
                  (.044,.062,.08),(.092,.074,.083),(.102,.081,.087),(.174,.071,.077)],
                  lambda j,i: graphite if j in (3,5) else "d7d7c9",20,.78)
    hardware.tube((x-.069,0,ankle_z),(x+.069,0,ankle_z),.02,graphite,12)
    for i in range(4):
        hardware.bind=("Ski" if i<2 else "Shin")+k
        z,y=[(.141,.105),(.148,.065),(.186,.068),(.224,.071)][i]
        hardware.box((x,y,z),(.123,.025,.014),graphite,.005)
        hardware.box((x+s*.055,y-.01,z),(.025,.043,.015),metal,.003)
    hardware.bind="Ski"+k
    for j,y in [(-1,-.186),(1,.2)]:
        hardware.box((x,y,.044),(.103,.137,.023),graphite,.008)
        hardware.box((x,y,.075),(.085,.096,.048),"3a474a",.009)
        for side in (-1,1):
            hardware.box((x+side*.042,y-.026*j,.074),(.022,.061,.04),ink,.005)
        hardware.box((x,y,.099),(.066,.055,.013),"da5518",.005)
    hardware.tube((x-.036,-.214,.115),(x+.036,-.214,.115),.013,ink)
    # 112 mm waist, subtle reverse camber, tapered tails and spoon tips.
    sections=[(-.895,.03,.109),(-.886,.052,.099),(-.852,.065,.073),(-.789,.069,.044),
              (-.693,.069,.028),(-.533,.067,.022),(-.433,.065,.022),
              (-.395,.063,.022),(-.236,.058,.024),(0,.056,.026),
              (.355,.062,.023),(.557,.068,.022),(.711,.073,.03),(.816,.074,.051),
              (.902,.071,.083),(.961,.057,.125),(.986,.035,.143),(.994,.016,.148)]
    rows=[]
    for j,(y,w,z) in enumerate(sections):
        rows.append([(x+u,y+(u*.53 if j in (5,6,7,10,11,12) else 0),z+h)
                   for u,h in [(-w,.006),(w,.006),(w,-.008),(w-.002,-.011),
                               (-w+.002,-.011),(-w,-.008)]])
    def topsheet(j,i):
        if i==3: return "f05318" if j<5 or j>=13 else "1b2c33"
        if i in (2,4): return "74808c"
        if i!=0: return "a6321a"
        if j in (6,11): return "db5a25"
        if j in (5,7,10,12): return "263842"
        return "c1ceb8" if j<5 or j>12 else "3b6664"
    hardware.rings(rows,topsheet,False)

snow = "fffefa"
# Draw a twig with fine paired needles. UVs in the right-hand margin are
# solid white so snowy boughs, bark and needles can share one instanced mesh.
bough = surface("Evergreen", .87)


def needle_atlas():
    pixels = [0.]*(256*256*4)
    seed = Random(6473)

    def dot(x, y, luminance):
        if not (0 <= x < 256 and 0 <= y < 256):
            return
        i = 4*(y*256+x)
        pixels[i:i+4] = luminance, luminance, luminance, 1.

    def stroke(x, y, dx, dy, width, shade):
        count = 2+int(max(abs(dx), abs(dy)))
        for i in range(count+1):
            t = i/count
            r = int(width*(1.-.78*t))
            for u in range(-r, r+1):
                for v in range(-r, r+1):
                    dot(int(x+t*dx)+u, int(y+t*dy)+v, shade)

    for row in range(256):
        for col in range(208,256):
            dot(col, row, 1.)
    stroke(100, -1, 0, 243, 5, .59)
    for i in range(23):
        t = i/23
        for side in [-1,1]:
            x, y = 100, 5+224*t+seed.uniform(-4,4)
            w = side*(1.-t**2)*seed.uniform(44,81)
            h = seed.uniform(40,70)*(1.-.68*t)
            stroke(x,y,w,h,3,seed.uniform(.55,.84))
            for j in range(34):
                u = j/34
                blade = seed.uniform(.53,1.22)*(1.-.37*u)
                angle = .95 + (.81 if j%2 else -.91) + seed.uniform(-.35,.35)
                stroke(x+w*u, y+h*u, 15*blade*side*cos(angle),
                       23*blade*sin(angle), 1.75, seed.uniform(.54,1.))
    img = bpy.data.images.new("Conifer spray",256,256,alpha=True)
    img.pixels[:] = pixels
    img.pack()
    mat = bough.node_tree
    branch = mat.nodes.new("ShaderNodeTexImage")
    branch.image = img
    branch.location = (-670,-170)
    for channel, socket in [("Color","Base Color"),("Alpha","Alpha")]:
        mat.links.new(branch.outputs[channel], mat.nodes["Principled BSDF"].inputs[socket])


needle_atlas()


class Evergreen(Part):
    def __init__(self,name):
        super().__init__(name,material=bough)
        self.cards = {}

    def spray(self,base,tip,half,c):
        index=len(self.verts)
        self.verts.extend([base-half,base+half,tip+half,tip-half])
        self.faces.append((index,index+1,index+2,index+3))
        self.colors.append(c)
        self.smooth.append(False)
        for j,uv in enumerate(((0,.001),(.782,.001),(.782,1.),(0,1.))):
            self.cards[index+j]=uv

    def finish(self):
        super().finish()
        uv=self.data.uv_layers.new(name="Needles")
        for i,loop in enumerate(self.data.loops):
            uv.data[i].uv=self.cards.get(loop.vertex_index,(.906,.5))


def fir(name, heavy, lod):
    tree = Evergreen(name)
    accents=Random(135 if heavy else 305)
    tree.tube((0,0,-.65),(0,0,8.6),.225,"46353a",8,.14)
    levels = 7 if lod else 12
    for i in range(levels):
        f = i/levels
        z = 1.15+7.7*f
        radius = (1-f)**.75 * (1.73 if heavy else 1.98)
        branches = (4 if lod else 8) - int(2*f)
        for j in range(branches):
            a = j*tau/branches+i*2.4+rng.uniform(-.2,.2)
            length = radius*rng.uniform(.77,1.15)
            base = z+rng.uniform(-.29,.25)
            w = length*(.54 if lod else .34)+.076
            h = (.6 if heavy else .36)*(.5+.5*radius/1.8)
            needles = rng.choice(["113638","0e3033","194441","1c4847","163d3c"])
            def branch(samples, snowy):
                rows = []
                for distance, width, high, offset in samples:
                    row = []
                    x = distance*length
                    for lateral,up in ([(-1,0),(0,-.75),(1,0),(0,1)] if lod else
                                       [(-1,0),(-.65,-.52),(.54,-.72),(1,0),(.61,.78),(-.34,1)]):
                        y = lateral*width*w
                        row.append((x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),
                                    base+offset+up*high*h+rng.uniform(-.045,.045)))
                    rows.append(row)
                tree.rings(rows, lambda k,b: (
                    tint(snow, (.64 if b<(2 if lod else 3) else .99)*(1 if k else .84))
                    if snowy else tint(needles, (.72 if b<3 else 1.37))), not lod)
            drop = .37*length
            if not lod:
                branch([(0,.6,1,.17),(.45,1.06,1.17,-drop*.46),(.88,.75,.54,-drop),
                        (1.04,.04,.06,-drop-.18)],False)
                for s in [-1,1]:
                    tree.tube((length*.48*cos(a),length*.48*sin(a),base-.18),
                              (length*.96*cos(a+s*.35),length*.96*sin(a+s*.35),base-drop-.27),
                              w*.45,needles,4,.03)
                # Alternating twigs stick out below the snow line.
                direction=Vector((cos(a),sin(a),0))
                normal=Vector((-sin(a),cos(a),0))
                for b in range(8):
                    side=-1 if b%2 else 1
                    near=.33+.079*b
                    p=direction*(near*length)+Vector((0,0,base-drop*near-h*.32))
                    pt=p+normal*side*w*1.38+direction*(length*.34)+Vector((0,0,accents.uniform(-.54,-.12)))
                    tree.spray(p,pt,normal*side*.06+direction*(.17+w*.36),tint(needles,accents.uniform(.86,1.36)))
                tree.spray(p,p+direction*(length*.34)+Vector((0,0,-.39)),normal*w,needles)
            elif not heavy:
                branch([(0,.35,.95,.25),(.59,1,1,-drop*.76),(1,.06,.14,-drop-.1)],False)
            if heavy or rng.random()<.71 or i==levels-1:
                branch([(0,.52,1,.55),(.57,1,1.05,h*.96-drop*.44),(.92,.7,.74,h*.82-drop),
                        (1.04,.12,.17,h*.58-drop-.12)],True)
    tree.loft((0,0,8.26), [(-.6,.34,.35),(0,.44,.47),(.5,.29,.26),(.99,.03,.02)],
              snow, 7, smooth=False)


for heavy in [False,True]:
    for lod in [False,True]:
        fir(("Fir" if heavy else "Pine")+("Far" if lod else ""),heavy,lod)

# Retain the same trunk, branch positions and silhouettes across detail levels.
def birch(name,lod):
    tree=Part(name)
    r=Random(500)
    trunk=[(0,0,-.86),(.08,.03,2.15),(-.09,.08,3.8),(.15,.23,5.6),
           (.03,.07,6.76),(-.12,.08,8.22)]
    bark="dfd8ce"
    for i,(a,b) in enumerate(zip(trunk,trunk[1:])):
        tree.tube(a,b,.17-i*.03,bark,6,.85)
        if not lod:
            for j in range(7):
                z=r.uniform(.04,.94)
                start=Vector(a).lerp(Vector(b),z)
                tree.tube(start,start+Vector((0,0,.018+j*.003)),(.17-i*.03)*(1.025-z*.12),"544755",6)
    r=Random(83)
    for i in range(19):
        a=i*2.4+r.uniform(-.2,.2)
        h=(i+.6)/19
        pos=Vector(trunk[1+int(4*h)]).lerp(Vector(trunk[2+int(4*h)]),4*h%1)
        direction=Vector((cos(a),sin(a),0))
        normal=Vector((-sin(a),cos(a),0))
        vertical=Vector((0,0,1))
        span=(1.85-.9*h)*r.uniform(.69,1.22)
        fork=pos+direction*span*.61+vertical*r.uniform(.32,.92)
        end=fork+direction*span*.43+normal*r.uniform(-.26,.26)+vertical*r.uniform(.65,1.43)
        tree.tube(pos,fork,.074-.03*h,"756668",5,.67)
        tree.tube(fork,end,.045-.02*h,"534c54",5,.29)
        tree.tube(pos+vertical*.05,fork+vertical*.052,.063,snow,5,.59)
        if lod: continue
        twigs=Random(i*13)
        for j in range(4):
            section=fork.lerp(end,.235*j)
            tip=section+normal*(1 if j%2 else -1)*twigs.uniform(.28,.61)+vertical*twigs.uniform(.32,.73)+direction*.27
            tree.tube(section,tip,.023,"695553",4,.22)
            tree.tube(section+vertical*.02,tip+vertical*.014,.022,snow,4,.12)
            tree.tube(section.lerp(tip,.4),tip-normal*.28+vertical*.13,.012,"5c5257",4,.2)


def stone_pine(name,lod):
    # Broad, wind-pruned crowns frame an open lower storey.
    tree=Evergreen(name)
    r=Random(72)
    trunk=[(0,0,-.7),(.21,0,2.4),(.12,.15,3.6),(-.35,.15,5.1),(-.85,.02,6.28),(-1.6,0,7.16)]
    for i,(a,b) in enumerate(zip(trunk,trunk[1:])):
        tree.tube(a,b,.257-.037*i,"5e3e37",7,.78)
    for i in range(16):
        a=i*2.4
        h=(i+.3)/16
        p=Vector(trunk[1+int(4*h)]).lerp(Vector(trunk[2+int(4*h)]),4*h%1)
        span=2.25*(1-h*.64)*r.uniform(.68,1.14)
        fork=p+Vector((cos(a)*span*.61,sin(a)*span*.61,.39))
        end=p+Vector((cos(a)*span-.14,sin(a)*span,.92))
        tree.tube(p,fork,.115-.061*h,"493435",5,.7)
        tree.tube(fork,end,.067,"412f32",5,.23)
        crown=Random(i*16)
        for j in range(1 if lod else 4):
            pt=end+Vector((0,0,.13)) if lod else end+Vector((.57*cos(j*2.4),.54*sin(j*2.4),crown.uniform(-.16,.26)))
            size=1.26 if lod else crown.uniform(.61,.92)
            tree.loft(pt,[(-.48,.24,.24),(-.17,size,size*.8),(.1,size*.96,size*.72),
              (.34,size*.67,size*.49),(.43,.21,.17)],
              lambda k,b: ["133439","204235","d5e4ed",snow][k],6 if lod else 9,smooth=not lod,fold=.31)
            if not lod:
                for b in range(4):
                    angle=b*1.57+j*.73
                    for angle in [angle,angle+.68]:
                        tip=Vector((size*cos(angle),size*.82*sin(angle),-.4+crown.uniform(-.22,.21)))
                        base=pt+Vector((0.,0.,-.11))
                        tree.spray(base,base+tip*1.39, Vector((-sin(angle),cos(angle),.39))*.34,
                                   crown.choice(["235240","1d4943","183e33"]))


def spruce(name,lod):
    # Heavy, downward-swept branches. A lopsided drape of blue-green
    # needles hangs below the broken patches of snow on the upper surface.
    tree=Evergreen(name)
    tree.tube((0,0,-.84),(0,0,11.76),.208,"503f3b",8,.09)
    seed=Random(227)
    detail=Random(208)
    for i in range(17):
        t=i/17
        h=1.51+10.1*t
        radius=(1-.87*t)*seed.uniform(1.47,1.89)
        count=8-int(3*t)
        for j in range(count):
            angle=tau*j/count+i*1.73+seed.uniform(-.26,.26)
            along=Vector((cos(angle),sin(angle),0.))
            across=Vector((-sin(angle),cos(angle),0.))
            up=Vector((0.,0.,1.))
            start=up*(h+seed.uniform(-.28,.27))
            span=radius*seed.uniform(.68,1.12)
            drop=(.14+.64*span)*seed.uniform(.74,1.17)
            width=.08+.223*span
            bend=seed.uniform(-.21,.21)
            needles=seed.choice(["123c38","183b37","23574a","16473d","285047"])
            snowy=seed.random()<.72+.22*t
            def branch(f):
                return start+along*(span*f)+across*(bend*f*f)-up*(drop*(1.-(1.-f)**1.6))
            if lod:
                if j%2: continue
                for q in [0,.6]:
                    tree.tube(branch(q),branch(q+.4),width*1.5,needles,4,.63 if q else 1.)
                if snowy:
                    tree.tube(start+up*.36,branch(.83)+up*.29,width*1.08,snow,4,.41)
                continue
            # The narrow umbrella closes up towards the treeline.
            tree.tube(start,branch(.42),width*.76,needles,5,1.15)
            tree.tube(branch(.42),branch(1.),width*1.09,needles,5,.1)
            if snowy:
                rows=[]
                for f,r in [(0,.38),(.34,.99),(.66,.76),(.91,.49),(1.,.06)]:
                    p=branch(f)+up*width*(.54+.32*(1.-f))
                    rows.append([p+width*r*(across*cos(a)*1.05+up*.74*sin(a))
                                 for a in [tau*k/6 for k in range(6)]])
                tree.rings(rows,lambda k,b: tint(snow,.94 if b<3 else .65))
            for k in range(7):
                f=.23+.104*k
                p=branch(f)
                side=-1 if k%2 else 1
                sag=(.36+width)*detail.uniform(.54,1.29)
                tip=p+along*.29+across*(width*side*1.35)-up*sag
                tree.spray(p,tip,(along+.41*across*side)*(.11+width*.59),
                           tint(needles,detail.uniform(.7,1.4)))
                if k%2:
                    tree.spray(p+up*.05,tip+along*.14+up*.17,across*width,needles)
            tree.spray(branch(.68),branch(1.)+along*.33+up*.094,across*width*.87,needles)
    tree.loft((0,0,11.47), [(-.48,.29,.28),(.25,.18,.195),(.89,.023,.021)],
              snow, 7)


def maple(name, lod):
    # A sugar maple in winter. Break the bole into an open vase of heavy
    # limbs, keeping the terminal forks in the same place at both LODs.
    tree=Part(name)
    up=Vector((0,0,1))
    trunk=[(0,0,-.91),(.07,.06,1.9),(-.12,.04,3.27),(.18,-.09,4.9),(.04,.11,6.41)]
    for i,(p,q) in enumerate(zip(trunk,trunk[1:])):
        tree.tube(p,q,.27-.043*i,"524348",6 if lod else 9,.79)
    if not lod:
        for i in range(7):
            a=i*tau/7
            tree.tube(trunk[1],(.28*cos(a),.28*sin(a),-.14),.101,"443e47",5,1.64)
    for i in range(11):
        r=Random(930+i)
        a=2.4*i+r.uniform(-.17,.17)
        n=Vector((cos(a),sin(a),0))
        across=Vector((-sin(a),cos(a),0))
        k=1+i//4
        p=Vector(trunk[k]).lerp(Vector(trunk[k+1]),.23*(i%4))
        span=r.uniform(1.7,2.67)*(1-i*.044)
        crotch=p+n*span*.59+up*r.uniform(.69,1.49)
        top=crotch+n*span*.31+up*r.uniform(1.3,1.85)+across*.14
        tip=top+n*span*.17+up*r.uniform(.65,1.39)-across*.16
        radius=.119-.004*i
        bark=r.choice(["564a49","544447","423b44","645455"])
        if lod:
            tree.tube(p,crotch,radius,bark,3,.63)
            tree.tube(crotch,tip,radius*.73,bark,3,.14)
            continue
        tree.tube(p,crotch,radius,bark,6,.67)
        tree.tube(crotch,top,radius*.76,bark,5,.55)
        tree.tube(top,tip,radius*.43,bark,4,.25)
        tree.tube(p+up*radius,crotch+up*radius*.8,radius*.58,"c3cfe0",5,.41)
        for j in range(5):
            root=crotch.lerp(top,.23*j)
            side=1 if j%2 else -1
            branch=root+n*r.uniform(.13,.42)+across*r.uniform(.29,.81)*side+up*r.uniform(.28,.86)
            bud=branch+up*r.uniform(.44,1.27)+across*r.uniform(.08,.37)*side+n*.13
            tree.tube(root,branch,.045,bark,4,.64)
            tree.tube(branch,bud,.029,"574449",4,.26)
            tree.tube(branch.lerp(bud,.34),bud+across*side*.41-up*.26,.017,"4c4041",3,.28)
            tree.tube(branch,bud-n*.38-across*.17,.018,"493942",3,.22)


def flag_pine(name, lod):
    # Krummholz on the exposed ridge, with broken windward twigs, a bent
    # leader and the surviving fans of needles growing downwind.
    tree=Evergreen(name)
    up=Vector((0,0,1))
    trunk=[(0,0,-1.),(.05,.01,.91),(.17,-.14,2.04),(.68,-.06,3.29),
           (1.22,.14,4.13),(1.91,.03,4.66)]
    for i,(p,q) in enumerate(zip(trunk,trunk[1:])):
        tree.tube(p,q,.23-.036*i,"4b3b39",5 if lod else 8,.78)
    for i in range(16):
        r=Random(525+i)
        k=1+i//4
        p=Vector(trunk[k]).lerp(Vector(trunk[k+1]),(i%4)*.24)
        if i%4==2:
            if not lod:
                tip=p+Vector((-.56,.21,.16))
                tree.tube(p,tip,.062,"67524d",5,.29)
                tree.tube(tip,tip+Vector((.22,-.08,.27)),.021,"8a7974",4,.35)
            continue
        a=(i%4-1)*.79+r.uniform(-.34,.34)
        n=Vector((cos(a),sin(a),0))
        across=Vector((-sin(a),cos(a),0))
        span=r.uniform(1.34,2.81)*(1-i*.031)
        end=p+n*span+up*r.uniform(-.37,.33)
        tree.tube(p,end,.088,"493b35",4,.23)
        for j in range(1 if lod else 3):
            center=end.lerp(p,.19*(j+1))+across*(.23*(j-1) if not lod else 0.)
            s=(.96 if lod else r.uniform(.42,.68))
            tree.loft(center,[(-.32,.13,.12),(-.13,s,s*.66),(.12,s*.89,s*.55),
               (.31,s*.64,s*.42),(.4,.12,.11)],
               lambda k,i:["102c2a","194539","cedfea",snow][k],5 if lod else 7,smooth=not lod,fold=.25)
            if not lod:
                for u in range(6):
                    t=center+across*((-1)**u*r.uniform(.12,.38))
                    tree.spray(t,t+n*.62-up*r.uniform(.24,.51),across*.25,"234738")
        if not lod:
            tree.tube(p+up*.08,end+up*.16,.072,snow,5,.55)


for make, label in [(birch,"Birch"),(stone_pine,"StonePine"),(spruce,"Spruce"),
                    (maple,"Maple"),(flag_pine,"FlagPine")]:
    make(label,False)
    make(label+"Far",True)

rock = Part("Granite")
for x,y,z,r in [(0,0,0,1),(.65,-.24,-.32,.71),(-.54,.21,-.25,.73)]:
    shape = [(cos(i*tau/9)*rng.uniform(.75,1.16),sin(i*tau/9)*rng.uniform(.72,1.16),
              rng.uniform(-.25,.18)) for i in range(9)]
    rows = []
    for w,h in [(1,-1),(.98,.16),(.81,.65),(.87,.71),(.71,.92),(.26,1)]:
        rows.append([(x+r*(a*w+.21*h),y+r*b*w,z+r*(h+c*w)) for a,b,c in shape])
    rock.rings(rows, lambda k,i: (rng.choice(["474d59","424050","5b5760","73727a"])
                                   if k<2 else snow),False)

def outcrop():
    # Fractured, tilted strata with wind-blown snow on exposed shoulders.
    crag=Part("Buttress")
    r=Random(721)
    for x,y,w,h in [(0,0,.72,1.0),(.57,.02,.39,.72),(-.61,.06,.44,.81),
                    (.17,.63,.52,.46),(-.23,-.56,.49,.56),(-.61,.54,.32,.29),
                    (.65,.48,.38,.32)]:
        corners=[]
        for i in range(9):
            a=i*tau/9
            corners.append((cos(a)*r.uniform(.87,1.19), sin(a)*r.uniform(.83,1.12),r.uniform(-.12,.12)))
        rows=[]
        for z,width in [(-2.25,1.14),(-.72,1),(-.6,1.16),(-.1,1.05),
                        (.28,.96),(.4,.84),(.45,.93),(.65,.86),(.84,.81),(.88,.84),(.98,.71),(1.02,.27)]:
            row=[]
            for u,v,dz in corners:
                row.append((x+w*(u*width+.20*z),y+w*(v*width-.24*z),h*(z+dz+.21*u)))
            rows.append(row)
        tone=[r.choice(["504952","645d63","564e52","3d3943","766f70"]) for _ in corners]
        crag.rings(rows,lambda k,i: snow if k>=9 else
            tint(tone[i],(.68 if k in (1,5) else 1.)*r.uniform(.77,1.15)), False)


outcrop()

# Meltwater has cut between these leaning slabs. Thin, alternating bands
# of clear ice, compressed firn and trapped bubbles continue across faces.
glacier=surface("Glacial ice",.29,.036)
ice=Part("Serac",material=glacier)
for i,(x,y,w,h) in enumerate([(0,0,.67,1.41),(-.49,-.18,.34,1.12),
    (.52,.24,.59,.63),(.02,-.57,.43,.85),(-.31,.44,.39,.6),(.58,-.49,.27,.48)]):
    r=Random(418+i)
    plan=[(signed(cos(tau*k/8),.55)*r.uniform(.8,1.1),
           signed(sin(tau*k/8),.55)*r.uniform(.65,1.09),r.uniform(-.089,.089)) for k in range(8)]
    rows=[]
    for z,taper in [(-1.5,1.18),(.06,1.07),(.32,1),(.354,1.018),(.47,.95),
                    (.51,.97),(.72,.92),(.78,.91),(.91,.86),(.963,.79),(.998,.74),(1.03,.43)]:
        rows.append([(x+w*(u*taper+.32*z),y+w*(v*taper+.17*z),h*(z+dz*.72+.084*u-.085*v))
                      for u,v,dz in plan])
    bands=["397497","5194ae","75b9c6","458ca9","80c2cf","64b1c6",
           "addbdc","75becc","9ed1da","cde6ee",snow]
    facets=[r.uniform(.76,1.14) for _ in plan]
    ice.rings(rows,lambda k,j:tint(bands[k],facets[j] if k<9 else 1.),False)

for name,c in [("RedGate","ff3419"),("BlueGate","0975fa")]:
    gate = Part(name)
    for x in [-.77,.77]:
        gate.tube((x,0,-.6),(x,0,2.06),.036,c)
        gate.tube((x,0,1.86),(x,0,1.99),.038,white)
    gate.box((0,0,1.28),(1.54,.024,.75),c)
    for i in range(10):
        gate.box((i*.15-.675,0,1.01+(i%2)*.117),(.15,.028,.117),white)
    for s in [-1,1]:
        gate.tube((.17*s,-.02,1.27),(0,-.02,1.49),.044,white)

def lettering(part, text, x,y,z,w,h,paint):
    """Convert type to front-facing triangles in the instanced sign mesh."""
    face = bpy.data.curves.new("Letters",type='FONT')
    face.body,face.align_x,face.resolution_u = text,"CENTER",6
    face.offset=.017
    face.space_character=1.06
    label = bpy.data.objects.new("Layout",face)
    bpy.context.collection.objects.link(label)
    mesh = label.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    pts=[v.co.copy() for v in mesh.vertices]
    l=min(p.x for p in pts)
    r=max(p.x for p in pts)
    b=min(p.y for p in pts)
    t=max(p.y for p in pts)
    for f in mesh.loop_triangles:
        if f.normal.z<.5: continue
        indices=[]
        for i in f.vertices:
            indices.append(len(part.verts))
            part.verts.append((x+w*((pts[i].x-l)/(r-l)-.5),y,z+h*((pts[i].y-b)/(t-b)-.5)))
        part.faces.append(tuple(indices))
        part.colors.append(paint)
        part.smooth.append(False)
    bpy.data.objects.remove(label,do_unlink=True)
    bpy.data.curves.remove(face)


# One portable marker at a time on exposed headwalls. Two-height text,
# a triangular symbol and striped poles keep it readable on the approach.
warning=Part("CliffWarning")
safety="ff7f00"
for s in [-1,1]:
    x=s*1.13
    warning.tube((x,0,-1.2),(x,0,2.46),.056,ink,10)
    for z in (.35,.68,2.37):
        warning.tube((x,0,z-.097),(x,0,z+.097),.058,safety,10)
warning.box((0,-.062,1.677),(3.18,.081,1.41),ink,.024)
warning.box((0,-.11,1.677),(3.078,.027,1.305),safety,.009)
warning.box((.488,-.136,2.005),(2.026,.024,.425),ink,.004)
lettering(warning,"WARNING",.483,-.151,2.005,1.742,.271,white)
lettering(warning,"CLIFF",.479,-.154,1.423,1.876,.56,ink)
for r,y,c in [(.479,-.135,ink),(.368,-.152,"ffc012")]:
    warning.rings([[(-1.015-r,j,1.67-r*.88),(-1.015+r,j,1.67-r*.88),
                    (-1.015,j,1.67+r*.99)] for j in (y,y-.012)],c,False)
lettering(warning,"!",-1.015,-.17,1.588,.095,.383,ink)
for s in [-1,1]:
    for z in (1.069,2.283):
        warning.tube((s*1.486,-.124,z),(s*1.486,-.134,z),.024,slate,8)

for name,panel in [("Start","008867"),("Finish","ed3b18")]:
    arch=Part(name)
    for s in (-1,1):
        x=s*7.1
        arch.tube((x,0,-2.6),(x,0,5.083),.143,slate,12)
        arch.tube((x,0,-1.62),(x,0,2.18),.345,panel,16)
        arch.tube((x,0,1.45),(x,0,1.713),.352,white,16)
        arch.tube((x,0,2.97),(s*5.67,0,4.7),.081,slate)
        for z in (4.21,5.51):
            arch.tube((x,0,z-.29),(x,0,z+.25),.175,metal)
    arch.box((0,0,4.98),(14.76,.406,1.821),ink,.084)
    arch.box((0,-.211,5.028),(14.482,.079,1.495),panel,.024)
    lettering(arch,name.upper(),0,-.26,5.04,4.94 if name=="Start" else 5.21,1.03,white)
    for s in (-1,1):
        if name=="Finish":
            for i in range(6):
                for j in range(3):
                    arch.box((s*(4.49+i*.48),-.268,4.55+j*.48),(.48,.032,.48),
                             ink if (i+j)%2 else white)
        else:
            for i in range(3):
                for j in [-1,1]:
                    x=s*(4.15+i*.879)
                    arch.tube((x,-.261,5.038),(x+s*.444,-.261,5.038+j*.524),.106,white)
        arch.tube((s*7.08,0,5.76),(s*7.08,0,7.32),.041,graphite)
        arch.box((s*7.59,0,6.875),(1.022,.024,.816),panel)

marker = Part("Wand")
marker.tube((0,0,-.36),(0,0,1.45),.036, vermilion)
marker.tube((0,0,1.02),(0,0,1.24),.037, ink)
marker.tube((0,0,1.24),(0,0,1.4),.037, white)
marker.rings([[(0,-.01,1.04),(0,.01,1.04),(0,.01,1.44),(0,-.01,1.44)],
              [(.57,-.01,1.32),(.57,.01,1.32),(.57,.01,1.34),(.57,-.01,1.34)]], red, False)

cab = Part("Gondola",material=enamel)
cab.loft(zero,[(-3.94,1,.72),(-3.83,1.27,.87),(-3.19,1.38,.98),
               (-3.13,1.39,.99),(-2.05,1.32,.93),(-1.97,1.35,.95),(-1.85,1.24,.84)],
         lambda k,i: [ink,red,ink,"24455d",ink,vermilion][k], 16, .48, False)
cab.box((0,0,-1.79),(1.51,1.4,.17),ink,.04)
cab.tube((0,.62,-1.82),(0,.62,-.47),.074,slate)
cab.tube((0,.62,-.47),(0,0,-.01),.074,slate)
cab.box((0,0,0),(.77,.28,.23),ink,.04)
for s in [-1,1]:
    cab.box((0,s*.965,-2.63),(.075,.087,1.15),ink)
    cab.box((0,s*.945,-3.49),(1.82,.09,.072),white)
    for j in [-1,1]:
        cab.tube((s*1.12,j*.8,-3.27),(s*1.09,j*.75,-1.94),.063,ink)

tower = Part("Tower")
tower.tube((0,0,-3),(0,0,1),.34,slate,10,.94)
tower.box((0,0,.84),(.56,7.7,.48),navy)
for s in [-1,1]:
    tower.tube((0,0,-2.65),(0,s*2.4,.84),.13,slate)
    tower.box((0,s*3.25,.45),(2.2,.35,.36),ink)
    for t in [-.81,0,.81]:
        tower.tube((t,s*3.25-.21,.25),(t,s*3.25+.21,.25),.236,slate,12)

for part in parts:
    part.finish()

# Give the authoring file an athletic ready stance. The neutral pose is
# preserved as the bind pose for the independent runtime joint solver.
def pose(name, x=0., y=0., z=0.):
    b = rig.pose.bones[name]
    basis = b.bone.matrix_local.to_quaternion()
    b.rotation_quaternion = basis.inverted() @ Euler((x,y,z)).to_quaternion() @ basis


def fitting():
    rig.pose.bones["Hips"].location = (0,-.103,.092)
    pose("Spine",-.42)
    pose("Head",.33,0,-.35)
    for s,k in sides:
        pose("Thigh"+k,.61,-s*.06)
        pose("Shin"+k,-.968)
        pose("Ski"+k,.358,s*.06)
        pose("Arm"+k,.55,-s*.52)
        pose("Elbow"+k,1.14,s*.40)
        pose("Grip"+k,-2.03,-s*.18)


fitting()
# Bake soft contact shadows into the garment colours. Sample the actual
# kitted figure in its flexed stance, so sleeves hanging at the sides in
# the rest pose don't leave dark bands on the jacket and trousers.
def bake_occlusion():
    from mathutils.bvhtree import BVHTree
    deps = bpy.context.evaluated_depsgraph_get()
    vertices, faces, normals = [], [], []
    skins = (suit,hardware,glass)
    for skin in skins:
        obj = skin.obj.evaluated_get(deps)
        mesh = obj.data
        start = len(vertices)
        vertices.extend(v.co.copy() for v in mesh.vertices)
        normals.extend(v.normal.copy() for v in mesh.vertices)
        faces.extend([start+i for i in f.vertices] for f in mesh.polygons)
    bvh = BVHTree.FromPolygons(vertices,faces)
    rays = 18
    rays_local = [Vector((cos(i*2.39996)*math.sqrt((i+.5)/rays),
                          sin(i*2.39996)*math.sqrt((i+.5)/rays),
                          math.sqrt(1.-(i+.5)/rays))) for i in range(rays)]
    ao = []
    for i,(v,n) in enumerate(zip(vertices,normals)):
        if n.length < .5:
            ao.append(1.)
            continue
        q = n.to_track_quat("Z","Y")
        origin = v+n*.0027
        dark = 0.
        for ray in rays_local:
            _,_,_,dist = bvh.ray_cast(origin,q@ray,.216)
            if dist is not None:
                dark += 1.-dist/.216
        ao.append(max(.28, 1.-.78*dark/rays))
    # Smooth only along connected panels to preserve contact under seams.
    adj = [[] for v in vertices]
    for f in faces:
        for i,a in enumerate(f):
            adj[a].extend((f[i-1],f[(i+1)%len(f)]))
    for _ in range(2):
        ao = [(.42*ao[i]+.58*sum(ao[j] for j in links)/len(links)) if links
              else ao[i] for i,links in enumerate(adj)]
    offset=0
    for skin in skins:
        data=skin.data.color_attributes["Dye"].data
        for i,loop in enumerate(skin.data.loops):
            r,g,b,_=data[i].color
            t=ao[offset+loop.vertex_index]
            data[i].color=(r*t,g*t,b*(.85*t+.15),1.)
        offset+=len(skin.verts)


bake_occlusion()
for b in rig.pose.bones:
    b.rotation_quaternion = (1.,0.,0.,0.)
    b.location = (0.,0.,0.)
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=str(out / "alpine.glb"), export_vertex_color="ACTIVE",
                          export_format="GLB", export_yup=True)

# Authoring view. Export first so the browser gets the unposed skin and armature
# and the mesh origins that the instancing code expects.
scene = bpy.context.scene
scene.name = "Fall Line"
skier = bpy.data.collections.new("Skier | freeride rig")
scenery = bpy.data.collections.new("Mountain | instance library")
studio = bpy.data.collections.new("Studio")
for collection in [skier, scenery, studio]:
    scene.collection.children.link(collection)
layout = {
    "Pine":(-8,5,0), "PineFar":(-13,5,0), "Fir":(-18,5,0), "FirFar":(-23,5,0),
    "Buttress":(26,4,0), "Birch":(-7,13,0), "BirchFar":(-13,13,0), "Spruce":(0,13,0),
    "SpruceFar":(5,13,0),"StonePine":(11,13,0),"StonePineFar":(18,13,0),
    "Start":(-18,-7,0), "Finish":(18,-7,0), "CliffWarning":(7,-4,0),
    "RedGate":(6,0,0), "BlueGate":(8,0,0), "Wand":(10,0,0),
    "Maple":(-7,22,0),"MapleFar":(-14,22,0),"FlagPine":(2,22,0),
    "FlagPineFar":(9,22,0),"Serac":(18,22,0),
    "Granite":(13,0,0), "Tower":(18,0,3), "Gondola":(22,0,4)
}
scene.collection.objects.unlink(rig)
skier.objects.link(rig)
for part in parts:
    obj=part.obj
    scene.collection.objects.unlink(obj)
    if obj.name in layout:
        scenery.objects.link(obj)
        obj.location=layout[obj.name]
    else:
        skier.objects.link(obj)
for mat in [cloth, enamel, lens, matte, bough, glacier]:
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    dye = nodes.new("ShaderNodeVertexColor")
    dye.layer_name = "Dye"
    dye.location = (-830,120)
    pigment = dye.outputs["Color"]
    if mat == bough:
        mix=nodes.new("ShaderNodeMixRGB")
        mix.blend_type="MULTIPLY"
        mix.inputs[0].default_value=1
        mix.location=(-320,60)
        links.new(pigment,mix.inputs[1])
        links.new(nodes.get("Image Texture").outputs["Color"],mix.inputs[2])
        pigment=mix.outputs[0]
    if mat == cloth:
        weave.location = (-830,-120)
        mix = nodes.new("ShaderNodeMixRGB")
        mix.location = (-525,60)
        mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 1
        links.new(pigment, mix.inputs[1])
        links.new(weave.outputs["Color"], mix.inputs[2])
        pigment = mix.outputs[0]
    links.new(pigment, nodes["Principled BSDF"].inputs["Base Color"])

fitting()

def place(data, location, aim):
    obj = bpy.data.objects.new(data.name, data)
    studio.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (Vector(aim) - Vector(location)).to_track_quat("-Z","Y").to_euler()
    return obj

scene.world = bpy.data.worlds.new("Alpine sky")
scene.world.color = (.58,.72,1.)
sun = bpy.data.lights.new("Afternoon sun", "SUN")
sun.energy = 3.6
sun.angle = .085
sun.color = (1.,.82,.64)
place(sun, (4,1,5), zero)
fill = bpy.data.lights.new("Snow bounce", "AREA")
fill.energy = 320
fill.size = 4
place(fill, (-3,-3,3), (0,0,1))
camera = bpy.data.cameras.new("Skier portrait")
camera.lens = 57
scene.camera = place(camera, (-2.6,-4.2,1.8), (0,0,.84))
scene.render.resolution_x = 1440
scene.render.resolution_y = 1080
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            view = area.spaces.active
            view.shading.color_type = 'VERTEX'
            view.region_3d.view_perspective = 'CAMERA'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(Path.cwd() / "scripts/skiing/alpine.blend"), compress=True)
