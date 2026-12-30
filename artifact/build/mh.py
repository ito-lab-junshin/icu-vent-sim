# MakeHuman の人体（base.obj、既定の骨格と重み。どれも CC0）を Blender に読み、姿勢をつけ、服を着せる。
# 服は、体の面を写して外へふくらませたもの（上衣・ズボン・靴・髪・帽子・マスク）。
import bpy, bmesh, json, math, os
from mathutils import Vector, Matrix

D = os.environ.get('MH_DIR', '/home/claude/mh')
_cache = {}

def _load():
    if _cache: return _cache
    V = []; F = []; g = ''
    for ln in open(f'{D}/base.obj'):
        if ln.startswith('v '):
            x, y, z = map(float, ln.split()[1:4]); V.append((x * .1, -z * .1, y * .1))   # y 上 → z 上、1 = 1 m
        elif ln.startswith('g '): g = ln.split()[1]
        elif ln.startswith('f ') and g == 'body':
            F.append([int(t.split('/')[0]) - 1 for t in ln.split()[1:]])
    sk = json.load(open(f'{D}/default.mhskel')); W = json.load(open(f'{D}/default_weights.mhw'))['weights']
    used = sorted({i for f in F for i in f})
    z0 = min(V[i][2] for i in used)
    V = [(x, y, z - z0) for x, y, z in V]
    J = {k: sum((Vector(V[i]) for i in ix), Vector()) / len(ix) for k, ix in sk['joints'].items()}
    dom = {}; best = {}
    for b, lst in W.items():
        for i, w in lst:
            if w > best.get(i, 0): best[i] = w; dom[i] = b
    _cache.update(V=V, F=F, sk=sk, W=W, J=J, dom=dom, used=set(used))
    return _cache

def _mat(name, col, rough=.6):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    b = m.node_tree.nodes.get('Principled BSDF'); b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    try: b.inputs['Subsurface Weight'].default_value = 0
    except Exception: pass
    return m

