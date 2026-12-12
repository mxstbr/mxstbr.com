"""Run from repo root: blender -b --factory-startup --python scripts/skiing/models.py"""
from math import cos, sin, pi, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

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
    """Batch all geometry on each rigid joint. Rings describe cut-and-sewn panels."""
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
body = Part("Body", origin=(0, 0, .965), material=cloth)
body.loft(zero, [(-.095,.19,.132),(-.085,.218,.148),(-.056,.219,.15),
                 (-.04,.229,.164),(.012,.24,.166),(.043,.226,.16),
                 (.075,.235,.157),(.17,.216,.154),(.27,.223,.157),
                 (.355,.257,.161),(.425,.251,.155),(.47,.245,.141),
                 (.506,.206,.125),(.53,.123,.112)],
          lambda k,i: [ink, darkred, red, vermilion, red, darkred, red,
                       red, red, vermilion, vermilion, red, darkred][k], 24, .83, fold=.028)
body.ball((0,0,-.065), (.198,.144,.119), navy, power=.8)
body.box((0,.162,.24), (.014,.014,.53), ink)
body.loft((0,0,.49), [(-.025,.138,.137),(.035,.169,.172),(.103,.153,.151)],
          darkred, 20)
# Folded storm hood and piped rim
for y,z,w,d,h,c in [(-.122,.432,.214,.113,.113,darkred),
                      (-.13,.457,.219,.121,.107,red),
                      (-.12,.497,.221,.118,.076,vermilion),
                      (-.114,.526,.188,.109,.055,ink)]:
    body.ball((0,y,z), (w,d,h), c, 20, .78)

pack = Part("Pack", body, material=cloth)
pack.ball((0,-.189,.189), (.167,.101,.248), ink, 20, .52)
pack.ball((0,-.229,.212), (.144,.084,.206), navy, 20, .62)
pack.ball((0,-.293,.169), (.112,.035,.127), slate, 16, .5)
pack.box((0,-.328,.172), (.146,.008,.091), ink, .003)
# Mountain patch
for x,z,w,h in [(-.024,.152,.036,.044),(.022,.152,.026,.029)]:
    for s in [-1, 1]:
        pack.tube((x+s*w,-.335,z), (x,-.335,z+h), .006, white)
for s in [-1,1]:
    pack.tube((s*.117,-.286,.028), (s*.126,-.29,.352), .008, gold)
    pack.tube((s*.112,-.29,.355), (s*.11,-.31,.309), .01, vermilion)
    pack.tube((s*.152,-.19,.39), (s*.161,.09,.458), .037, ink)
    pack.tube((s*.16,.09,.458), (s*.13,.154,.19), .028, navy)
    for z in [.079, .259]:
        pack.box((s*.15,-.239,z), (.052,.099,.031), ink, .008)
        pack.box((s*.138,-.296,z), (.046,.016,.039), slate, .005)
    pack.box((s*.055,-.316,.32), (.017,.008,.049), white, .004)

head = Part("Head", body, (0,.025,.565), enamel)
head.ball((0,0,.042), (.145,.15,.181), ink, 24)
# Vented shell, rubber edge, goggle band, rear clasp and mirror visor
head.loft(zero, [(.036,.147,.165),(.052,.166,.182),(.066,.17,.184),
                 (.145,.174,.19),(.18,.168,.181),(.217,.153,.165),
                 (.256,.115,.129),(.276,.078,.084),(.287,.012,.016)],
          lambda k,i: ink if k<2 else (gold if k>2 else "e77c03"), 32)
head.loft(zero, [(.079,.17,.188),(.084,.177,.192),(.132,.178,.194),(.137,.171,.19)],
          lambda k,i: ink if k==1 else slate, 32)
head.box((0,-.193,.116), (.045,.014,.102), ink,.005)
head.box((0,-.202,.12), (.022,.006,.041), slate)
for s in [-1,1]:
    head.ball((s*.141,.021,.043), (.026,.066,.074), navy)
    for i in range(3):
        head.ball((s*.056,(i-1)*.056,.279-(i-1)**2*.011),(.009,.022,.006), ink)
        head.tube((s*.166,-.085+.018*i,.091), (s*.169,-.065+.018*i,.124),.005,white)
head.ball((0,.127,.096), (.173,.079,.084), ink, 24,.72)
glass = Part("Visor", head, material=lens)
glass.loft((0,.134,.099), [(-.065,.12,.057),(-.052,.145,.068),(-.012,.17,.077),
                            (.031,.168,.079),(.056,.151,.071),(.065,.116,.061)],
           lambda k,i: ["a43b54","ff5c13","ff9a00","ffe29a","fffbee"][k], 24, .83)

