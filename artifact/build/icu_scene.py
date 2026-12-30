# ICU のベッドサイド（起動画面の絵）。使い方：python3 icu_scene.py <出力フォルダ> <preview|final>
# 既存の起動画面（lab/ep.jpg）と作りをそろえる：正面の視点、明るく均一な照明、手前に濃い天板、画面は黒いパネル。
import bpy, bmesh, sys, json, math, os
from mathutils import Vector, Matrix, Euler
from bpy_extras.object_utils import world_to_camera_view
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mh

OUT = sys.argv[1]; MODE = sys.argv[2] if len(sys.argv) > 2 else 'preview'
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
C = bpy.context.collection

# ---------- 材質 ----------
def mat(name, col, rough=.5, metal=0, emit=None, es=0, trans=0, alpha=1):
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*col, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if trans: b.inputs['Transmission Weight'].default_value = trans
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = es
    if alpha < 1: b.inputs['Alpha'].default_value = alpha
    return m

M = dict(
    wall=mat('wall', (.50, .56, .61), .55), seam=mat('seam', (.30, .33, .36), .5), floor=mat('floor', (.24, .27, .30), .2),
    ceil=mat('ceil', (.78, .80, .82), .7), lamp=mat('lamp', (1, 1, 1), .5, emit=(1, .98, .95), es=7),
    white=mat('white', (.84, .85, .85), .32), offw=mat('offw', (.74, .75, .74), .38), gray=mat('gray', (.42, .45, .47), .4),
    dark=mat('dark', (.045, .05, .055), .28), counter=mat('counter', (.018, .02, .024), .16),
    steel=mat('steel', (.72, .74, .76), .25, 1), black=mat('black', (.012, .013, .015), .22),
    screen=mat('screen', (.004, .005, .007), .12), sheet=mat('sheet', (.86, .88, .90), .75),
    blanket=mat('blanket', (.13, .30, .55), .85), skin=mat('skin', (.80, .58, .46), .55), hair=mat('hair', (.05, .04, .04), .6),
    scrub=mat('scrub', (.035, .16, .36), .75), cap=mat('cap', (.45, .68, .80), .7), shoe=mat('shoe', (.85, .86, .87), .5),
    hose=mat('hose', (.80, .88, .93), .35, trans=.55), red=mat('red', (.42, .02, .03), .3), red2=mat('red2', (.78, .05, .05), .3),
    o2=mat('o2', (.05, .50, .22), .4), air=mat('air', (.85, .70, .08), .4), vac=mat('vac', (.06, .06, .07), .4),
    amber=mat('amber', (.90, .50, .08), .4), bag=mat('bag', (.90, .93, .95), .15, trans=.85),
    blue=mat('blue', (.16, .30, .55), .4), led=mat('led', (.1, .9, .4), .4, emit=(.1, 1, .45), es=3),
    rail=mat('rail', (.80, .82, .84), .3), pillow=mat('pillow', (.92, .93, .94), .8), water=mat('water', (.75, .88, .95), .05, trans=.95),
)

# ---------- 形 ----------
def finish(o, m, bevel=0, smooth=True):
    if bevel:
        b = o.modifiers.new('bv', 'BEVEL'); b.width = bevel; b.segments = 3; b.limit_method = 'ANGLE'
        w = o.modifiers.new('wn', 'WEIGHTED_NORMAL'); w.keep_sharp = True
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    o.data.materials.append(m)
    return o

def box(name, size, loc, m, rot=(0, 0, 0), bevel=.008, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    finish(o, m, bevel)
    if parent: o.parent = parent; o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

def cyl(name, r, h, loc, m, rot=(0, 0, 0), v=32, bevel=0, parent=None):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=v, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name
    finish(o, m, bevel)
    if parent: o.parent = parent; o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

def ball(name, r, loc, m, scale=(1, 1, 1), parent=None):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=32, ring_count=16)
    o = bpy.context.object; o.name = name; o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    finish(o, m)
    if parent: o.parent = parent; o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