class Human:
    def __init__(self, name, coll=None):
        c = _load(); self.c = c; self.name = name; coll = coll or bpy.context.collection; self.coll = coll
        # 骨格
        ad = bpy.data.armatures.new(name + '_rig'); arm = bpy.data.objects.new(name + '_rig', ad); coll.objects.link(arm)
        bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT')
        eb = {}
        for bn, b in c['sk']['bones'].items():
            e = ad.edit_bones.new(bn); e.head = c['J'][b['head']]; e.tail = c['J'][b['tail']]
            if (e.tail - e.head).length < 1e-4: e.tail = e.head + Vector((0, 0, .01))
            eb[bn] = e
        for bn, b in c['sk']['bones'].items():
            if b['parent']: eb[bn].parent = eb[b['parent']]
        bpy.ops.object.mode_set(mode='OBJECT'); self.arm = arm; arm.hide_render = True
        self.parts = []
        self.body = self._mesh('body', None)
        self.rest = {i: Vector(c['V'][i]) for i in c['used']}
        hv = [self.rest[i] for i in c['used'] if self.rest[i].z > c['J']['head____head'].z and abs(self.rest[i].x) < .13]
        self.hz0 = c['J']['head____head'].z; self.hz1 = max(v.z for v in hv); self.hy0 = min(v.y for v in hv); self.hy1 = max(v.y for v in hv)

    def _mesh(self, tag, keep, mat=None):
        """体の面（keep が None なら全部、そうでなければ keep(面の頂点番号) が真の面）で、骨格つきのメッシュを作る"""
        c = self.c; F = [f for f in c['F'] if keep is None or keep(f)]
        ids = sorted({i for f in F for i in f}); mp = {i: k for k, i in enumerate(ids)}
        me = bpy.data.meshes.new(f'{self.name}_{tag}'); me.from_pydata([c['V'][i] for i in ids], [], [[mp[i] for i in f] for f in F]); me.update()
        for p in me.polygons: p.use_smooth = True
        o = bpy.data.objects.new(f'{self.name}_{tag}', me); self.coll.objects.link(o)
        vg = {}
        for b, lst in c['W'].items():
            for i, w in lst:
                if i in mp:
                    if b not in vg: vg[b] = o.vertex_groups.new(name=b)
                    vg[b].add([mp[i]], w, 'REPLACE')
        o.parent = self.arm
        am = o.modifiers.new('arm', 'ARMATURE'); am.object = self.arm
        if mat: me.materials.append(mat)
        self.parts.append(o); return o

    # ---- 部位の選び方（休めの姿勢での位置と、いちばん効く骨） ----
    def sel(self, fn):
        c = self.c; S = {i for i in c['used'] if fn(c['dom'].get(i, ''), self.rest[i])}
        return S

    def wear(self, tag, S, col, puff=.012, smooth=6, rough=.75, thick=.004):
        """S の頂点だけでできた面を写し、外へふくらませて服にする"""
        o = self._mesh(tag, lambda f: all(i in S for i in f), _mat(f'{self.name}_{tag}', col, rough))
        d = o.modifiers.new('puff', 'DISPLACE'); d.strength = puff; d.mid_level = 0
        if smooth:
            s = o.modifiers.new('sm', 'CORRECTIVE_SMOOTH'); s.iterations = smooth; s.factor = .6; s.use_only_smooth = True
        so = o.modifiers.new('so', 'SOLIDIFY'); so.thickness = thick; so.offset = 1
        ss = o.modifiers.new('ss', 'SUBSURF'); ss.levels = 1; ss.render_levels = 1
        return o

    def skin(self, col=(.78, .57, .46), hide=()):
        """肌。hide の頂点だけでできた面（服の下）は作らない"""
        c = self.c; H = set(hide)
        inner = {i for i in H}
        bn = self.body.name; self.parts = [p for p in self.parts if p.name != bn]; bpy.data.objects.remove(self.body)
        self.body = self._mesh('body', lambda f: not all(i in inner for i in f), _mat(f'{self.name}_skin', col, .5))
        ss = self.body.modifiers.new('ss', 'SUBSURF'); ss.levels = 1; ss.render_levels = 1
        # 目
        for s in ('L', 'R'):
            p = self.c['J'][f'eye.{s}____head']
            bpy.ops.mesh.primitive_uv_sphere_add(radius=.0125, location=p, segments=20, ring_count=10)
            e = bpy.context.object; e.name = f'{self.name}_eye{s}'; e.data.materials.append(_mat('mh_eye', (.9, .9, .88), .2))
            for q in e.data.polygons: q.use_smooth = True
            bpy.ops.mesh.primitive_uv_sphere_add(radius=.0062, location=p + Vector((0, -.0085, 0)), segments=14, ring_count=8)
            i = bpy.context.object; i.name = f'{self.name}_iris{s}'; i.data.materials.append(_mat('mh_iris', (.03, .02, .015), .2))
            for x in (e, i):
                x.parent = self.arm; x.parent_type = 'BONE'; x.parent_bone = 'head'
                x.matrix_parent_inverse = (self.arm.matrix_world @ Matrix.Translation(self.arm.data.bones['head'].tail_local) @ self.arm.data.bones['head'].matrix_local.to_3x3().to_4x4()).inverted()
            self.parts += [e, i]
        return self.body

    # ---- 姿勢 ----
    def rot(self, bone, axis, deg):
        """骨を、その根元のまわりに、骨格の座標の軸 axis で deg 度まわす（親から順に呼ぶ）"""
        bpy.context.view_layer.update()
        pb = self.arm.pose.bones[bone]; M = pb.matrix.copy(); h = M.to_translation()
        R = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, Vector(axis)) @ Matrix.Translation(-h)
        pb.matrix = R @ M; bpy.context.view_layer.update()

    def place(self, loc, rz=0, rx=0):
        self.arm.location = loc; self.arm.rotation_euler = (math.radians(rx), 0, math.radians(rz)); bpy.context.view_layer.update()

    def point(self, joint):
        """休めの姿勢の関節の位置（骨格の座標）"""
        return self.c['J'][joint].copy()

    def world(self, bone, local_rest):
        """休めの姿勢で骨の近くにあった点が、いまどこにあるか（世界の座標）"""
        bpy.context.view_layer.update(); pb = self.arm.pose.bones[bone]
        return self.arm.matrix_world @ pb.matrix @ pb.bone.matrix_local.inverted() @ Vector(local_rest)

BODYB = {'root', 'pelvis', 'spine01', 'spine02', 'spine03', 'spine04', 'spine05', 'clavicle', 'shoulder01', 'breast', 'neck01', 'neck02', 'neck03',
         'upperarm01', 'upperarm02', 'lowerarm01', 'lowerarm02', 'wrist', 'upperleg01', 'upperleg02', 'lowerleg01', 'lowerleg02', 'foot'}

