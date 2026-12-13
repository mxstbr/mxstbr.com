"""Shared Blender mesh building tools. The scene must be reset before importing."""
from math import sin, cos, pi, tau
import bpy
from mathutils import Vector


def surface(name, roughness, metallic=0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return material


matte = surface("Powder", .84)
cloth = surface("Woven ripstop", .76)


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