def tube(name, pts, r, m, parent=None):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 4; cu.resolution_u = 16
    sp = cu.splines.new('NURBS'); sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts): p.co = (*q, 1)
    sp.use_endpoint_u = True; sp.order_u = min(4, len(pts))
    o = bpy.data.objects.new(name, cu); C.objects.link(o); cu.materials.append(m)
    if parent: o.parent = parent; o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

def empty(name, loc=(0, 0, 0), rot=(0, 0, 0)):
    o = bpy.data.objects.new(name, None); C.objects.link(o); o.location = loc; o.rotation_euler = rot
    bpy.context.view_layer.update(); return o

SCREENS = {}
def screen(key, w, h, loc, rot=(0, 0, 0), parent=None, bezel=.018, body=None):
    """黒い画面。ローカルの -Y を向く。四隅は 左上・右上・右下・左下 の順で覚える"""
    me = bpy.data.meshes.new(key)
    vs = [(-w / 2, 0, h / 2), (w / 2, 0, h / 2), (w / 2, 0, -h / 2), (-w / 2, 0, -h / 2)]
    me.from_pydata(vs, [], [(0, 3, 2, 1)]); me.update()
    o = bpy.data.objects.new('scr_' + key, me); C.objects.link(o); o.location = loc; o.rotation_euler = rot; me.materials.append(M['screen'])
    if parent: o.parent = parent
    bpy.context.view_layer.update()
    bz = box('bz_' + key, (w + bezel * 2, .022, h + bezel * 2), (0, 0, 0), body or M['black'], bevel=.006)
    bz.parent = o; bz.location = (0, .0125, 0)
    SCREENS[key] = o
    return o

# ---------- 部屋 ----------
X0, X1, Y0, Y1, H = -3.2, 3.2, -4.6, 2.0, 2.8
box('floor', (X1 - X0, Y1 - Y0, .1), (0, (Y0 + Y1) / 2, -.05), M['floor'], bevel=0)
box('ceil', (X1 - X0, Y1 - Y0, .1), (0, (Y0 + Y1) / 2, H + .05), M['ceil'], bevel=0)
box('wallB', (X1 - X0, .1, H), (0, Y1 + .05, H / 2), M['wall'], bevel=0)
box('wallL', (.1, Y1 - Y0, H), (X0 - .05, (Y0 + Y1) / 2, H / 2), M['wall'], bevel=0)
box('wallR', (.1, Y1 - Y0, H), (X1 + .05, (Y0 + Y1) / 2, H / 2), M['wall'], bevel=0)
box('wallF', (X1 - X0, .1, H), (0, Y0 - .05, H / 2), M['wall'], bevel=0)
for i in range(-2, 3):   # 壁パネルの目地
    box(f'seamB{i}', (.012, .01, H), (i * 1.28 + .64, Y1 - .004, H / 2), M['seam'], bevel=0)
for i in range(5):
    box(f'seamL{i}', (.01, .012, H), (X0 + .004, Y1 - .9 - i * 1.3, H / 2), M['seam'], bevel=0)
    box(f'seamR{i}', (.01, .012, H), (X1 - .004, Y1 - .9 - i * 1.3, H / 2), M['seam'], bevel=0)
box('skirtB', (X1 - X0, .02, .1), (0, Y1 - .01, .05), M['gray'], bevel=0)
# 天井の照明
LAMPS = []
for x in (-1.9, 0, 1.9):
    for y in (0.4, -2.2):
        box(f'lampf{x}{y}', (1.25, .65, .03), (x, y, H - .012), M['white'], bevel=0)
        box(f'lamp{x}{y}', (1.15, .55, .02), (x, y, H - .03), M['lamp'], bevel=0)
        ld = bpy.data.lights.new(f'L{x}{y}', 'AREA'); ld.shape = 'RECTANGLE'; ld.size = 1.15; ld.size_y = .55; ld.energy = 55; ld.color = (1, .98, .95)
        lo = bpy.data.objects.new(f'L{x}{y}', ld); C.objects.link(lo); lo.location = (x, y, H - .06); LAMPS.append(ld)