for s, suffix in [(-1,"L"), (1,"R")]:
    arm = Part("Arm"+suffix, body, (s*.245,0,.422), cloth)
    arm.loft(zero, [(-.343,.064,.071),(-.307,.09,.094),(-.28,.097,.093),
                   (-.245,.085,.093),(-.21,.095,.1),(-.174,.094,.102),
                   (-.145,.092,.102),(-.121,.096,.103),(-.084,.099,.104),
                   (-.03,.106,.118),(.035,.099,.094),(.074,.071,.073),(.09,.025,.027)],
             lambda k,i: [darkred,red,darkred,red,vermilion,white,ink,white,
                          vermilion,red,red,vermilion][k], 16, fold=.026)
    arm.box((s*.096,-.01,-.054),(.009,.065,.058), ink,.003)
    arm.box((s*.102,-.01,-.054),(.004,.042,.012), white)
    hand = Part("Hand"+suffix, arm, (0,0,-.31), cloth)
    hand.loft(zero, [(-.264,.062,.063),(-.225,.079,.079),(-.206,.083,.08),
                    (-.174,.082,.083),(-.11,.08,.084),(-.075,.09,.092),
                    (-.052,.08,.081),(-.025,.093,.097),(.044,.072,.076)],
              lambda k,i: [ink,navy,red,red,vermilion,darkred,red,red][k], 16, fold=.03)
    hand.ball((0,.012,-.301),(.069,.067,.092), ink, 16,.77)
    hand.ball((-s*.051,.041,-.291), (.032,.047,.053), navy)
    pole = Part("Pole"+suffix, hand, (0,.025,-.304), enamel)
    pole.tube((0,0,.095),(0,0,-.125),.023,ink)
    pole.tube((0,0,-.11),(0,0,-1.14),.012,slate,8,.6)
    for a,b,c in [(.14,.31,gold),(.31,.36,white),(.36,.39,red),(.91,1.06,gold)]:
        pole.tube((0,0,-a),(0,0,-b),.0125,c)
    pole.tube((0,0,-1.064),(0,0,-1.051),.066,ink,12)
    pole.tube((0,0,-1.12),(0,0,-1.174),.012,metal,8,.45)

    shin = Part("Shin"+suffix, origin=(s*.175,0,.139), material=cloth)
    shin.loft(zero, [(-.012,.065,.077),(.052,.079,.086),(.078,.095,.1),(.09,.102,.104),
                    (.13,.107,.111),(.15,.097,.108),(.198,.112,.12),(.284,.109,.106),
                    (.322,.104,.108),(.347,.101,.101),(.39,.113,.111),(.46,.095,.107)],
              lambda k,i: [ink,ink,slate,ink,navy,navy,navy,navy,slate,navy,navy][k],
              16, .88, fold=.045)
    thigh = Part("Thigh"+suffix, shin, (0,0,.427), cloth)
    thigh.loft(zero, [(-.082,.066,.071),(-.047,.107,.103),(0,.118,.12),
                      (.071,.11,.122),(.09,.119,.116),(.126,.111,.128),
                      (.26,.127,.138),(.411,.119,.124),(.464,.083,.089)],
               lambda k,i: navy if k not in (2,4) else "273650", 16, .89, fold=.035)
    thigh.box((s*.112,0,.224), (.044,.155,.162),navy,.019)
    thigh.box((s*.136,0,.285), (.007,.142,.009),ink)
    thigh.box((s*.14,-.062,.273), (.007,.017,.035), gold)
    boot = Part("Ski"+suffix, origin=(s*.175,0,0), material=enamel)
    boot.box((0,.011,.062), (.122,.351,.047), ink,.01)
    boot.ball((0,.018,.124), (.072,.162,.078), "ff6420", 16,.7)
    boot.ball((0,.016,.177), (.076,.094,.102), ink, 16,.68)
    boot.box((0,-.099,.155),(.077,.026,.12),red,.008)
    for y in [-.192,.196]:
        boot.box((0,y,.073),(.11,.098,.084 if y<0 else .06),navy,.012)
        boot.box((0,y,.117 if y<0 else .104),(.086,.06,.021),metal,.005)
    for z in [.156,.2]:
        boot.box((0,.087,z),(.144,.037,.017),metal)
    # Laminated sidecut, rocker, steel edges and diagonal topsheet graphics
    rows = []
    sections = [(-.887,.037,.115),(-.851,.073,.088),(-.78,.075,.042),
                (-.68,.074,.026),(-.625,.073,.026),(-.575,.072,.026),
                (-.53,.071,.026),(-.51,.07,.026),(-.38,.064,.026),
                (0,.056,.03),(.37,.067,.026),(.69,.077,.026),(.78,.078,.035),
                (.83,.077,.051),(.93,.071,.105),(.984,.044,.164),(1,.019,.184)]
    pattern = [ink,red,vermilion,white,ink,white,ink,navy,ink,ink,red,white,gold,red,ink,ink]
    for k,(y,w,z) in enumerate(sections):
        rows.append([(x,y+(x*.68 if k in (4,5,6,7,8,11,12) else 0),z+h)
                     for x,h in [(-w,.008),(w,.008),(w,-.017),(-w,-.017)]])
    boot.rings(rows, lambda k,i: pattern[k] if i==0 else (ink if i==2 else "ff4714"), False)

