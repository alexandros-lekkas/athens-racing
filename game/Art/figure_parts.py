# MakeHuman parts for the driver's figure (Art/figure.py): the hm08 base mesh
# with its morph targets, clothes and hair fitted to it, and the default
# skeleton posed as a person sits in the car. NumPy only, no Blender.
#
# All assets are CC0 (see LICENSING.md); no MakeHuman code is used. Units:
# metres after `Body`, MakeHuman axes (X the figure's left, Y up, Z forward).
# `shell` turns them into the car shell's: X forward, Y up, Z right.
import json, os
import numpy as np


def obj(path):
    """Vertices, UVs and faces [(group, vertex ids, uv ids)] of one OBJ."""
    v, vt, f, group = [], [], [], ''
    for line in open(path, encoding='utf8', errors='ignore'):
        k = line.split()
        if not k: continue
        if k[0] == 'v': v.append([float(x) for x in k[1:4]])
        elif k[0] == 'vt': vt.append([float(x) for x in k[1:3]])
        elif k[0] == 'g': group = k[1] if len(k) > 1 else ''
        elif k[0] == 'f':
            q = [t.split('/') for t in k[1:]]
            f.append((group, [int(t[0]) - 1 for t in q], [int(t[1]) - 1 for t in q] if len(q[0]) > 1 and q[0][1] else None))
    return np.array(v), np.array(vt), f


class Body:
    def __init__(self, src, targets, scale):
        self.v, self.uv, self.faces = obj(os.path.join(src, 'base.obj'))
        for name, k in targets:
            for line in open(os.path.join(src, 'targets', name + '.target')):
                if line[0].isdigit():
                    i, dx, dy, dz = line.split()
                    self.v[int(i)] += np.array([float(dx), float(dy), float(dz)]) * k
        self.fit = self.v.copy()              # decimetres: what the clothes were fitted to
        self.k = .1 * scale
        self.v = self.v * self.k
        skel = json.load(open(os.path.join(src, 'default.mhskel')))
        self.bones = skel['bones']
        self.joint = {n: self.v[ids].mean(axis=0) for n, ids in skel['joints'].items()}
        self.head = {b: self.joint[d['head']] for b, d in self.bones.items()}
        self.tail = {b: self.joint[d['tail']] for b, d in self.bones.items()}
        self.names = list(self.bones)
        self.w = np.zeros((len(self.v), len(self.names)))
        at = {b: i for i, b in enumerate(self.names)}
        for b, lst in json.load(open(os.path.join(src, 'default_weights.mhw')))['weights'].items():
            for i, w in lst: self.w[int(i), at[b]] = w
        s = self.w.sum(axis=1, keepdims=True)
        self.w = np.divide(self.w, s, out=np.zeros_like(self.w), where=s > 0)

    def wear(self, folder, name):
        """A fitted part (.mhclo): vertices, UVs, faces and bone weights."""
        v, uv, faces = obj(os.path.join(folder, name + '.obj'))
        scale = np.ones(3); rows = []; on = False
        for line in open(os.path.join(folder, name + '.mhclo'), encoding='utf8', errors='ignore'):
            k = line.split()
            if not k or k[0][0] == '#': continue
            if k[0] in ('x_scale', 'y_scale', 'z_scale'):
                a, b, d = int(k[1]), int(k[2]), float(k[3]); ax = 'xyz'.index(k[0][0])
                scale[ax] = abs(self.fit[a][ax] - self.fit[b][ax]) / d
            elif k[0] == 'verts': on = True
            elif on:
                if not k[0].lstrip('-').isdigit(): on = False; continue
                rows.append([float(x) for x in k])
        out, w = np.zeros((len(v), 3)), np.zeros((len(v), len(self.names)))
        for i, r in enumerate(rows[:len(v)]):
            if len(r) == 1:
                out[i] = self.fit[int(r[0])]; w[i] = self.w[int(r[0])]
            else:
                ids = [int(x) for x in r[:3]]; b = np.array(r[3:6])
                out[i] = b @ self.fit[ids] + np.array(r[6:9]) * scale
                w[i] = np.clip(b, 0, None) @ self.w[ids]
        w /= np.maximum(w.sum(axis=1, keepdims=True), 1e-9)
        return out * self.k, uv, faces, w

    def pose(self, world):
        """World rotations by bone name (3x3, rest to pose; a bone without one
        follows its parent) and joint overrides -> a 4x4 per bone."""
        M = {}
        for b in self.names:
            chain = []; x = b
            while x is not None and x not in M: chain.append(x); x = self.bones[x]['parent']
            for x in reversed(chain):
                p = self.bones[x]['parent']; P = M[p] if p else np.eye(4)
                r = world.get(x); R = P[:3, :3] if r is None else r
                at = world.get('@' + x)
                if at is None: at = P[:3, :3] @ self.head[x] + P[:3, 3]
                m = np.eye(4); m[:3, :3] = R; m[:3, 3] = at - R @ self.head[x]; M[x] = m
        return np.stack([M[b] for b in self.names])


def skin(v, w, M):
    h = np.concatenate([v, np.ones((len(v), 1))], axis=1)
    return np.einsum('nb,bij,nj->ni', w, M, h)[:, :3]


def turn(axis, a):
    x, y, z = np.asarray(axis, float) / np.linalg.norm(axis); c, s = np.cos(a), np.sin(a)
    K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + s * K + (1 - c) * K @ K


def align(a, b):
    """The shortest rotation that takes direction a to b."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    n = np.cross(a, b); l = np.linalg.norm(n)
    return np.eye(3) if l < 1e-9 else turn(n, np.arctan2(l, a @ b))


S = np.array([[0., 0, 1], [0, 1, 0], [-1, 0, 0]])     # MakeHuman to shell axes
shell = lambda p: np.asarray(p) @ S.T
unshell = lambda p: np.asarray(p) @ S