# 頭側の壁：医療ガスのパネル
box('gasrail', (2.5, .09, .26), (0, Y1 - .045, 1.62), M['rail'], bevel=.012)
box('gasrail2', (2.5, .015, .03), (0, Y1 - .095, 1.50), M['gray'], bevel=.004)
for i, (x, k) in enumerate([(-.95, 'o2'), (-.78, 'air'), (-.61, 'vac'), (.55, 'o2'), (.72, 'air'), (.89, 'vac')]):
    cyl(f'out{i}', .035, .03, (x, Y1 - .10, 1.66), M[k], rot=(math.pi / 2, 0, 0), bevel=.004)
    cyl(f'outc{i}', .018, .04, (x, Y1 - .11, 1.66), M['steel'], rot=(math.pi / 2, 0, 0))
for i, x in enumerate((-.3, -.15, .0, .15, .3)):     # コンセント
    box(f'sock{i}', (.075, .012, .115), (x, Y1 - .095, 1.63), M['offw'], bevel=.006)
# 酸素流量計
cyl('flowm', .02, .16, (.55, Y1 - .16, 1.80), M['bag'], bevel=0); cyl('flowmb', .026, .05, (.55, Y1 - .16, 1.70), M['o2'], bevel=.004)
# 左奥：物品の棚、右奥：手洗い・引き戸
cab = box('cab', (1.0, .5, 1.9), (-2.55, Y1 - .26, .95), M['offw'], bevel=.01)
for r in range(6):
    for c in range(3):
        box(f'bin{r}{c}', (.26, .03, .22), (-2.86 + c * .31, Y1 - .52, .35 + r * .27), M['blue' if (r + c) % 3 else 'white'], bevel=.01)
box('door', (1.5, .05, 2.15), (2.35, Y1 - .03, 1.075), M['rail'], bevel=.01)
box('doorw', (.42, .01, .9), (2.35, Y1 - .06, 1.45), M['black'], bevel=.004)
box('doorh', (.03, .05, .4), (1.72, Y1 - .08, 1.05), M['steel'], bevel=.008)

# ---------- ベッド ----------
BW, HING = .92, (0, .10, .60); ANG = math.radians(32)
box('bedbase', (.86, 2.05, .10), (0, .05, .40), M['gray'], bevel=.02)
box('bedcol1', (.5, .3, .22), (0, .65, .24), M['dark'], bevel=.02); box('bedcol2', (.5, .3, .22), (0, -.55, .24), M['dark'], bevel=.02)
box('bedlow', (.7, 1.6, .06), (0, .05, .11), M['gray'], bevel=.02)
for x in (-.38, .38):
    for y in (-.85, .95):
        cyl(f'cast{x}{y}', .06, .04, (x, y, .06), M['black'], rot=(0, math.pi / 2, 0), bevel=.008)
box('deck', (.90, 1.15, .05), (0, -.475, .475), M['offw'], bevel=.01)
box('matt', (BW, 1.15, .13), (0, -.475, .565), M['sheet'], bevel=.04)
back = empty('back', HING, (ANG, 0, 0))
box('deckB', (.90, .95, .05), (0, .475, -.10), M['offw'], bevel=.01).parent = back
mb = box('mattB', (BW, .95, .13), (0, .475, -.035), M['sheet'], bevel=.04); mb.parent = back
pil = box('pillow', (.56, .36, .10), (0, .72, .075), M['pillow'], bevel=.045); pil.parent = back
for o in (bpy.data.objects['deckB'], mb, pil): o.matrix_parent_inverse = Matrix()
# 頭側・足側のボード、サイドレール
box('headb', (.96, .05, .62), (0, 1.07, .80), M['white'], bevel=.04)
box('footb', (.96, .05, .46), (0, -1.085, .72), M['white'], bevel=.04)
box('footb2', (.60, .012, .16), (0, -1.115, .78), M['gray'], bevel=.01)
for sx in (-1, 1):
    r = box(f'railH{sx}', (.035, .62, .30), (sx * .49, .50, .12), M['white'], bevel=.03); r.parent = back; r.matrix_parent_inverse = Matrix()
    box(f'railHw{sx}', (.04, .30, .12), (sx * .49, .50, .13), M['gray'], bevel=.02).parent = back; bpy.data.objects[f'railHw{sx}'].matrix_parent_inverse = Matrix()
    box(f'railF{sx}', (.035, .60, .26), (sx * .49, -.55, .72), M['white'], bevel=.03)
    box(f'railFw{sx}', (.04, .30, .10), (sx * .49, -.55, .73), M['gray'], bevel=.02)
