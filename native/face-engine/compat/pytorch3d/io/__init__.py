from collections import namedtuple

import torch

from pytorch3d._missing import module_getattr

Faces = namedtuple("Faces", "verts_idx normals_idx textures_idx materials_idx")
Properties = namedtuple("Properties", "normals verts_uvs material_colors texture_images texture_atlas")


def _index(token, count):
    value = int(token)
    return value - 1 if value > 0 else count + value


def load_obj(f, load_textures=True, device="cpu", **kwargs):
    verts, uvs, normals = [], [], []
    faces_v, faces_t, faces_n = [], [], []
    with open(f, "r", encoding="utf-8") as handle:
        for line in handle:
            parts = line.strip().split()
            if not parts:
                continue
            tag = parts[0]
            if tag == "v":
                verts.append([float(x) for x in parts[1:4]])
            elif tag == "vt":
                uvs.append([float(x) for x in parts[1:3]])
            elif tag == "vn":
                normals.append([float(x) for x in parts[1:4]])
            elif tag == "f":
                corners = [p.split("/") for p in parts[1:]]
                for i in range(1, len(corners) - 1):
                    tri = [corners[0], corners[i], corners[i + 1]]
                    faces_v.append([_index(c[0], len(verts)) for c in tri])
                    faces_t.append([_index(c[1], len(uvs)) if len(c) > 1 and c[1] else -1 for c in tri])
                    faces_n.append([_index(c[2], len(normals)) if len(c) > 2 and c[2] else -1 for c in tri])
    verts_t = torch.tensor(verts, dtype=torch.float32, device=device)
    faces = Faces(
        verts_idx=torch.tensor(faces_v, dtype=torch.int64, device=device),
        normals_idx=torch.tensor(faces_n, dtype=torch.int64, device=device),
        textures_idx=torch.tensor(faces_t, dtype=torch.int64, device=device),
        materials_idx=torch.full((len(faces_v),), -1, dtype=torch.int64, device=device),
    )
    aux = Properties(
        normals=torch.tensor(normals, dtype=torch.float32, device=device) if normals else None,
        verts_uvs=torch.tensor(uvs, dtype=torch.float32, device=device) if uvs else None,
        material_colors=None,
        texture_images=None,
        texture_atlas=None,
    )
    return verts_t, faces, aux


__getattr__ = module_getattr("pytorch3d.io")