snow = "fffefa"
def fir(name, heavy, lod):
    tree = Part(name)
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
                    if snowy else tint(needles, (.6 if b<3 else 1.14))), False)
            drop = .37*length
            if not lod:
                branch([(0,.6,1,.17),(.45,1.06,1.17,-drop*.46),(.88,.75,.54,-drop),
                        (1.04,.04,.06,-drop-.18)],False)
                for s in [-1,1]:
                    tree.tube((length*.48*cos(a),length*.48*sin(a),base-.18),
                              (length*.96*cos(a+s*.35),length*.96*sin(a+s*.35),base-drop-.27),
                              w*.45,needles,4,.03)
            elif not heavy:
                branch([(0,.35,.95,.25),(.59,1,1,-drop*.76),(1,.06,.14,-drop-.1)],False)
            if heavy or rng.random()<.82 or i==levels-1:
                branch([(0,.52,1,.55),(.57,1,1.05,h*.96-drop*.44),(.92,.7,.74,h*.82-drop),
                        (1.04,.12,.17,h*.58-drop-.12)],True)
    tree.loft((0,0,8.26), [(-.6,.34,.35),(0,.44,.47),(.5,.29,.26),(.99,.03,.02)],
              snow, 7, smooth=False)


for heavy in [False,True]:
    for lod in [False,True]:
        fir(("Fir" if heavy else "Pine")+("Far" if lod else ""),heavy,lod)

rock = Part("Granite")
for x,y,z,r in [(0,0,0,1),(.65,-.24,-.32,.71),(-.54,.21,-.25,.73)]:
    shape = [(cos(i*tau/9)*rng.uniform(.75,1.16),sin(i*tau/9)*rng.uniform(.72,1.16),
              rng.uniform(-.25,.18)) for i in range(9)]
    rows = []
    for w,h in [(1,-1),(.98,.16),(.81,.65),(.87,.71),(.71,.92),(.26,1)]:
        rows.append([(x+r*(a*w+.21*h),y+r*b*w,z+r*(h+c*w)) for a,b,c in shape])
    rock.rings(rows, lambda k,i: (rng.choice(["474d59","424050","5b5760","73727a"])
                                   if k<2 else snow),False)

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
bpy.ops.export_scene.gltf(filepath=str(out / "alpine.glb"), export_vertex_color="ACTIVE",
                          export_format="GLB", export_yup=True)

# Authoring view. Export first so the browser gets the unposed joint hierarchy
# and the mesh origins that the instancing code expects.
scene = bpy.context.scene
scene.name = "Fall Line"
skier = bpy.data.collections.new("Skier | rigid joints")
scenery = bpy.data.collections.new("Mountain | instance library")
studio = bpy.data.collections.new("Studio")
for collection in [skier, scenery, studio]:
    scene.collection.children.link(collection)
layout = {
    "Pine":(-8,5,0), "PineFar":(-13,5,0), "Fir":(-18,5,0), "FirFar":(-23,5,0),
    "RedGate":(6,0,0), "BlueGate":(8,0,0), "Wand":(10,0,0),
    "Granite":(13,0,0), "Tower":(18,0,3), "Gondola":(22,0,4)
}
for part in parts:
    obj=part.obj
    scene.collection.objects.unlink(obj)
    if obj.name in layout:
        scenery.objects.link(obj)
        obj.location=layout[obj.name]
    else:
        skier.objects.link(obj)
for mat in [cloth, enamel, lens, matte]:
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    dye = nodes.new("ShaderNodeVertexColor")
    dye.layer_name = "Dye"
    dye.location = (-830,120)
    pigment = dye.outputs["Color"]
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

body.obj.location = (0,-.048,.939)
body.obj.rotation_euler.x = -.32
head.obj.rotation_euler = (.24,0,.58)
for s,k in [(-1,"L"),(1,"R")]:
    bpy.data.objects["Shin"+k].rotation_euler.x = -.295
    bpy.data.objects["Thigh"+k].rotation_euler.x = .72
    bpy.data.objects["Arm"+k].rotation_euler = (.25,-s*.45,0)
    bpy.data.objects["Hand"+k].rotation_euler.x = 1.05
    bpy.data.objects["Pole"+k].rotation_euler.x = -1.82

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