bpy.context.view_layer.update()
BM = back.matrix_world
def onback(p): return tuple(BM @ Vector(p))

# 患者：MakeHuman の人体をベッドに寝かせる（背上げの面に沿わせ、足は平らな面へ）
pt = mh.Human('pt'); mh.dress(pt, top=(.80, .85, .88), pants=None, shoes=None, hair=(.10, .09, .085), gown=True, sleeve=1.5, skin=(.80, .60, .50))
mh.arms_down(pt, 'L', down=40, fwd=8); mh.arms_down(pt, 'R', down=40, fwd=8)
RX = math.radians(-(90 - 32)); Rm = Matrix.Rotation(RX, 4, 'X')
root = pt.point('root____head'); P = BM @ Vector((0, .0, .145))
pt.arm.rotation_euler = (RX, 0, 0); pt.arm.location = P - (Rm @ root); bpy.context.view_layer.update()
for sd in ('L', 'R'): pt.rot(f'upperleg01.{sd}', (1, 0, 0), -32)
mh.legs_in(pt, 4)
ez = pt.point('eye.L____head').z
mouth = pt.world('head', (0, pt.hy0 + .012, ez - .072))
# 気管チューブ、固定のテープ、蛇管
tube('ett', [tuple(mouth), tuple(mouth + Vector((.0, -.05, .07))), tuple(mouth + Vector((.05, -.10, .10)))], .007, M['hose'])
ycon = mouth + Vector((.05, -.10, .10))
ball('ycon', .016, tuple(ycon), M['white'])
box('etape', (.075, .012, .022), tuple(mouth + Vector((0, -.006, .004))), M['white'], rot=(math.radians(32), 0, 0), bevel=.004)

# 毛布：上から体とマットレスに沿わせる
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
tg = bpy.data.meshes.new('target'); bmt = bmesh.new()
# 毛布をのせる形：体より少し太い、なめらかな形（描かない）。細い足に毛布がくい込むのを防ぐ
PB = pt.arm.pose.bones; AW = pt.arm.matrix_world
wp = lambda b, tail=False: tuple(AW @ (PB[b].tail if tail else PB[b].head))
pp = [wp('root'), wp('spine03'), wp('spine01'), wp('upperleg01.L'), wp('upperleg01.R'), wp('lowerleg01.L'), wp('lowerleg01.R'), wp('foot.L'), wp('foot.R'), wp('foot.L', True), wp('foot.R', True)]
pe = [(0, 1), (1, 2), (0, 3), (0, 4), (3, 5), (4, 6), (5, 7), (6, 8), (7, 9), (8, 10)]
me = bpy.data.meshes.new('proxy'); me.from_pydata(pp, pe, []); me.update()
proxy = bpy.data.objects.new('proxy', me); C.objects.link(proxy); proxy.hide_render = True
sk = proxy.modifiers.new('skin', 'SKIN')
for i, r in enumerate([(.23, .19), (.21, .17), (.19, .13), .125, .125, .10, .10, .10, .10, .125, .125]):
    v = me.skin_vertices[0].data[i]; v.radius = r if isinstance(r, tuple) else (r, r); v.use_root = (i == 0)
proxy.modifiers.new('sub', 'SUBSURF').levels = 2
bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
for o in (proxy, bpy.data.objects['matt'], mb):
    e = o.evaluated_get(dg); t = bpy.data.meshes.new_from_object(e); t.transform(o.matrix_world); bmt.from_mesh(t)
