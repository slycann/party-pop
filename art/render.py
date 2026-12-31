"""Models and renders all of Party Pop's art in Blender. Run with:  npm run art [names...]

Every object is built here in code, so there is no .blend file to keep.

skin-*   how a water balloon of each color catches the light, on a perfect ball. src/render/balloons.ts
         wraps it onto each balloon's live, squishing shape.
knot-*   the tied neck.
others   ordinary pictures. Power-ups fit a circle of radius 1, and their pictures cover FRAME units
         each way from the center.
"""

import math
import random
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Vector

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "art"
ICONS = ROOT / "public" / "icons"
FRAME = 1.34

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
DRAFT = "--draft" in args
ONLY = [a for a in args if not a.startswith("--")]

COLORS = {
    "pink": "#ff1f7a",
    "yellow": "#ffc400",
    "blue": "#0a8dff",
    "green": "#14c247",
    "purple": "#8a2bff",
    "orange": "#ff6200",
    "aqua": "#3fe9e2",
}


def lin(hex_color):
    """'#rrggbb' to Blender's linear color."""
    c = [int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1.0]


# --- scene -----------------------------------------------------------------------------------


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == "METAL"
        s.cycles.device = "GPU"
    except Exception as err:  # no GPU: slower, same picture
        print("Rendering on the CPU:", err)
    s.cycles.samples = 24 if DRAFT else 128
    try:
        s.cycles.use_denoising = True
        s.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception as err:
        print("No denoiser:", err)
        s.cycles.use_denoising = False
        s.cycles.samples = 48 if DRAFT else 400
    s.render.film_transparent = True
    s.cycles.film_transparent_glass = False
    s.view_settings.view_transform = "Standard"  # AgX would wash out the party colors
    s.render.image_settings.file_format = "WEBP"
    s.render.image_settings.color_mode = "RGBA"
    s.render.image_settings.quality = 90
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background") or w.node_tree.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.75, 0.8, 1.0, 1)
    bg.inputs["Strength"].default_value = 0.55
    return s


def light(loc, size, power, color=(1, 1, 1), look=(0, 0, 0)):
    d = bpy.data.lights.new("area", "AREA")
    d.shape = "RECTANGLE"
    d.size, d.size_y = size
    d.energy = power
    d.color = color
    o = bpy.data.objects.new("area", d)
    o.location = loc
    o.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(o)


def studio(k=1.0):
    light((-2.6, -4.2, 3.6), (1.9, 1.5), 330 * k)  # big soft window, upper left: the main shine
    light((4.0, -3.0, 0.5), (1.0, 3.0), 70 * k, (1.0, 0.85, 0.95))
    light((1.5, 3.0, -3.2), (3.0, 1.5), 160 * k, (1.0, 0.8, 0.9))  # from behind and below: a glowing rim


def camera(half_w, half_h=None, px=256, center=(0, 0)):
    half_h = half_h or half_w
    s = bpy.context.scene
    c = bpy.data.cameras.new("cam")
    c.type = "ORTHO"
    c.ortho_scale = 2 * max(half_w, half_h)
    o = bpy.data.objects.new("cam", c)
    o.location = (center[0], -20, center[1])
    o.rotation_euler = (math.pi / 2, 0, 0)
    bpy.context.collection.objects.link(o)
    s.camera = o
    big = max(half_w, half_h)
    s.render.resolution_x = round(px * half_w / big)
    s.render.resolution_y = round(px * half_h / big)
    s.render.resolution_percentage = 100


def shoot(name, folder=OUT, fmt="WEBP"):
    s = bpy.context.scene
    s.render.image_settings.file_format = fmt
    ext = {"WEBP": ".webp", "PNG": ".png"}[fmt]
    folder.mkdir(parents=True, exist_ok=True)
    s.render.filepath = str(folder / (name + ext))
    bpy.ops.render.render(write_still=True)
    print("rendered", name)


# --- materials -------------------------------------------------------------------------------


