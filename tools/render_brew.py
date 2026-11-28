"""Rebake the transparent coffee study with Blender 4.3+.

blender -b -t 4 -P tools/render_brew.py
blender -b -P tools/render_brew.py -- --frames 0,17,48,60,93,127 --output /tmp/brew
For builds without native OpenImageDenoise, the final production bake uses:
    blender -b -t 4 -P tools/render_brew.py -- --raw --output /tmp/forma-brew-raw
    # In a Python environment with Pillow, NumPy and oidn==0.2.1 installed:
    python tools/render_brew.py --denoise /tmp/forma-brew-raw assets/brew

All geometry uses a single continuous coordinate system. Dimensions are relative
to the cup body (one unit high). The browser interpolates time along 128 frames.
"""

import argparse
import math
import random
import sys
from pathlib import Path


def denoise_frames(source, dest):
    """Filter the noisy radiance within the object bounds, preserving coverage."""
    import numpy as np
    import oidn
    from PIL import Image

    source, dest = Path(source), Path(dest)
    dest.mkdir(exist_ok=True, parents=True)
    device = oidn.NewDevice(oidn.DEVICE_TYPE_CPU)
    oidn.CommitDevice(device)
    try:
        for filename in [source] if source.is_file() else sorted(source.glob("frame-*.png")):
            rgba = Image.open(filename).convert("RGBA")
            bbox = rgba.getchannel("A").getbbox()
            if not bbox:
                raise ValueError(f"Empty brew frame: {filename}")
            x0, y0, x1, y1 = bbox
            box = (max(0, x0 - 12), max(0, y0 - 12), min(rgba.width, x1 + 12), min(rgba.height, y1 + 12))
            pixels = np.array(rgba.crop(box))
            rgb = pixels[:, :, :3].astype(np.float32) / 255
            alpha = pixels[:, :, 3:4].astype(np.float32) / 255
            # Supply a continuous edge to the filter, then restore Blender's
            # unpremultiplied silhouette so antialiased chrome stays silver.
            rgb = np.where(alpha < 0.01, 0.085, rgb)
            linear = np.ascontiguousarray(
                np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
            )
            result = np.empty_like(linear)
            height, width = result.shape[:2]
            denoiser = oidn.NewFilter(device, "RT")
            for name, values in [("color", linear), ("output", result)]:
                oidn.SetSharedFilterImage(denoiser, name, values, oidn.FORMAT_FLOAT3, width, height)
            oidn.CommitFilter(denoiser)
            oidn.ExecuteFilter(denoiser)
            err = oidn.GetDeviceError(device)
            oidn.ReleaseFilter(denoiser)
            if err:
                raise RuntimeError(f"OpenImageDenoise failed ({err})")
            filtered = np.where(
                result <= 0.0031308, result * 12.92, 1.055 * np.maximum(result, 0) ** (1 / 2.4) - 0.055
            )
            blend = 0.94 * np.clip((alpha - 0.62) / 0.36, 0, 1)
            pixels[:, :, :3] = np.rint(255 * np.clip((1 - blend) * rgb + blend * filtered, 0, 1)).astype(
                np.uint8
            )
            rgba.paste(Image.fromarray(pixels), box[:2])
            output = dest / (filename.stem + ".webp")
            rgba.save(output, "WEBP", quality=91, method=5)
            print(output, flush=True)
    finally:
        oidn.ReleaseDevice(device)


if len(sys.argv) > 1 and sys.argv[1] == "--denoise":
    denoise_frames(*sys.argv[2:])
    sys.exit(0)

import itertools

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

parser = argparse.ArgumentParser()
parser.add_argument("--frames", default="0-127", help="Comma-separated indices or inclusive ranges")
parser.add_argument("--samples", default=28, type=int)
parser.add_argument(
    "--raw", action="store_true", help="Save intermediate lossless PNGs for external denoising"
)
parser.add_argument("--size", default=640, type=int)
parser.add_argument(
    "--output", type=Path, default=Path(__file__).resolve().parents[1] / "assets" / "brew"
)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
TAU = 2 * math.pi