bmt.to_mesh(tg); bmt.free()
target = bpy.data.objects.new('target', tg); C.objects.link(target); target.hide_render = True
bpy.ops.mesh.primitive_grid_add(x_subdivisions=44, y_subdivisions=72, size=1, location=(0, -.435, 1.6))
bl = bpy.context.object; bl.name = 'blanket'; bl.scale = (.90, 1.21, 1); bpy.ops.object.transform_apply(scale=True)
sw = bl.modifiers.new('sw', 'SHRINKWRAP'); sw.target = target; sw.wrap_method = 'PROJECT'; sw.use_project_z = True
sw.use_negative_direction = True; sw.use_positive_direction = False; sw.offset = .03
sm = bl.modifiers.new('sm', 'SMOOTH'); sm.iterations = 8; sm.factor = .5
so = bl.modifiers.new('so', 'SOLIDIFY'); so.thickness = .012
ss = bl.modifiers.new('ss', 'SUBSURF'); ss.levels = 1; ss.render_levels = 2
finish(bl, M['blanket'])
# マットレスの外にはみ出した端は、下へ垂らす
bpy.context.view_layer.update()

# ---------- 人工呼吸器（特定の製品ではない） ----------
def ventilator(loc, rz):
    r = empty('vent', loc, (0, 0, rz))
    P = lambda n, s, l, m, **k: box(n, s, l, m, parent=None, **k)
    parts = []
    def add(o): o.parent = r; o.matrix_parent_inverse = Matrix(); return o
    add(box('v_base', (.52, .56, .05), (0, 0, .11), M['dark'], bevel=.02))
    for x in (-.22, .22):
        for y in (-.24, .24): add(cyl(f'v_c{x}{y}', .045, .035, (x, y, .045), M['black'], rot=(0, math.pi / 2, 0), bevel=.006))
    add(box('v_col', (.11, .13, .78), (0, .06, .52), M['offw'], bevel=.02))
    add(box('v_shelf', (.36, .34, .03), (0, .0, .50), M['gray'], bevel=.01))
    add(box('v_body', (.40, .34, .40), (0, .02, 1.08), M['white'], bevel=.035))
    add(box('v_front', (.36, .012, .20), (0, -.156, 1.02), M['gray'], bevel=.01))
    for i, x in enumerate((-.11, -.03, .05)):
        add(cyl(f'v_port{i}', .018, .05, (x, -.17, .97), M['steel'], rot=(math.pi / 2, 0, 0)))
    add(box('v_neck', (.10, .08, .16), (0, .06, 1.34), M['gray'], bevel=.02))
    s = screen('vent', .40, .285, (0, -.06, 1.515), (math.radians(-12), 0, 0), bezel=.022)
    add(s)
    add(box('v_chin', (.444, .03, .055), (0, -.085, 1.345), M['black'], bevel=.01, rot=(math.radians(-12), 0, 0)))
    add(cyl('v_knob', .024, .025, (.16, -.108, 1.343), M['steel'], rot=(math.radians(78), 0, 0), bevel=.004))
    add(box('v_led', (.03, .008, .008), (-.17, -.103, 1.35), M['led'], bevel=0, rot=(math.radians(-12), 0, 0)))
    # 加温加湿器
    add(box('v_hum', (.14, .14, .07), (-.25, -.10, .88), M['gray'], bevel=.015))
    add(cyl('v_humc', .055, .10, (-.25, -.10, .965), M['water'], bevel=.01))
    add(box('v_arm', (.02, .02, .5), (.19, .12, 1.53), M['steel'], bevel=.004))
    return r

VX, VY = .80, -1.80
vent = ventilator((VX, VY, 0), math.radians(-14))
bpy.context.view_layer.update()
vw = lambda p: tuple(vent.matrix_world @ Vector(p))
# 蛇管（吸気・呼気）：人工呼吸器 → 患者
for i, (px, dz) in enumerate(((-.11, .0), (-.03, .03))):
    a = Vector(vw((px, -.20, .97))); b = Vector(ycon)
    tube(f'circ{i}', [tuple(a), tuple(a + Vector((-.03, -.10, -.02))), tuple(a + Vector((-.22, -.02, -.10 + dz))), (.52 - i * .05, -.95, .86 + dz), (.42 - i * .04, -.2, .90 + dz), (.28, .45, 1.02 + dz), tuple(b + Vector((.10, -.10, .03))), tuple(b)], .011, M['hose'])