def material(color, rough=0.25, coat=0.0, metal=0.0, glow=0.0, sss=0.0):
    m = bpy.data.materials.new("m")
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    c = lin(color) if isinstance(color, str) else color
    b.inputs["Base Color"].default_value = c
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.04
    b.inputs["Emission Color"].default_value = c
    b.inputs["Emission Strength"].default_value = glow
    if sss:
        b.inputs["Subsurface Weight"].default_value = sss
        b.inputs["Subsurface Radius"].default_value = (1, 1, 1)
        b.inputs["Subsurface Scale"].default_value = 0.3
    return m, b


def painted(pixels, **kw):
    """A material colored by a picture (rows from the bottom up), laid out by the object's UVs."""
    m, b = material("#ffffff", **kw)
    h, w = pixels.shape[:2]
    img = bpy.data.images.new("paint", w, h, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.asarray(pixels, dtype=np.float32).ravel())
    t = m.node_tree
    tex = t.nodes.new("ShaderNodeTexImage")
    tex.image = img
    t.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    t.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
    return m


# --- shapes ----------------------------------------------------------------------------------


def mesh_object(name, verts, faces, mat, smooth=True, uvs=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    if uvs is not None:
        layer = me.uv_layers.new(name="uv")
        for loop in me.loops:
            layer.data[loop.index].uv = uvs[loop.vertex_index]
    me.materials.append(mat)
    me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o


def lathe(profile, mat, seg=96, uvs=False, name="lathe"):
    """Spins a list of (radius, z) points around the z axis. UVs: u goes around from the back, v up."""
    verts, faces, uv = [], [], []
    n = len(profile)
    for i in range(seg + 1):
        a = 2 * math.pi * i / seg + math.pi / 2  # seam at the back (+y)
        for j, (r, z) in enumerate(profile):
            verts.append((r * math.cos(a), r * math.sin(a), z))
            uv.append((i / seg, j / (n - 1)))
    for i in range(seg):
        for j in range(n - 1):
            a = i * n + j
            faces.append((a, a + n, a + n + 1, a + 1))
    return mesh_object(name, verts, faces, mat, uvs=uv if uvs else None)


def ball(r, loc, mat, squash=(1, 1, 1)):
    prof = [(max(1e-4, r * math.cos(t)), r * math.sin(t)) for t in np.linspace(-math.pi / 2, math.pi / 2, 33)]
    o = lathe(prof, mat, 48, name="ball")
    o.location = loc
    o.scale = squash
    return o


def tube(points, r, mat, cyclic=False):
    c = bpy.data.curves.new("tube", "CURVE")
    c.dimensions = "3D"
    c.bevel_depth = r
    c.bevel_resolution = 6
    c.use_fill_caps = True
    sp = c.splines.new("POLY")
    sp.points.add(len(points) - 1)
    for p, q in zip(sp.points, points):
        p.co = (*q, 1)
    sp.use_cyclic_u = cyclic
    sp.use_smooth = True
    c.materials.append(mat)
    o = bpy.data.objects.new("tube", c)
    bpy.context.collection.objects.link(o)
    return o


def ribbon(points, width_vec, mat, thick=0.012):
    """A flat strip that follows points, as wide as width_vec."""
    w = Vector(width_vec) / 2
    verts, faces = [], []
    for p in points:
        verts += [Vector(p) - w, Vector(p) + w]
    for i in range(len(points) - 1):
        faces.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
    o = mesh_object("ribbon", verts, faces, mat)
    m = o.modifiers.new("solid", "SOLIDIFY")
    m.thickness = thick
    return o


def rounded_box(size, loc, mat, bevel=0.06):
    x, y, z = (s / 2 for s in size)
    v = [(a, b, c) for a in (-x, x) for b in (-y, y) for c in (-z, z)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = mesh_object("box", v, f, mat, smooth=True)
    m = o.modifiers.new("bevel", "BEVEL")
    m.width = bevel
    m.segments = 6
    m.harden_normals = True
    o.location = loc
    return o


def group(objs, rot=(0, 0, 0), loc=(0, 0, 0), scale=1.0):
    """Turns, moves and sizes several objects as one."""
    e = bpy.data.objects.new("group", None)
    bpy.context.collection.objects.link(e)
    bpy.context.view_layer.update()
    for o in objs:
        if o.parent is None:
            o.parent = e
    e.rotation_euler = Euler([math.radians(a) for a in rot])
    e.location = loc
    e.scale = (scale,) * 3
    return e


# --- water balloons --------------------------------------------------------------------------


def water(color, clear=0.5):
    """Thin wet rubber full of water: see-through, shiny, and glowing where light gathers at the bottom."""
    m = bpy.data.materials.new("water")
    m.use_nodes = True
    t = m.node_tree
    b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = 0.06
    b.inputs["IOR"].default_value = 1.33
    b.inputs["Transmission Weight"].default_value = clear
    b.inputs["Coat Weight"].default_value = 1.0
    b.inputs["Coat Roughness"].default_value = 0.02
    if isinstance(color, str):
        rgb = t.nodes.new("ShaderNodeRGB")
        rgb.outputs[0].default_value = lin(color)
        source = rgb.outputs[0]
    else:
        source = color(t)
    # You look through more water and rubber near the edge and the top, so the color gets deeper there.
    edge, high, deep = t.nodes.new("ShaderNodeLayerWeight"), t.nodes.new("ShaderNodeNewGeometry"), t.nodes.new("ShaderNodeMapRange")
    split, both = t.nodes.new("ShaderNodeSeparateXYZ"), t.nodes.new("ShaderNodeMath")
    edge.inputs["Blend"].default_value = 0.42
    both.operation = "MULTIPLY_ADD"
    both.inputs[1].default_value = 0.3
    deep.inputs["From Min"].default_value, deep.inputs["From Max"].default_value = 0.1, 1.0
    deep.inputs["To Min"].default_value, deep.inputs["To Max"].default_value = 1.0, 0.0 if clear < 0.8 else 0.75
    t.links.new(high.outputs["Normal"], split.inputs[0])
    t.links.new(split.outputs["Z"], both.inputs[0])
    t.links.new(edge.outputs["Facing"], both.inputs[2])
    t.links.new(both.outputs[0], deep.inputs["Value"])
    shade = t.nodes.new("ShaderNodeVectorMath")
    shade.operation = "MULTIPLY_ADD"
    t.links.new(source, shade.inputs[0])
    lift = t.nodes.new("ShaderNodeMapRange")
    lift.inputs["To Min"].default_value, lift.inputs["To Max"].default_value = 0.42, 1.0
    t.links.new(deep.outputs["Result"], lift.inputs["Value"])
    t.links.new(lift.outputs["Result"], shade.inputs[1])
    t.links.new(shade.outputs[0], b.inputs["Base Color"])
    # Light bends through the water and pools on the side away from the lamp.
    geo, dot, ramp = t.nodes.new("ShaderNodeNewGeometry"), t.nodes.new("ShaderNodeVectorMath"), t.nodes.new("ShaderNodeMapRange")
    dot.operation = "DOT_PRODUCT"
    dot.inputs[1].default_value = Vector((0.42, -0.25, -0.87)).normalized()
    ramp.interpolation_type = "SMOOTHSTEP"
    ramp.inputs["From Min"].default_value, ramp.inputs["From Max"].default_value = -0.15, 0.95
    ramp.inputs["To Min"].default_value, ramp.inputs["To Max"].default_value = 0.16, 0.85
    t.links.new(geo.outputs["Normal"], dot.inputs[0])
    t.links.new(dot.outputs["Value"], ramp.inputs["Value"])
    t.links.new(ramp.outputs["Result"], b.inputs["Emission Strength"])
    t.links.new(source, b.inputs["Emission Color"])
    return m


def rainbow(t):
    """Soft bands of six colors, for the material above."""
    co, sep, ramp = t.nodes.new("ShaderNodeTexCoord"), t.nodes.new("ShaderNodeSeparateXYZ"), t.nodes.new("ShaderNodeValToRGB")
    mix = t.nodes.new("ShaderNodeVectorMath")
    mix.operation = "DOT_PRODUCT"
    mix.inputs[1].default_value = (-0.2, 0, -0.47)
    add = t.nodes.new("ShaderNodeMath")
    add.inputs[1].default_value = 0.5
    names = ["pink", "orange", "yellow", "green", "blue", "purple"]
    r = ramp.color_ramp
    r.interpolation = "EASE"
    while len(r.elements) < 6:
        r.elements.new(0.5)
    for i, (e, n) in enumerate(zip(r.elements, names)):
        e.position, e.color = 0.06 + i * 0.176, lin(COLORS[n])
    t.links.new(co.outputs["Object"], mix.inputs[0])
    t.links.new(mix.outputs["Value"], add.inputs[0])
    t.links.new(add.outputs[0], ramp.inputs[0])
    return ramp.outputs[0]


def skin(name):
    """The material for a color, "rainbow", or the clear balloon power-ups float in."""
    if name == "rainbow":
        return water(rainbow, 0.35)
    if name == "clear":
        return water("#dff4ff", 0.9)
    return water(COLORS[name])


def pool_light(name):
    """Softer, larger windows than the studio, and a dim room, so the water's own depth shows."""
    light((-2.3, -3.6, 3.4), (2.9, 1.7), 270)
    light((3.6, -2.4, 1.2), (0.7, 2.6), 26, (0.9, 0.95, 1))
    light((1.7, 2.6, -3.0), (2.6, 1.2), 70)
    room = bpy.context.scene.world.node_tree.nodes["Background"]
    room.inputs["Strength"].default_value = 0.5
    if name in COLORS:  # reflections of its own color, so the edges stay vivid instead of going gray
        room.inputs["Color"].default_value = [0.25 + 0.75 * x for x in lin(COLORS[name])[:3]] + [1]


def sphere():
    """Just the shading, on a perfect ball. The game wraps it onto each balloon's live shape."""
    prof = [(max(1e-4, math.cos(t)), math.sin(t)) for t in np.linspace(-math.pi / 2, math.pi / 2, 97)]
    return lambda mat: lathe(prof, mat, 160)


def knot_parts(name):
    """The tied neck on top: a short twist with a rolled lip. Its base is at the origin."""
    m, _ = material(COLORS.get(name, "#cfeeff" if name == "clear" else COLORS["pink"]), rough=0.18, coat=1.0, glow=0.18)
    body = lathe([(0.17, -0.1), (0.115, 0.0), (0.085, 0.06), (0.12, 0.1), (0.125, 0.14), (0.085, 0.185), (0.1, 0.235), (0.175, 0.3), (0.19, 0.32)], m, 64)
    lip = tube([(0.185 * math.cos(a), 0.185 * math.sin(a), 0.325) for a in np.linspace(0, 2 * math.pi, 49)[:-1]], 0.034, m, cyclic=True)
    return [body, lip]


def water_balloon(name, sag=0.0):
    """A whole balloon for the bigger pictures: plump at the bottom, tied at the top. Body radius about 1."""
    prof = []
    for t in np.linspace(-math.pi / 2, math.pi / 2, 81):
        r, z = math.cos(t), math.sin(t)
        r *= 1 + 0.05 * -z + 0.06 * sag
        z = z * (1 - 0.1 * sag) + 0.14 * math.exp(-((r / 0.3) ** 2)) * (z > 0)
        if z < 0:
            z = max(z, -1 + 0.16 * sag)
        prof.append((max(1e-4, r), z))
    body = lathe(prof, skin(name), 128)
    knot = group(knot_parts(name), loc=(0, 0, 1.1 - 0.1 * sag))
    return [body, knot]


# --- power-ups (each fits a circle of radius 1) ----------------------------------------------


def gold():
    return material("#ffb300", rough=0.2, metal=1.0, coat=0.3, glow=0.05)[0]


def bomb(color):
    dark = material("#1c1440", rough=0.18, coat=1.0)[0]
    c = material(COLORS[color], rough=0.3, coat=1.0, glow=0.75)[0]
    parts = [ball(0.8, (0, 0, 0), dark)]
    # A big star on the front, wrapped onto the ball, in the color it will pop.
    ring, pts = [], 10
    for i in range(pts):
        a = math.pi * i / 5
        for f in np.linspace(0, 1, 12, endpoint=False):
            r0, r1 = (0.56, 0.27) if i % 2 == 0 else (0.27, 0.56)
            p0 = Vector((r0 * math.sin(a), r0 * math.cos(a)))
            p1 = Vector((r1 * math.sin(a + math.pi / 5), r1 * math.cos(a + math.pi / 5)))
            ring.append(p0.lerp(p1, f))
    verts = [(0, -0.83, 0)]
    faces = []
    layers = 14
    for k in range(1, layers + 1):
        for p in ring:
            q = p * (k / layers)
            verts.append((q.x, -math.sqrt(max(0, 0.83**2 - q.x**2 - q.y**2)), q.y))
    n = len(ring)
    for i in range(n):
        faces.append((0, 1 + i, 1 + (i + 1) % n))
        for k in range(layers - 1):
            a, b = 1 + k * n + i, 1 + k * n + (i + 1) % n
            faces.append((a, a + n, b + n, b))
    s = mesh_object("star", verts, faces, c)
    s.modifiers.new("solid", "SOLIDIFY").thickness = 0.05
    parts.append(s)
    cap = lathe([(0.001, 0.0), (0.24, 0.0), (0.26, 0.03), (0.26, 0.17), (0.23, 0.2), (0.001, 0.2)], gold(), 48)
    cap.location = (0, 0, 0.74)
    fuse = [(0.16 * math.sin(t * 2.6) + 0.2 * t, 0, 0.92 + 0.26 * t) for t in np.linspace(0, 1, 24)]
    rope = tube(fuse, 0.045, material("#f3e2c0", rough=0.8)[0])
    tip = Vector(fuse[-1])
    spark = [ball(0.085, tip, material("#fff3b0", glow=6)[0])]
    for i in range(9):
        a = 2 * math.pi * i / 9
        ln = 0.24 if i % 2 else 0.16
        spark.append(tube([tip + Vector((math.cos(a), 0, math.sin(a))) * 0.1, tip + Vector((math.cos(a), 0, math.sin(a))) * ln], 0.022, material("#ffb000", glow=5)[0]))
    top = group([cap, rope, *spark], rot=(0, 18, 0))
    return group([*parts, top], loc=(-0.06, 0, -0.14), scale=1.02)


def striped(cols, turns, bands, size=512, dots=False):
    """Spiral stripes for cones: u around, v up."""
    u, v = np.meshgrid(np.linspace(0, 1, size), np.linspace(0, 1, size))
    i = np.floor((u * turns + v * bands) % 1 * len(cols)).astype(int) % len(cols)
    return np.array([lin(c) for c in cols])[i]


def popper():
    cone = lathe([(0.001, -1.0), (0.07, -0.99), (0.1, -0.95), (0.4, 0.1), (0.42, 0.13), (0.38, 0.13), (0.3, 0.0), (0.001, -0.1)],
                 painted(striped(["#ff1f7a", "#ffffff"], 2, 3), rough=0.3, coat=1.0, glow=0.12), 96, uvs=True)
    rim = tube([(0.41 * math.cos(a), 0.41 * math.sin(a), 0.12) for a in np.linspace(0, 2 * math.pi, 49)[:-1]], 0.045, gold(), cyclic=True)
    parts = [cone, rim]
    rng = random.Random(4)
    cols = [material(c, rough=0.35, coat=0.6, glow=0.25)[0] for c in COLORS.values()]
    for k, (dx, lean) in enumerate([(-0.55, -1), (0.08, 0.4), (0.6, 1)]):  # curly streamers
        pts = []
        for t in np.linspace(0, 1, 70):
            a = t * math.pi * 5
            pts.append((dx * t + 0.13 * math.sin(a) * (0.3 + t) + 0.12 * lean * t * t, 0.12 * math.cos(a) - 0.1, 0.1 + 0.95 * t - 0.12 * t * t))
        parts.append(ribbon(pts, (0.0, 0.0, 0.13), cols[[4, 1, 3][k]]))
    for i in range(30):  # confetti
        a = rng.uniform(-0.95, 0.95)
        d = rng.uniform(0.35, 1.12)
        o = rounded_box((0.13, 0.02, 0.1), (math.sin(a) * d, rng.uniform(-0.4, 0.1), 0.08 + math.cos(a) * d), cols[i % 6], bevel=0.008)
        o.rotation_euler = [rng.uniform(-0.9, 0.9), rng.uniform(0, 3), rng.uniform(-0.9, 0.9)]
        parts.append(o)
    return group(parts, rot=(12, 38, 0), loc=(-0.2, 0, -0.2), scale=1.2)


def cake():
    sponge = material("#ff9ecb", rough=0.5, coat=0.3, glow=0.12)[0]
    cream = material("#fff6ea", rough=0.35, coat=0.6, glow=0.12)[0]
    plate = material("#7fd8ff", rough=0.15, coat=1.0, glow=0.1)[0]
    parts = [lathe([(0.001, -0.8), (0.95, -0.78), (0.98, -0.73), (0.001, -0.71)], plate)]

    def tier(r, z0, z1, mat, drips, seed):
        rng = random.Random(seed)
        parts.append(lathe([(0.001, z0), (r - 0.05, z0), (r, z0 + 0.05), (r, z1 - 0.06), (r - 0.06, z1), (0.001, z1)], mat))
        parts.append(lathe([(0.001, z1 - 0.02), (r + 0.02, z1 - 0.06), (r + 0.045, z1), (r + 0.01, z1 + 0.05), (0.001, z1 + 0.06)], cream))
        for i in range(drips):
            a = 2 * math.pi * i / drips
            ln = rng.uniform(0.08, 0.26)
            p = Vector((math.cos(a) * (r + 0.015), math.sin(a) * (r + 0.015), z1))
            parts.append(tube([p, p - Vector((0, 0, ln))], 0.062, cream))
            parts.append(ball(0.066, p - Vector((0, 0, ln)), cream))

    tier(0.8, -0.71, -0.18, sponge, 17, 2)
    tier(0.5, -0.14, 0.28, material("#9be7a6", rough=0.5, coat=0.3, glow=0.12)[0], 11, 5)
    rng = random.Random(9)
    cols = [material(c, rough=0.4, coat=0.8, glow=0.2)[0] for c in COLORS.values()]
    for i in range(16):
        a = 2 * math.pi * i / 16
        parts.append(ball(0.07, (0.8 * math.cos(a), 0.8 * math.sin(a), -0.67), cols[i % 6]))
    for i in range(46):  # sprinkles
        a, low = rng.uniform(0, 2 * math.pi), i % 2
        r, z = (0.81, rng.uniform(-0.58, -0.45)) if low else (0.51, rng.uniform(-0.05, 0.05))
        p = Vector((r * math.cos(a), r * math.sin(a), z))
        parts.append(tube([p, p + Vector((-math.sin(a) * 0.05, math.cos(a) * 0.05, rng.uniform(-0.05, 0.05)))], 0.02, cols[i % 6]))
    for i, (x, y) in enumerate([(-0.27, 0.0), (0.0, -0.16), (0.27, 0.0)]):
        parts.append(tube([(x, y, 0.3), (x, y, 0.68)], 0.055, cols[[0, 4, 5][i]]))
        flame = lathe([(0.001, -0.1), (0.05, -0.07), (0.075, 0.0), (0.045, 0.1), (0.001, 0.2)], material("#ffc21a", glow=2.2)[0], 24)
        flame.location = (x, y, 0.82)
        parts.append(flame)
    return group(parts, rot=(17, 0, 0), loc=(0, 0, -0.08), scale=0.98)


# --- big pictures ----------------------------------------------------------------------------


def place(parts, loc, r, lean=0):
    return group(parts, rot=(0, lean, 0), loc=loc, scale=r)


def logo():
    font = bpy.data.fonts.load("/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf")
    names = list(COLORS)

    def letter(ch, color, x, z, size, lean):
        c = bpy.data.curves.new("letter", "FONT")
        c.body = ch
        c.font = font
        c.size = size
        c.align_x = "CENTER"
        c.align_y = "CENTER"
        c.extrude = 0.12
        c.bevel_depth = 0.105
        c.bevel_resolution = 10
        c.resolution_u = 24
        c.materials.append(material(COLORS[color], rough=0.2, coat=1.0, glow=0.18, sss=0.15)[0])
        o = bpy.data.objects.new("letter", c)
        o.rotation_euler = (math.pi / 2, math.radians(lean), 0)
        o.location = (x, 0, z)
        bpy.context.collection.objects.link(o)

    for i, (ch, x, z, lean) in enumerate([("P", -2.95, 1.12, -9), ("A", -1.5, 1.4, -4), ("R", 0.0, 1.5, 0), ("T", 1.4, 1.42, 4), ("Y", 2.75, 1.14, 9)]):
        letter(ch, names[[0, 5, 1, 3, 2][i]], x, z, 2.1, lean)
    letter("P", "blue", -1.95, -1.25, 2.7, -6)
    letter("P", "purple", 1.98, -1.25, 2.7, 6)
    place(water_balloon("pink", 0.5), (0.0, -0.1, -1.3), 1.02, 6)


def bucket():
    """A party tub heaped with water balloons, for the sides of a wide screen."""
    tub = material("#ffffff", rough=0.25, coat=1.0, glow=0.08)[0]
    trim = material("#ff4f9a", rough=0.25, coat=1.0, glow=0.12)[0]
    parts = [lathe([(0.001, 0.0), (1.55, 0.0), (1.62, 0.06), (2.05, 2.1), (2.0, 2.14), (1.9, 2.1), (1.5, 0.2), (0.001, 0.2)], tub, 128)]
    for z, r in ((2.12, 2.03), (0.12, 1.62)):
        parts.append(tube([(r * math.cos(a), r * math.sin(a), z) for a in np.linspace(0, 2 * math.pi, 97)[:-1]], 0.075, trim, cyclic=True))
    dots = [material(c, rough=0.25, coat=1.0, glow=0.15)[0] for c in COLORS.values()]
    for i in range(9):  # big dots around the tub
        a = -math.pi / 2 + (i - 4) * 0.42
        parts.append(ball(0.2, (1.83 * math.cos(a), 1.83 * math.sin(a), 1.1 + 0.32 * (-1) ** i), dots[i % 6], (1, 1, 1)))
    group(parts, rot=(9, 0, 0))
    heap = [("blue", -1.2, 0.0, 2.35, -28), ("yellow", 0.0, -0.5, 2.3, 8), ("purple", 1.2, 0.0, 2.35, 30), ("pink", -0.62, 0.3, 3.2, -16), ("green", 0.68, 0.3, 3.22, 18), ("orange", 0.02, 0.6, 4.05, 3)]
    for name, x, y, z, lean in heap:
        group(water_balloon(name, 0.8), rot=(0, lean, 0), loc=(x, y, z), scale=0.8)


def bunting():
    """A string of flags that sags across the top. Its two ends line up, so it can repeat."""
    names = list(COLORS)
    half = 6.0
    sag = lambda x: 0.5 - 0.62 * (1 - (x / half) ** 2)
    tube([(x, 0, sag(x)) for x in np.linspace(-half - 0.2, half + 0.2, 90)], 0.035, material("#ffffff", rough=0.5, glow=0.2)[0])
    n = 12
    for i in range(n):
        x0 = -half + (i + 0.5) * 2 * half / n
        w, h = 0.42, 1.02
        m = material(COLORS[names[i % 6]], rough=0.4, coat=0.5, glow=0.22)[0]
        verts, faces = [], []
        for a in range(13):
            for b in range(13):
                u, v = a / 12 * 2 - 1, b / 12
                x = x0 + u * w * (1 - v)
                verts.append((x, 0.07 * math.sin(u * 2 + i * 1.7 + v * 3) * v, sag(x) - v * h))
        for a in range(12):
            for b in range(12):
                k = a * 13 + b
                faces.append((k, k + 1, k + 14, k + 13))
        o = mesh_object("flag", verts, faces, m)
        o.modifiers.new("solid", "SOLIDIFY").thickness = 0.03


def icon():
    place(water_balloon("yellow", 0.4), (-0.72, 0.9, 0.34), 0.8, -20)
    place(water_balloon("blue", 0.4), (0.76, 0.9, 0.4), 0.8, 20)
    place(water_balloon("pink", 0.6), (0.0, -0.9, -0.32), 1.0, 4)
    back = bpy.data.materials.new("back")
    back.use_nodes = True
    t = back.node_tree
    t.nodes.clear()
    out, em = t.nodes.new("ShaderNodeOutputMaterial"), t.nodes.new("ShaderNodeEmission")
    ramp, sep, geo = t.nodes.new("ShaderNodeValToRGB"), t.nodes.new("ShaderNodeSeparateXYZ"), t.nodes.new("ShaderNodeNewGeometry")
    mul = t.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY_ADD"
    mul.inputs[1].default_value, mul.inputs[2].default_value = 1 / 3.4, 0.5
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = lin("#ff5ea8"), lin("#6a2be0")
    t.links.new(geo.outputs["Position"], sep.inputs[0])
    t.links.new(sep.outputs["Z"], mul.inputs[0])
    t.links.new(mul.outputs[0], ramp.inputs[0])
    t.links.new(ramp.outputs[0], em.inputs[0])
    t.links.new(em.outputs[0], out.inputs[0])
    mesh_object("back", [(-9, 6, -9), (9, 6, -9), (9, 6, 9), (-9, 6, 9)], [(0, 1, 2, 3)], back)


# --- what to render --------------------------------------------------------------------------

SKINS = [*COLORS, "rainbow", "clear"]
jobs = {}
for c in SKINS:
    jobs[f"skin-{c}"] = lambda c=c: (sphere()(skin(c)), camera(1.0))
    jobs[f"knot-{c}"] = lambda c=c: (knot_parts(c), camera(0.26, px=96, center=(0, 0.14)))
for c in COLORS:
    jobs[f"bomb-{c}"] = lambda c=c: (bomb(c), camera(FRAME))
for f in (popper, cake):
    jobs[f.__name__] = lambda f=f: (f(), camera(FRAME))
jobs["logo"] = lambda: (logo(), camera(4.1, 3.0, 1200, (0, -0.02)))
jobs["bucket"] = lambda: (bucket(), camera(2.4, 2.75, 1000, (0, 2.55)))
jobs["bunting"] = lambda: (bunting(), camera(6.0, 0.85, 1800, (0, -0.25)))

for name, build in jobs.items():
    if ONLY and not any(name == o or name.startswith(o + "-") for o in ONLY):
        continue
    reset()
    pool_light(name[5:]) if name.startswith("skin-") else studio()
    build()
    shoot(name)

if not ONLY or "icon" in ONLY:
    for px, file in ((512, "icon-512"), (192, "icon-192"), (180, "apple-touch-icon")):
        reset()
        studio()
        icon()
        camera(1.62, px=px, center=(0, 0.08))
        shoot(file, ICONS, "PNG")
