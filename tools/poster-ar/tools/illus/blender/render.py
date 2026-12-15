# Renders one atom scene (json from scenes.mjs) in the look of the poster's heterostack (build_stack.v6a.py: ball and stick,
# translucent TiO6 octahedra, key/fill/rim area lights, black world) on a transparent film.
#   blender -b -P render.py -- <scene.json> <out.png> [samples]
import bpy, bmesh, json, math, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]
SAMPLES = int(argv[2]) if len(argv) > 2 else 96
S = json.load(open(SRC))
ATOM_SCALE, BOND_R = 1.25, 0.16

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection


def material(name, rgb, rough=0.35, coat=0.0, emit=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*rgb, 1.0)
    b.inputs["Roughness"].default_value = rough
    if "Coat Weight" in b.inputs:
        b.inputs["Coat Weight"].default_value = coat
    if emit > 0:
        b.inputs["Emission Color"].default_value = (*rgb, 1.0)
        b.inputs["Emission Strength"].default_value = emit
    b.inputs["Alpha"].default_value = alpha
    return m


EL = S["elements"]
allpts = []
for li, lay in enumerate(S["layers"]):
    pts = lay["atoms"]
    allpts += [Vector(a["p"]) for a in pts]
    for el in sorted(set(a["el"] for a in pts)):
        r, rgb = EL[el]["r"], EL[el]["c"]
        me = bpy.data.meshes.new("pts")
        me.from_pydata([tuple(a["p"]) for a in pts if a["el"] == el], [], [])
        holder = bpy.data.objects.new("atoms_%d_%s" % (li, el), me)
        holder.instance_type = "VERTS"
        col.objects.link(holder)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=r * ATOM_SCALE)
        sme = bpy.data.meshes.new("sphere")
        bm.to_mesh(sme)
        bm.free()
        for poly in sme.polygons:
            poly.use_smooth = True
        sph = bpy.data.objects.new("sphere_%d_%s" % (li, el), sme)
        sph.data.materials.append(material("mat_" + el, rgb, rough=0.3, coat=0.4))
        col.objects.link(sph)
        sph.parent = holder
    bm = bmesh.new()
    for i, j in lay["bonds"]:
        p, q = Vector(pts[i]["p"]), Vector(pts[j]["p"])
        d = q - p
        if d.length < 1e-6:
            continue
        z = d / d.length
        x = z.cross(Vector((0, 0, 1)) if abs(z.z) < 0.9 else Vector((1, 0, 0))).normalized()
        y = z.cross(x)
        r0 = [bm.verts.new(p + (x * math.cos(2 * math.pi * k / 10) + y * math.sin(2 * math.pi * k / 10)) * BOND_R) for k in range(10)]
        r1 = [bm.verts.new(q + (x * math.cos(2 * math.pi * k / 10) + y * math.sin(2 * math.pi * k / 10)) * BOND_R) for k in range(10)]
        for k in range(10):
            bm.faces.new((r0[k], r0[(k + 1) % 10], r1[(k + 1) % 10], r1[k])).smooth = True
    me = bpy.data.meshes.new("bonds")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("bonds_%d" % li, me)
    ob.data.materials.append(material("mat_bond", (0.45, 0.45, 0.47), rough=0.4))
    col.objects.link(ob)
    if lay["polys"]:
        bm = bmesh.new()
        for tris in lay["polys"]:
            for tri in tris:
                bm.faces.new([bm.verts.new(tuple(p)) for p in tri])
        me = bpy.data.meshes.new("octa")
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new("octa_%d" % li, me)
        ob.data.materials.append(material("mat_octa", (0.25, 0.55, 1.0), rough=0.15, coat=0.6, alpha=0.55))
        col.objects.link(ob)

# glowing markers (vacancy sites)
if S.get("glow"):
    gm = material("mat_glow", (1.0, 0.8, 0.2), emit=12.0)
    for p in S["glow"]:
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.95, location=p, segments=24, ring_count=12)
        o = bpy.context.active_object
        o.data.materials.append(gm)
        bpy.ops.object.shade_smooth()

# a curved arrow round the z axis (the bearing)
if S.get("arrow"):
    A = S["arrow"]
    cu = bpy.data.curves.new("arrow", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.55
    cu.bevel_resolution = 4
    sp = cu.splines.new("POLY")
    a0, a1 = math.radians(A["from"]), math.radians(A["to"])
    n = 40
    sp.points.add(n - 1)
    for k in range(n):
        t = a0 + (a1 - a0) * k / (n - 1)
        sp.points[k].co = (A["r"] * math.cos(t), A["r"] * math.sin(t), A["z"], 1)
    ob = bpy.data.objects.new("arrow", cu)
    am = material("mat_arrow", (0.25, 0.82, 1.0), emit=2.5)
    ob.data.materials.append(am)
    col.objects.link(ob)
    tip = Vector((A["r"] * math.cos(a1), A["r"] * math.sin(a1), A["z"]))
    tan = Vector((-math.sin(a1), math.cos(a1), 0))
    bpy.ops.mesh.primitive_cone_add(radius1=1.6, radius2=0, depth=3.4, location=tip + tan * 1.6)
    cone = bpy.context.active_object
    cone.rotation_euler = tan.to_track_quat("Z", "Y").to_euler()
    cone.data.materials.append(am)
    allpts += [Vector((A["r"] * math.cos(t), A["r"] * math.sin(t), A["z"])) for t in (a0, a1, (a0 + a1) / 2)]

# orthographic camera from azimuth/elevation, fitted to the atoms
az, el = math.radians(S["az"]), math.radians(S["el"])
fwd = -Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))
right = fwd.cross(Vector((0, 0, 1))).normalized()
up = right.cross(fwd)
c = sum(allpts, Vector()) / len(allpts)
us = [(p - c).dot(right) for p in allpts]
vs = [(p - c).dot(up) for p in allpts]
cu_, cv_ = (max(us) + min(us)) / 2, (max(vs) + min(vs)) / 2
target = c + right * cu_ + up * cv_
RX, RY = S["res"]
span = max((max(us) - min(us) + 6) / RX * RX, (max(vs) - min(vs) + 6) * RX / RY)
cd = bpy.data.cameras.new("cam")
cd.type = "ORTHO"
cd.ortho_scale = span
cd.clip_end = 2000
cam = bpy.data.objects.new("cam", cd)
cam.location = target - fwd * 400
cam.rotation_euler = fwd.to_track_quat("-Z", "Y").to_euler()
col.objects.link(cam)
scene.camera = cam


def area(name, loc, energy, size, rgb=(1, 1, 1)):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy, ld.size, ld.color = energy, size, rgb
    ob = bpy.data.objects.new(name, ld)
    ob.location = target + Vector(loc)
    ob.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    col.objects.link(ob)


area("key", (-60, -70, 90), 9.0e4, 40)
area("fill", (80, -30, 40), 2.5e4, 50, (0.85, 0.9, 1.0))
area("rim", (20, 90, 60), 3.0e4, 30)
world = bpy.data.worlds.new("world")
scene.world = world
world.use_nodes = True
world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.0

scene.render.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            for d in prefs.devices:
                d.use = d.type != "CPU"
            if any(d.use for d in prefs.devices):
                scene.cycles.device = "GPU"
                print("render device:", backend)
                break
        except Exception:
            pass
except Exception as e:
    print("GPU setup failed, CPU:", e)
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = RX, RY
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("written", OUT)