# ---------- VV ECMO の装置（特定の製品ではない） ----------
def ecmo(loc, rz):
    r = empty('ecmo', loc, (0, 0, rz))
    def add(o): o.parent = r; o.matrix_parent_inverse = Matrix(); return o
    add(box('e_base', (.50, .50, .05), (0, 0, .11), M['dark'], bevel=.02))
    for x in (-.21, .21):
        for y in (-.21, .21): add(cyl(f'e_c{x}{y}', .045, .035, (x, y, .045), M['black'], rot=(0, math.pi / 2, 0), bevel=.006))
    add(cyl('e_pole', .018, 1.75, (.17, .17, .99), M['steel']))
    add(cyl('e_pole2', .018, 1.2, (-.17, .17, .72), M['steel']))
    add(box('e_tray', (.44, .40, .025), (0, 0, .62), M['gray'], bevel=.008))
    add(box('e_drive', (.20, .18, .16), (-.08, -.04, .715), M['offw'], bevel=.02))
    add(cyl('e_pump', .05, .05, (-.08, -.16, .72), M['bag'], rot=(math.pi / 2, 0, 0), bevel=.008))
    add(cyl('e_pumpc', .038, .02, (-.08, -.175, .72), M['red'], rot=(math.pi / 2, 0, 0)))
    add(box('e_oxy', (.11, .09, .24), (.13, -.10, .78), M['bag'], bevel=.02))
    add(box('e_oxyc', (.085, .065, .19), (.13, -.10, .78), M['red2'], bevel=.01))
    add(box('e_head', (.30, .12, .23), (.02, .10, 1.36), M['offw'], bevel=.025))
    s = screen('ecmo', .25, .17, (.02, .028, 1.37), (math.radians(-8), 0, 0), bezel=.012); add(s)
    add(cyl('e_knob', .02, .02, (.02, .03, 1.225), M['amber'], rot=(math.radians(82), 0, 0), bevel=.004))
    add(box('e_blend', (.11, .08, .15), (-.17, .12, 1.12), M['gray'], bevel=.012))
    add(cyl('e_fm', .013, .13, (-.2, .07, 1.26), M['bag']))
    add(cyl('e_gas', .075, .62, (-.14, .14, .36), M['o2'], bevel=.03)); add(cyl('e_gast', .02, .08, (-.14, .14, .70), M['steel']))
    return r
EX, EY = -.84, -1.86
ec = ecmo((EX, EY, 0), math.radians(12))
bpy.context.view_layer.update()
ew = lambda p: tuple(ec.matrix_world @ Vector(p))
tube('e_dr', [(-.30, -.25, .70), (-.46, -.55, .78), (-.52, -1.0, .70), (-.62, -1.45, .62), ew((-.02, -.22, .60)), ew((-.08, -.21, .72))], .0085, M['red'])
tube('e_po', [ew((-.08, -.16, .775)), ew((.0, -.2, .86)), ew((.13, -.12, .92))], .0085, M['red'])
tube('e_rt', [ew((.13, -.10, .655)), ew((.2, -.2, .58)), (-.50, -1.35, .64), (-.44, -.9, .74), (-.40, -.50, .80), (-.26, -.22, .71)], .0085, M['red2'])

# ---------- ベッドサイドモニタ、輸液ポンプ ----------
box('m_arm1', (.05, .40, .05), (-.70, Y1 - .25, 1.97), M['offw'], bevel=.012)
box('m_arm2', (.05, .05, .22), (-.70, Y1 - .45, 1.90), M['offw'], bevel=.012)
mon = screen('mon', .52, .33, (-.70, Y1 - .50, 1.72), (math.radians(-6), 0, math.radians(-10)), bezel=.02, body=M['offw'])
box('m_back', (.50, .06, .30), (0, .05, 0), M['offw'], bevel=.02).parent = mon; bpy.data.objects['m_back'].matrix_parent_inverse = Matrix()
# 輸液ポール
PX, PY = -1.40, .62
cyl('ivp', .014, 2.0, (PX, PY, 1.05), M['steel']); cyl('ivb', .03, .04, (PX, PY, .07), M['dark'])
for a in range(5):
    t = a * math.tau / 5
    box(f'ivf{a}', (.30, .03, .025), (PX + .15 * math.cos(t), PY + .15 * math.sin(t), .05), M['dark'], rot=(0, 0, t), bevel=.008)