def dress(h, top, pants, shoes=(.9, .9, .9), hair=None, cap=None, mask=None, sleeve=.45, skin=(.78, .57, .46), gown=False):
    """上衣・ズボン・靴・髪か帽子・マスクを着せる。sleeve は、そでが上腕のどこまであるか（0〜1）"""
    J = h.c['J']; base = lambda d: d.split('.')[0]
    sh = abs(J['upperarm01.L____head'].x); el = abs(J['lowerarm01.L____head'].x); wr = abs(J['wrist.L____head'].x)
    cut = sh + (el - sh) * sleeve if sleeve <= 1 else el + (wr - el) * (sleeve - 1)
    crotch = J['upperleg01.L____head'].z; ankle = J['foot.L____head'].z; neck = J['neck01____head'].z
    is_finger = lambda d: d.startswith(('finger', 'metacarpal'))
    ARM = ('upperarm01', 'upperarm02', 'lowerarm01', 'lowerarm02', 'wrist')
    trunk = lambda d, p: not is_finger(d) and base(d) not in ARM and p.z < neck + .012 and (base(d) in BODYB)
    TOP = h.sel(lambda d, p: (trunk(d, p) and p.z > crotch - (.14 if gown else .07)) or (not is_finger(d) and base(d) in ARM[:4] and abs(p.x) < cut and p.z > crotch - .1))
    PANTS = h.sel(lambda d, p: trunk(d, p) and ankle + .03 < p.z < crotch + .14)
    SHOE = h.sel(lambda d, p: (base(d) == 'foot' or d.startswith('toe') or base(d) == 'lowerleg02') and p.z < ankle + .045)
    hz0, hz1, hy0, hy1 = h.hz0, h.hz1, h.hy0, h.hy1; hh = hz1 - hz0
    head = lambda d, p: p.z > hz0 - .01 and abs(p.x) < .13
    ez = J['eye.L____head'].z; tp = hz1 - ez
    tt = lambda p: (p.y - hy0) / (hy1 - hy0)          # 0：顔の前、1：頭のうしろ
    def line(p, front, side, back):                   # 生えぎわ・帽子のふちの高さ
        t = tt(p)
        if t < .22: return ez + front * tp
        if t < .5: return ez + front * tp + (side - front * tp) * (t - .22) / .28
        return ez + side + (back - side) * (t - .5) / .5
    HAIR = h.sel(lambda d, p: head(d, p) and p.z > line(p, .62, .012, -.055))
    CAP = h.sel(lambda d, p: head(d, p) and p.z > line(p, .50, .026, -.062))
    MASK = h.sel(lambda d, p: head(d, p) and tt(p) < .45 and ez - .125 < p.z < ez - .028 - max(0, tt(p) - .2) * .05)
    hide = set()
    if pants:
        h.wear('pants', PANTS, pants, puff=.014, smooth=10); hide |= PANTS
    if top:
        h.wear('top', TOP, top, puff=.022 if not gown else .02, smooth=12); hide |= TOP
    if shoes:
        h.wear('shoes', SHOE, shoes, puff=.012, smooth=4, rough=.5); hide |= SHOE
    # 服の縁より内側だけ、肌を省く
    nb = {}
    for f in h.c['F']:
        for a in f: nb.setdefault(a, set()).update(f)
    inner = {i for i in hide if nb.get(i, set()) <= hide}
    h.skin(skin, inner)
    if hair: h.wear('hair', HAIR, hair, puff=.012, smooth=0, rough=.55, thick=.004)
    if cap:
        o = h.wear('cap', CAP, cap, puff=.022, smooth=0, rough=.85, thick=.003)
        # 不織布の帽子のしわ：面を細かくして、頂点を法線の向きに不規則に動かす
        from mathutils import noise
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=2, use_grid_fill=True, smooth=.6)
        bm.normal_update()
        zc = max(v.co.z for v in bm.verts)
        for v in bm.verts:
            n = noise.turbulence(v.co * 46, 3, False) * .011 + noise.noise(v.co * 14) * .008
            v.co += v.normal * (n + .010 * max(0, 1 - (zc - v.co.z) / .12))
        bm.to_mesh(o.data); bm.free()
        for q in o.data.polygons: q.use_smooth = True
    if mask: h.wear('mask', MASK, mask, puff=.014, smooth=1, rough=.85, thick=.003)
    return h

def arms_down(h, side, down=38, fwd=0, elbow=0, twist=0):
    """A 字の腕を下ろす。down：下ろす角度、fwd：前へ上げる角度、elbow：ひじを曲げる角度"""
    s = 1 if side == 'L' else -1
    h.rot(f'upperarm01.{side}', (0, 1, 0), s * down)       # 体の前後の軸で、腕を下ろす
    if fwd: h.rot(f'upperarm01.{side}', (1, 0, 0), fwd)    # 左右の軸で、前へ上げる
    if twist: h.rot(f'upperarm01.{side}', (0, 0, 1), s * twist)
    if elbow:
        bpy.context.view_layer.update(); P = h.arm.pose.bones
        a = (P[f'lowerarm01.{side}'].head - P[f'upperarm01.{side}'].head).normalized()
        f = (P[f'wrist.{side}'].head - P[f'lowerarm01.{side}'].head).normalized()
        ax = a.cross(f)
        if ax.length < .05: ax = Vector((-1, 0, 0))
        h.rot(f'lowerarm01.{side}', ax.normalized(), elbow)

def legs_in(h, deg=5):
    """開いた足を閉じる"""
    h.rot('upperleg01.L', (0, 1, 0), deg); h.rot('upperleg01.R', (0, 1, 0), -deg)