def ease(frame, start, end):
    t = max(0, min(1, (frame - start) / (end - start)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a * (1 - t) + b * t


def ramp_colors(ramp, stops):
    points = ramp.color_ramp.elements
    for i, (stop, rgb) in enumerate(stops):
        point = points[i] if i < 2 else points.new(stop)
        point.position = stop
        point.color = (*rgb, 1)


def material(name, color, rough=0.3, metal=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    for socket, value in [("Base Color", (*color, 1)), ("Metallic", metal), ("Roughness", rough)]:
        bsdf.inputs[socket].default_value = value
    return mat


def textured(name, stops, noise_scale, rough, relief=0, coat=0, metal=0):
    mat = material(name, stops[0][1], rough, metal)
    tree = mat.node_tree
    bsdf = tree.nodes.get("Principled BSDF")
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Coat Roughness"].default_value = 0.16
    tex = tree.nodes.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = noise_scale
    tex.inputs["Detail"].default_value = 3.3
    tex.inputs["Roughness"].default_value = 0.69
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp_colors(ramp, stops)
    tree.links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
    tree.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    if relief:
        bump = tree.nodes.new("ShaderNodeBump")
        bump.inputs["Distance"].default_value = relief
        bump.inputs["Strength"].default_value = 0.24
        tree.links.new(tex.outputs["Fac"], bump.inputs["Height"])
        tree.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def parent_empty(name):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    return obj


def mesh(name, vertices, faces, mat, parent=None, smooth=True):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.data.materials.append(mat)
    if smooth:
        for p in data.polygons:
            p.use_smooth = True
    return obj


def lathe(name, profile, material, parent=None, segments=96):
    vertices = [
        (r * math.cos(i * TAU / segments), r * math.sin(i * TAU / segments), z)
        for r, z in profile
        for i in range(segments)
    ]
    faces = []
    for j in range(len(profile) - 1):
        for i in range(segments):
            nxt = (i + 1) % segments
            base = j * segments
            faces.append((base + i, base + nxt, base + nxt + segments, base + i + segments))
    return mesh(name, vertices, faces, material, parent)


def curve(name, points, radius, mat, parent=None):
    data = bpy.data.curves.new(name, "CURVE")
    data.dimensions = "3D"
    data.resolution_u = 18
    data.bevel_depth = radius
    data.bevel_resolution = 5
    data.use_fill_caps = True
    spline = data.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for p, coord in zip(spline.bezier_points, points):
        p.co = coord
        p.handle_left_type = p.handle_right_type = "AUTO"
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    data.materials.append(mat)
    return obj


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def light(name, position, target, color, power, width, height):
    data = bpy.data.lights.new(name, "AREA")
    data.shape = "RECTANGLE"
    data.size, data.size_y = width, height
    data.color, data.energy = color, power
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = position
    aim(obj, target)


# Studio lighting remains locked to the set, so reflections move around the
# glaze and polished steel as props enter, rotate and tilt.
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = args.samples
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 4
scene.cycles.diffuse_bounces = 2
scene.cycles.glossy_bounces = 3
scene.cycles.sample_clamp_indirect = 2.5
scene.render.use_persistent_data = True
scene.world.color = (0.25, 0.24, 0.22)
scene.view_settings.view_transform = "AgX"
scene.render.resolution_x = scene.render.resolution_y = args.size
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG" if args.raw else "WEBP"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.quality = 88

light("Tall key softbox", (-3.8, -3.7, 6.4), (0, 0, 0.5), (1, 0.86, 0.70), 420, 2.4, 4.6)
light("Long edge reflection", (3.1, 1, 4.1), (0, 0, 0.5), (1, 0.91, 0.81), 560, 0.72, 4)
light("Broad cool fill", (2, -4.2, 2.7), (0, 0, 0.4), (0.81, 0.89, 1), 145, 3.4, 2.4)
light("Back strip", (-1.6, 3.4, 3.7), (0, 0, 0.5), (1, 0.84, 0.64), 380, 3, 0.7)
light("Top softbox", (0.2, 0.5, 7), (0, 0, 1), (1, 0.98, 0.92), 150, 2.4, 2)

chrome = material("Polished stainless steel", (0.52, 0.53, 0.54), 0.21, 1)
satin = material("Satin steel", (0.5, 0.49, 0.48), 0.29, 1)
gasket = material("Dark rubber", (0.012, 0.013, 0.011), 0.55)
glaze = textured(
    "Tenmoku glaze",
    [(0.26, (0.081, 0.009, 0.005)), (0.66, (0.177, 0.031, 0.012)), (0.8, (0.069, 0.012, 0.006))],
    125,
    0.21,
    0.0008,
    0.4,
)
ivory = textured(
    "Ivory porcelain", [(0.29, (0.72, 0.60, 0.45)), (0.7, (0.87, 0.77, 0.61))], 88, 0.20, 0.0006, 0.4
)
grit = textured(
    "Fine espresso grounds",
    [(0.37, (0.006, 0.002, 0.001)), (0.55, (0.039, 0.012, 0.003)), (0.66, (0.13, 0.045, 0.013))],
    34,
    0.88,
    0.022,
)
walnut = textured(
    "Oiled dark walnut",
    [(0.25, (0.045, 0.013, 0.004)), (0.72, (0.175, 0.064, 0.022))],
    9,
    0.33,
    0.002,
    0.16,
)
# Stretch the procedural wood along the turned handle's local axis.
tree = walnut.node_tree
coords = tree.nodes.new("ShaderNodeTexCoord")
mapping = tree.nodes.new("ShaderNodeVectorMath")
mapping.operation = "MULTIPLY"
mapping.inputs[1].default_value = (2, 2, 0.13)
tree.links.new(coords.outputs["Generated"], mapping.inputs[0])
tree.links.new(mapping.outputs[0], next(n for n in tree.nodes if n.type == "TEX_NOISE").inputs["Vector"])

basket = parent_empty("Portafilter")
# Ring surface starts at z=0 in the basket coordinate system.
lathe(
    "Polished filter body",
    [
        (0.005, -0.40),
        (0.36, -0.40),
        (0.46, -0.38),
        (0.62, -0.28),
        (0.68, -0.12),
        (0.70, -0.04),
        (0.74, -0.025),
        (0.75, 0.012),
        (0.74, 0.035),
        (0.70, 0.045),
        (0.67, 0.03),
        (0.65, -0.02),
        (0.57, -0.25),
        (0.51, -0.28),
        (0.005, -0.28),
    ],
    chrome,
    basket,
)
# Groove and rolled rim catch separate studio strips around the collar.
lathe(
    "Collar grooves", [(0.691, -0.13), (0.70, -0.119), (0.701, -0.106), (0.696, -0.103)], satin, basket
)
for i in range(151):
    # A Fermat spiral distributes the basket perforations over its bottom.
    radius = 0.49 * math.sqrt((i + 0.5) / 151)
    theta = 2.399963 * i
    if i == 0:
        perforation = lathe("Basket perforation", [(0.0001, 0), (0.013, 0)], gasket, basket, 10)
        hole = perforation
    else:
        hole = perforation.copy()
        bpy.context.collection.objects.link(hole)
    hole.location = (radius * math.cos(theta), radius * math.sin(theta), -0.276)

for s in [-1, 1]:
    curve(
        "Spout",
        [
            (s * 0.04, 0, -0.38),
            (s * 0.09, -0.035, -0.47),
            (s * 0.18, -0.055, -0.50),
            (s * 0.20, -0.064, -0.545),
        ],
        0.060,
        chrome,
        basket,
    )
    tip = lathe("Spout opening", [(0.001, 0), (0.047, 0)], gasket, basket, 24)
    tip.location = (s * 0.20, -0.064, -0.551)


def handle_part(name, profile, mat):
    part = lathe(name, profile, mat, basket, 64)
    part.rotation_euler.y = math.pi / 2
    part.location = (0.58, 0, -0.145)
    return part


handle_part(
    "Steel handle shank", [(0.07, 0), (0.095, 0.02), (0.094, 0.36), (0.108, 0.42), (0.108, 0.48)], chrome
)
handle_part(
    "Walnut portafilter handle",
    [
        (0.083, 0.4),
        (0.118, 0.45),
        (0.117, 0.50),
        (0.112, 0.54),
        (0.111, 0.63),
        (0.128, 0.89),
        (0.154, 1.30),
        (0.162, 1.48),
        (0.15, 1.56),
        (0.10, 1.6),
        (0.002, 1.61),
    ],
    walnut,
)
handle_part("Handle ferrule", [(0.12, 0.43), (0.123, 0.435), (0.123, 0.485), (0.115, 0.49)], satin)
puck = lathe(
    "Coffee bed",
    [
        (0.001, -0.075),
        (0.54, -0.075),
        (0.61, -0.022),
        (0.64, -0.01),
        (0.60, 0.004),
        (0.50, 0.010),
        (0.27, 0.016),
        (0.001, 0.013),
    ],
    grit,
    basket,
)

# Compacted grounds retain coarse facets wider than a pixel in the macro view.
# One mesh contains all the grains, keeping acceleration-structure costs small.
rng = random.Random(97)
grains_vertices, grains_faces = [], []
for _ in range(880):
    theta = rng.uniform(0, TAU)
    distance = 0.608 * math.sqrt(rng.random())
    cx, cy = distance * math.cos(theta), distance * math.sin(theta)
    z = 0.013 - 0.015 * (distance / 0.61) ** 3 + rng.uniform(0, 0.005)
    size = rng.uniform(0.005, 0.018)
    aspect = rng.uniform(0.56, 0.97)
    turn = rng.uniform(0, TAU)
    base = len(grains_vertices)
    for j in range(5):
        a = TAU * j / 5 + turn
        grains_vertices.append((cx + size * math.cos(a), cy + size * aspect * math.sin(a), z))
    grains_vertices.append((cx + size * 0.14, cy - size * 0.13, z + size * rng.uniform(0.5, 1.24)))
    for j in range(5):
        grains_faces.append((base + j, base + (j + 1) % 5, base + 5))
granules = mesh("Ground coffee fragments", grains_vertices, grains_faces, grit, puck, smooth=False)
for shade in [(0.015, 0.004, 0.001), (0.082, 0.027, 0.009), (0.16, 0.065, 0.021)]:
    granules.data.materials.append(material("Roasted fragment", shade, 0.91))
for face in granules.data.polygons:
    if face.index % 5 == 0:
        grain_shade = rng.choices([0, 1, 2, 3], weights=[2, 4, 4, 1])[0]
    face.material_index = grain_shade

tamper = parent_empty("Tamper")
lathe(
    "Flat steel tamper base",
    [
        (0.001, 0),
        (0.60, 0),
        (0.63, 0.014),
        (0.634, 0.070),
        (0.626, 0.093),
        (0.56, 0.105),
        (0.54, 0.107),
        (0.37, 0.11),
        (0.26, 0.122),
        (0.001, 0.126),
    ],
    chrome,
    tamper,
)
lathe(
    "Tamper grip",
    [
        (0.20, 0.118),
        (0.22, 0.129),
        (0.20, 0.17),
        (0.146, 0.2),
        (0.138, 0.28),
        (0.17, 0.38),
        (0.247, 0.48),
        (0.28, 0.55),
        (0.276, 0.61),
        (0.24, 0.65),
        (0.12, 0.68),
        (0.001, 0.682),
    ],
    walnut,
    tamper,
)

head = parent_empty("Grouphead")
lathe(
    "Espresso grouphead",
    [
        (0.001, 0),
        (0.57, 0),
        (0.60, 0.01),
        (0.72, 0.02),
        (0.76, 0.042),
        (0.77, 0.08),
        (0.77, 0.13),
        (0.75, 0.15),
        (0.72, 0.157),
        (0.71, 0.23),
        (0.77, 0.25),
        (0.79, 0.27),
        (0.79, 0.51),
        (0.775, 0.54),
        (0.61, 0.565),
        (0.56, 0.59),
        (0.55, 0.80),
        (0.48, 0.86),
        (0.001, 0.87),
    ],
    chrome,
    head,
)
lathe("Grouphead seal", [(0.715, 0.16), (0.719, 0.17), (0.72, 0.201), (0.715, 0.21)], gasket, head)
lathe(
    "Upper engraved ring", [(0.786, 0.47), (0.793, 0.475), (0.793, 0.484), (0.786, 0.489)], satin, head
)

cup = parent_empty("Stoneware cup")
saucer = parent_empty("Saucer")
lathe(
    "Turned saucer",
    [
        (0.001, -0.126),
        (0.68, -0.126),
        (0.72, -0.10),
        (1.12, -0.076),
        (1.26, -0.031),
        (1.295, 0.011),
        (1.287, 0.032),
        (1.26, 0.047),
        (1.15, 0.034),
        (0.97, 0.003),
        (0.65, -0.019),
        (0.55, -0.032),
        (0.50, -0.007),
        (0.43, 0),
        (0.001, 0),
    ],
    glaze,
    saucer,
    128,
)
lathe(
    "Saucer glazed well", [(0.48, -0.01), (0.51, -0.014), (0.526, -0.022), (0.51, -0.027)], ivory, saucer
)
# One continuous revolved shell: lip has true thickness and rolls into the
# interior. Per-face assignment gives the fired inner glaze a clean boundary.
cup_profile = [
    (0.001, 0),
    (0.345, 0),
    (0.40, 0.008),
    (0.421, 0.032),
    (0.421, 0.07),
    (0.445, 0.081),
    (0.49, 0.10),
    (0.55, 0.133),
    (0.622, 0.19),
    (0.697, 0.27),
    (0.756, 0.37),
    (0.80, 0.49),
    (0.838, 0.63),
    (0.866, 0.78),
    (0.878, 0.91),
    (0.88, 0.966),
    (0.876, 0.987),
    (0.866, 0.998),
    (0.85, 1.002),
    (0.836, 0.995),
    (0.828, 0.98),
    (0.827, 0.949),
    (0.821, 0.906),
    (0.815, 0.8),
    (0.79, 0.65),
    (0.75, 0.51),
    (0.70, 0.40),
    (0.63, 0.30),
    (0.54, 0.225),
    (0.44, 0.18),
    (0.32, 0.151),
    (0.17, 0.139),
    (0.001, 0.139),
]
body = lathe("Thrown flat white cup", cup_profile, glaze, cup, 144)
body.data.materials.append(ivory)
for face in body.data.polygons:
    if face.index // 144 >= 17:
        face.material_index = 1
curve(
    "Rolled ceramic ear",
    [
        (0.795, 0, 0.778),
        (0.922, 0, 0.84),
        (1.21, 0, 0.84),
        (1.37, 0, 0.73),
        (1.371, 0, 0.571),
        (1.25, 0, 0.416),
        (0.978, 0, 0.32),
        (0.732, 0, 0.35),
    ],
    0.081,
    glaze,
    cup,
)
# Discrete foot, unglazed stone and printed maker's mark.
unglazed = material("Exposed stoneware foot", (0.32, 0.20, 0.125), 0.78)
lathe("Cup foot", [(0.395, 0.011), (0.414, 0.022), (0.417, 0.046), (0.415, 0.054)], unglazed, cup)

cream = material("Glazed studio mark", (0.72, 0.60, 0.46), 0.32)
for i, char in enumerate("FORMA"):
    a = (i - 2) * 0.131
    txt = bpy.data.curves.new("Kiln stamp", type="FONT")
    txt.body = char
    txt.align_x = "CENTER"
    txt.align_y = "CENTER"
    txt.size = 0.128
    obj = bpy.data.objects.new("Kiln stamp " + char, txt)
    bpy.context.collection.objects.link(obj)
    obj.parent = cup
    obj.location = (0.815 * math.sin(a), -0.815 * math.cos(a), 0.53)
    obj.rotation_euler = (math.pi / 2 + math.radians(15), 0, a)
    txt.materials.append(cream)

pitcher = parent_empty("Pouring pitcher")
# The pouring channel is formed in the steel itself. Local origin is the tip
# of the spout, so it follows a single path while the vessel tilts around it.
n = 96
pitcher_profile = [
    (0.001, -1.15),
    (0.44, -1.15),
    (0.50, -1.125),
    (0.52, -1.07),
    (0.509, -0.84),
    (0.486, -0.59),
    (0.452, -0.3),
    (0.436, -0.035),
    (0.433, 0),
    (0.424, 0.005),
    (0.415, -0.004),
    (0.41, -0.05),
    (0.423, -0.3),
    (0.457, -0.59),
    (0.481, -0.84),
    (0.486, -1.06),
    (0.45, -1.096),
    (0.001, -1.096),
]
pitch_vertices = []
for r, z in pitcher_profile:
    for i in range(n):
        a = i * TAU / n
        nose = max(0, -math.cos(a)) ** 13 * ease(z, -0.57, 0)
        pitch_vertices.append(
            (0.63 + r * math.cos(a) - 0.20 * nose, r * math.sin(a), z + 0.055 * nose - 0.055)
        )
pitch_faces = []
for ring in range(len(pitcher_profile) - 1):
    for i in range(n):
        a = ring * n + i
        b = ring * n + (i + 1) % n
        pitch_faces.append((a, b, b + n, a + n))
mesh("Spun milk jug", pitch_vertices, pitch_faces, chrome, pitcher)
curve(
    "Steel pitcher handle",
    [
        (1.04, 0, -0.14),
        (1.28, 0, -0.167),
        (1.36, 0, -0.236),
        (1.335, 0, -0.55),
        (1.25, 0, -0.80),
        (1.11, 0, -0.86),
    ],
    0.049,
    satin,
    pitcher,
)
milk = textured(
    "Velvet microfoam", [(0.24, (0.70, 0.59, 0.46)), (0.74, (0.95, 0.89, 0.76))], 90, 0.24, 0.0003, 0.07
)
jug_milk = lathe("Milk inside jug", [(0.001, 0), (0.411, 0)], milk, pitcher)
jug_milk.location = (0.63, 0, -0.23)

# Mottled crema under glossy foam with swirls sampled in object space.
coffee = textured(
    "Crema and coffee",
    [
        (0.32, (0.024, 0.006, 0.0018)),
        (0.47, (0.093, 0.025, 0.004)),
        (0.54, (0.28, 0.092, 0.014)),
        (0.61, (0.45, 0.181, 0.047)),
    ],
    4.5,
    0.27,
    0.0005,
    0.03,
)
ctree = coffee.node_tree
ctree.nodes.get("Principled BSDF").inputs["Specular IOR Level"].default_value = 0.20
coffee_noise = next(node for node in ctree.nodes if node.type == "TEX_NOISE")
coffee_noise.inputs["Distortion"].default_value = 0.72
coffee_noise.inputs["Detail"].default_value = 4.5
milk_mix = ctree.nodes.new("ShaderNodeMixRGB")
crema_ramp = next(node for node in ctree.nodes if node.type == "VALTORGB")
ctree.links.new(crema_ramp.outputs["Color"], milk_mix.inputs[1])
milk_mix.inputs[2].default_value = (0.18, 0.052, 0.008, 1)
ctree.links.new(milk_mix.outputs[0], ctree.nodes.get("Principled BSDF").inputs["Base Color"])
surface = lathe(
    "Brew surface",
    [(0.001, 0), (0.68, 0), (0.91, 0.002), (0.990, 0.006), (1, 0.010), (1, -0.02)],
    coffee,
    cup,
    144,
)

# Paint the foam into the coffee shader so crema, milk and reflected softboxes
# share one perfectly level surface. Each lobe is indexed by deposition time.
tex_size = 448
axis = np.linspace(-0.83, 0.83, tex_size, dtype=np.float32)
grid_x, grid_y = np.meshgrid(axis, axis)
angle = math.radians(19)
art_x = grid_x * math.cos(angle) - grid_y * math.sin(angle)
art_y = grid_x * math.sin(angle) + grid_y * math.cos(angle)
art_x += 0.007 * np.sin(art_y * 19) + 0.003 * np.sin(art_y * 49)
art_y += 0.007 * np.sin(art_x * 24 + art_y * 9) + 0.002 * np.cos(art_y * 42)
deposits = []
for i in range(11):
    u = i / 10
    base_y = -0.41 + 0.75 * u
    width = 0.10 + 0.45 * math.sin((0.16 + 0.82 * u) * math.pi) ** 0.80
    side = np.sign(art_x)
    v = np.clip(np.abs(art_x) / (width * (1 + 0.033 * side)), 0, 1)
    arch = -0.15 * np.sin(v * math.pi) + 0.14 * v**1.7
    center = base_y + arch + 0.035 * np.sin(side * 1.2 + u * 4) * v
    thickness = (0.038 - 0.007 * u) * np.maximum(np.sin(v * math.pi), 0) ** 0.52
    thickness += 0.011 * (1 - v) ** 3
    edge = thickness - np.abs(art_y - center)
    lobe = np.clip(edge / 0.012 + 0.38, 0, 1) * (np.abs(art_x) < width * (1 + 0.033 * side))
    dye = 0.88 + 0.08 * np.sin(math.pi * v)
    deposits.append((lobe * dye, 87 + 1.22 * i + 1.4 * v))

# Heart and pull-through make the finishing spout gesture legible even in a
# reduced-size browser frame. Blended borders let golden crema feather in.
hx = art_x / 0.121
hy = (art_y - 0.465) / 0.096
heart_edge = (hx * hx + hy * hy - 1) ** 3 - hx * hx * hy**3
deposits.append((np.clip(-heart_edge * 4 + 0.22, 0, 0.94), 100 + np.clip(-hy, 0, 1) * 1.5))
stem_u = np.clip((art_y + 0.49) / 0.96, 0, 1)
stem_width = 0.007 + 0.010 * stem_u
stem_center = 0.012 * np.sin(stem_u * 4.9)
stem = np.clip((stem_width - np.abs(art_x - stem_center)) / 0.008 + 0.5, 0, 0.95)
stem *= (art_y > -0.49) & (art_y < 0.47)
deposits.append((stem, 101 + (1 - stem_u) * 5))

foam_pixels = np.zeros((tex_size, tex_size, 4), dtype=np.float32)
foam_pixels[:, :, 3] = 1
foam_img = bpy.data.images.new(
    "Pour deposition", width=tex_size, height=tex_size, alpha=False, float_buffer=True
)
foam_img.colorspace_settings.name = "Non-Color"
foam_texture = ctree.nodes.new("ShaderNodeTexImage")
foam_texture.image = foam_img
tex_coords = ctree.nodes.new("ShaderNodeTexCoord")
ctree.links.new(tex_coords.outputs["Generated"], foam_texture.inputs["Vector"])
foam_shader = ctree.nodes.new("ShaderNodeMixRGB")
ctree.links.new(foam_texture.outputs["Color"], foam_shader.inputs[0])
ctree.links.new(milk_mix.outputs[0], foam_shader.inputs[1])
foam_shader.inputs[2].default_value = (0.89, 0.81, 0.65, 1)
ctree.links.new(foam_shader.outputs[0], ctree.nodes.get("Principled BSDF").inputs["Base Color"])


last_foam_frame = None


def paint_foam(frame):
    global last_foam_frame
    # Skipping identical maps makes repeated frames and out-of-order previews
    # inexpensive and prevents a finished pattern from leaking into espresso.
    phase = min(108, frame) if frame >= 87 else 0
    if phase == last_foam_frame:
        return
    last_foam_frame = phase
    mask = np.zeros((tex_size, tex_size), dtype=np.float32)
    if frame >= 87:
        for colour, onset in deposits:
            grow = np.clip((frame - onset) / 3.2, 0, 1)
            visible = colour * grow * grow * (3 - 2 * grow)
            np.maximum(mask, visible, out=mask)
    foam_pixels[:, :, :3] = mask[:, :, None]
    foam_img.pixels.foreach_set(foam_pixels.ravel())
    foam_img.update()


# Liquid columns have a changing radius and curved trajectories. They are
# rebuilt on the same vertices every frame to keep their highlights coherent.
syrup = material("Flowing espresso", (0.245, 0.081, 0.018), 0.155)
milk_flow = material("Warm milk", (0.86, 0.78, 0.61), 0.19)


def new_stream(name, mat):
    sides = 12
    segments = 35
    return mesh(
        name,
        [(0, 0, 0)] * ((segments + 1) * sides),
        [
            (
                k * sides + i,
                k * sides + (i + 1) % sides,
                (k + 1) * sides + (i + 1) % sides,
                (k + 1) * sides + i,
            )
            for k in range(segments)
            for i in range(sides)
        ],
        mat,
    )


def set_stream(obj, start, end, radius, length, frame, seed=0):
    obj.hide_render = length < 0.001
    if obj.hide_render:
        return
    for k in range(36):
        t = k / 35 * length
        sway = math.sin(math.pi * t)
        x = lerp(start[0], end[0], t) + 0.009 * sway * math.sin(t * 6 + frame * 0.40 + seed)
        y = lerp(start[1], end[1], t) + 0.006 * sway * math.sin(t * 8 + frame * 0.27)
        z = lerp(start[2], end[2], t)
        r = radius * (1 - 0.35 * t) * (1 + 0.083 * math.sin(t * 24 + frame * 0.66 + seed))
        for i in range(12):
            a = i * TAU / 12
            obj.data.vertices[k * 12 + i].co = (x + r * math.cos(a), y + r * math.sin(a), z)
    obj.data.update()


streams = [new_stream("Espresso strand", syrup) for _ in range(2)]
milk_stream = new_stream("Microfoam pour", milk_flow)
drops = []
for sign in [-1, 1]:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12)
    obj = bpy.context.object
    obj.name = "Espresso droplet"
    obj.data.materials.append(syrup)
    for face in obj.data.polygons:
        face.use_smooth = True
    drops.append(obj)

camera_data = bpy.data.cameras.new("Studio camera")
camera = bpy.data.objects.new("Studio camera", camera_data)
bpy.context.collection.objects.link(camera)
camera_data.type = "ORTHO"
scene.camera = camera
args.output.mkdir(exist_ok=True, parents=True)


def pose(f):
    # The basket remains perfectly still while the site's grounds fall into it.
    dose = ease(f, 0, 13)
    puck.hide_render = dose <= 0.001
    puck.location.z = lerp(-0.278, -0.039, dose) - 0.026 * ease(f, 16, 22)
    puck.scale = (lerp(0.79, 1, dose), lerp(0.79, 1, dose), 1)
    granules.hide_render = f == 0 or f >= 45
    granules.scale.z = 1 - 0.34 * ease(f, 16, 22)
    lock = ease(f, 26, 47)
    exit = ease(f, 70, 82)
    basket.location = (
        -0.10 * math.sin(lock * math.pi) - 4.4 * exit,
        0.04 + 0.14 * lock,
        1.07 + 0.89 * lock + 1.65 * exit,
    )
    basket.rotation_euler.z = math.radians(-20 + 23 * ease(f, 35, 47) - 28 * exit)
    tamper.location = (0, 0.04, lerp(4.6, 1.017, ease(f, 7, 21)) + 4.1 * ease(f, 22, 33))
    tamp_visible = 8 <= f <= 32
    for obj in tamper.children:
        obj.hide_render = not tamp_visible
    head.location = (basket.location.x, 0.18, 1.966 + 3.5 * (1 - ease(f, 23, 42)) + 1.65 * exit)
    # Cup arrives from below on the same axis as the group.
    arrival = ease(f, 31, 49)
    cup.location = (0.04 - 0.035 * ease(f, 87, 111), 0, -3.25 * (1 - arrival))
    for part in cup.children:
        part.visible_camera = f >= 31
    cup.rotation_euler.z = math.radians(-21 + 10 * arrival + 13 * ease(f, 76, 123))
    saucer.location = (cup.location.x + 3.8 * (1 - ease(f, 100, 119)), 0, cup.location.z - 0.025)
    # Surface radius tracks the actual interior radius at each fill height.
    coffee_fill = ease(f, 48, 71)
    milky = ease(f, 78, 107)
    liquid_z = 0.144 + 0.30 * coffee_fill + 0.488 * milky
    inside = [
        (0.139, 0.13),
        (0.151, 0.33),
        (0.18, 0.45),
        (0.225, 0.55),
        (0.3, 0.635),
        (0.4, 0.703),
        (0.51, 0.753),
        (0.65, 0.792),
        (0.8, 0.817),
        (0.91, 0.825),
        (0.97, 0.831),
    ]
    radius = inside[-1][1]
    for (za, ra), (zb, rb) in itertools.pairwise(inside):
        if liquid_z <= zb:
            radius = lerp(ra, rb, (liquid_z - za) / (zb - za))
            break
    surface.location.z = liquid_z
    surface.scale = (radius, radius, 1)
    surface.hide_render = f < 48
    milk_mix.inputs[0].default_value = milky * 0.44
    paint_foam(f)

    for i, s in enumerate([-1, 1]):
        x = s * 0.20 + basket.location.x
        start = (x, basket.location.y - 0.064, basket.location.z - 0.550)
        end = (x * 0.93, 0.07, cup.location.z + liquid_z)
        length = ease(f, 49 + i, 54 + i)
        tail = ease(f, 68 + i, 72 + i)
        start = tuple(lerp(start[j], end[j], tail) for j in range(3))
        set_stream(streams[i], start, end, 0.023 * (1 - tail * 0.75), length * (1 - tail), f, i * 3)
        phase = (f - 46 - i) / 4
        drop = drops[i]
        drop.hide_render = phase < 0 or phase > 1
        drop.location = (x, start[1], lerp(start[2], end[2], min(1, phase**2)))
        drop.scale = (0.035, 0.035, 0.05 + 0.025 * max(0, min(1, phase)))
    # Spout position is the pivot. The jug rotates around this physical point.
    arrive = ease(f, 70, 82)
    lifted = ease(f, 101, 110)
    leave = ease(f, 107, 120)
    deposit = ease(f, 84, 103)
    pitcher.location = (
        3.7 * (1 - arrive)
        + 0.22 * (1 - deposit)
        + math.sin(f * 1.29) * 0.054 * deposit * (1 - leave)
        + 3.95 * leave,
        0.16 - 0.28 * deposit,
        1.64 - 0.48 * deposit + 0.68 * lifted + 1.8 * leave,
    )
    pitcher.rotation_euler = (0, math.radians(-10 - 52 * ease(f, 77, 89) + 48 * lifted), math.radians(2))
    milk_start = tuple(pitcher.location)
    stream_end = (milk_start[0] - 0.025, 0.07 - 0.29 * deposit, cup.location.z + liquid_z + 0.012)
    milk_amt = ease(f, 79, 84) * (1 - ease(f, 104, 108))
    set_stream(milk_stream, milk_start, stream_end, 0.029 + 0.015 * deposit, milk_amt, f)
    # Subtle angle changes reveal the top of the cup for the final slow push in.
    cam_shift = ease(f, 22, 48)
    finish = ease(f, 74, 126)
    look = (0, lerp(0.04, 0, cam_shift), lerp(1.07, 1.37, cam_shift) - 0.77 * finish)
    elevation = math.radians(lerp(37, 26, cam_shift) + 16 * finish)
    azimuth = math.radians(lerp(0, -6, cam_shift) + 9 * finish)
    camera.location = (
        look[0] + 10 * math.cos(elevation) * math.sin(azimuth),
        look[1] - 10 * math.cos(elevation) * math.cos(azimuth),
        look[2] + 10 * math.sin(elevation),
    )
    aim(camera, look)
    camera_data.ortho_scale = 4.48 + 0.44 * cam_shift - 1.55 * finish
    bpy.context.view_layer.update()


pose(0)


def projected(point):
    uv = world_to_camera_view(scene, camera, Vector(point))
    return (round(uv.x, 4), round(1 - uv.y, 4))


print(
    "Initial basket rim center, left, near edge:",
    projected(basket.location),
    projected(basket.location + Vector((-0.74, 0, 0))),
    projected(basket.location + Vector((0, -0.74, 0))),
    flush=True,
)
seen = set()
for token in args.frames.split(","):
    boundaries = [int(n) for n in token.split("-")]
    for f in range(boundaries[0], boundaries[-1] + 1):
        if f in seen or not 0 <= f <= 127:
            continue
        seen.add(f)
        pose(f)
        scene.render.filepath = str(args.output / f"frame-{f:03}.{'png' if args.raw else 'webp'}")
        bpy.ops.render.render(write_still=True)