box('ivtop', (.34, .02, .02), (PX, PY, 2.04), M['steel'], bevel=.004)
for i, dx in enumerate((-.13, .12)):
    box(f'ivbag{i}', (.11, .035, .20), (PX + dx, PY, 1.86 - i * .02), M['bag'], bevel=.015)
    tube(f'ivl{i}', [(PX + dx, PY, 1.76), (PX + dx * .6, PY - .04, 1.5), (PX + .02, PY - .08, 1.2), (-.42, .50, .98), (-.30, .35, .86)], .003, M['bag'])
for i in range(3):
    z = 1.36 - i * .135
    box(f'pump{i}', (.30, .11, .115), (PX, PY - .07, z), M['offw'], bevel=.012)
    cyl(f'syr{i}', .014, .13, (PX + .06, PY - .135, z + .02), M['bag'], rot=(0, math.pi / 2, 0))
    screen(f'p{i}', .085, .045, (PX - .085, PY - .127, z + .005), (0, 0, 0), bezel=.004)

# ---------- 人：医師（ベッドの右）、看護師（輸液ポンプの前）、手前の席の技士（後ろ姿） ----------
SCRUB_DR, SCRUB_NS, SCRUB_CE = (.03, .10, .26), (.22, .42, .58), (.10, .33, .42)
CAPC, MASKC = (.10, .30, .42), (.72, .84, .92)
dr = mh.Human('dr'); mh.dress(dr, top=SCRUB_DR, pants=SCRUB_DR, cap=CAPC, mask=MASKC, sleeve=.5)
mh.legs_in(dr, 6); mh.arms_down(dr, 'L', down=44, fwd=8, elbow=22); mh.arms_down(dr, 'R', down=42, fwd=34, elbow=42)
dr.rot('neck01', (1, 0, 0), 10); dr.place((1.02, .52, 0), rz=-62)
ns = mh.Human('ns'); mh.dress(ns, top=SCRUB_NS, pants=SCRUB_NS, cap=CAPC, mask=MASKC, sleeve=.5)
mh.legs_in(ns, 6); mh.arms_down(ns, 'L', down=42, fwd=4, elbow=15); mh.arms_down(ns, 'R', down=36, fwd=62, elbow=35)
ns.place((-1.04, .26, 0), rz=-128)
ce = mh.Human('ce'); mh.dress(ce, top=SCRUB_CE, pants=SCRUB_CE, cap=CAPC, mask=MASKC, sleeve=.5)
mh.arms_down(ce, 'L', down=38, fwd=25, elbow=60); mh.arms_down(ce, 'R', down=38, fwd=25, elbow=60)
ce.rot('neck01', (1, 0, 0), 6); ce.place((.21, -3.30, 1.37 - ce.hz1), rz=172)

# ---------- 手前：スタッフの席の天板 ----------
box('counter', (6.4, .62, .05), (0, -2.76, .985), M['counter'], bevel=.012)
box('counterf', (6.4, .05, .14), (0, -2.47, .92), M['counter'], bevel=.01)
box('counterb', (6.4, .04, 1.0), (0, -3.05, .49), M['counter'], bevel=.006)   # 席の側の板（天板の下が見えないように）
# 席のタブレット（患者の経過を映す）、キーボード、ペン
box('tabst', (.10, .10, .09), (-.30, -2.60, 1.05), M['dark'], bevel=.01)
screen('tab', .29, .19, (-.30, -2.66, 1.125), (math.radians(-24), 0, math.radians(8)), bezel=.012)
box('kb', (.40, .13, .018), (.22, -2.68, 1.02), M['dark'], bevel=.006, rot=(0, 0, -.08))
cyl('pen', .005, .14, (-.02, -2.62, 1.016), M['blue'], rot=(0, math.pi / 2, .6))
cyl('cup', .035, .09, (.52, -2.62, 1.055), M['white'], bevel=.006)

# ---------- カメラ・描画 ----------
cd = bpy.data.cameras.new('cam'); cd.lens = 26; cd.sensor_width = 36
cam = bpy.data.objects.new('cam', cd); C.objects.link(cam); cam.location = (.02, -4.22, 1.52)
aim = Vector((.0, .30, 1.03)); cam.rotation_euler = (aim - cam.location).to_track_quat('-Z', 'Y').to_euler()
S.camera = cam
W = bpy.data.worlds.new('w'); S.world = W
try: W.use_nodes = True
except Exception: pass
bg = W.node_tree.nodes.get('Background'); bg.inputs[0].default_value = (.55, .62, .70, 1); bg.inputs[1].default_value = .22
S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'
S.render.resolution_x, S.render.resolution_y = (1600, 1000) if MODE == 'final' else (640, 400)
S.cycles.samples = 72 if MODE == 'final' else 20
S.cycles.max_bounces = 6; S.cycles.use_adaptive_sampling = True
try: S.cycles.use_denoising = True
except Exception: pass
S.render.threads_mode = 'AUTO'
S.view_settings.exposure = -.1
S.render.image_settings.file_format = 'PNG'
bpy.context.view_layer.update()

# 画面の四隅（画像上の位置 0..1、上が 0）
J = {'scr': {}}
for k, o in SCREENS.items():
    cs = []
    for v in o.data.vertices:
        c = world_to_camera_view(S, cam, o.matrix_world @ v.co); cs.append([round(c.x, 5), round(1 - c.y, 5)])
    J['scr'][k] = cs
json.dump(J, open(os.path.join(OUT, 'icu.json'), 'w'))
print('SCREENS', json.dumps(J))

def render(name):
    S.render.filepath = os.path.join(OUT, name); bpy.ops.render.render(write_still=True)

which = sys.argv[3] if len(sys.argv) > 3 else 'on,off,depth'
if os.environ.get('CROP'):
    x0, x1, y0, y1 = map(float, os.environ['CROP'].split(','))
    S.render.use_border = True; S.render.use_crop_to_border = True
    S.render.border_min_x, S.render.border_max_x, S.render.border_min_y, S.render.border_max_y = x0, x1, 1 - y1, 1 - y0
    S.render.resolution_x, S.render.resolution_y = 1600, 1000; S.cycles.samples = 24
if 'on' in which: render('icu_on.png')
if 'off' in which:
    for l in LAMPS: l.energy = 0
    M['lamp'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 0
    bg.inputs[1].default_value = .012
    kl = bpy.data.lights.new('night', 'AREA'); kl.size = 2; kl.energy = 6; kl.color = (.55, .7, 1)
    ko = bpy.data.objects.new('night', kl); C.objects.link(ko); ko.location = (1.5, -2.5, 2.6)
    if MODE == 'final': S.render.resolution_x, S.render.resolution_y = 1066, 666; S.cycles.samples = 48
    render('icu_off.png')
if 'depth' in which:
    dm = bpy.data.materials.new('depth')
    try: dm.use_nodes = True
    except Exception: pass
    nt = dm.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); cdn = nt.nodes.new('ShaderNodeCameraData')
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = .6; mr.inputs['From Max'].default_value = 6.2
    mr.inputs['To Min'].default_value = .30; mr.inputs['To Max'].default_value = 1.0
    nt.links.new(cdn.outputs['View Z Depth'], mr.inputs['Value']); nt.links.new(mr.outputs['Result'], em.inputs['Color']); nt.links.new(em.outputs[0], out.inputs['Surface'])
    bpy.context.view_layer.material_override = dm
    S.view_settings.view_transform = 'Raw'; S.view_settings.exposure = 0; S.cycles.samples = 4
    try: S.cycles.use_denoising = False
    except Exception: pass
    S.render.resolution_x, S.render.resolution_y = 800, 500
    render('icu_depth.png')
