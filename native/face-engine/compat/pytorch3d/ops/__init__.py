import torch
import torch.nn as nn

from pytorch3d._missing import module_getattr
from pytorch3d.structures import Meshes


class SubdivideMeshes(nn.Module):
    def __init__(self, meshes=None):
        super().__init__()
        self.precomputed = False
        if meshes is not None:
            mesh = meshes[0]
            with torch.no_grad():
                self.register_buffer("_subdivided_faces", self.subdivide_faces(mesh))
                self._edges = mesh.edges_packed().clone()
            self.precomputed = True

    def subdivide_faces(self, meshes):
        faces = meshes.faces_packed()
        f2e = meshes.faces_packed_to_edges_packed() + meshes.verts_packed().shape[0]
        f0 = torch.stack([faces[:, 0], f2e[:, 2], f2e[:, 1]], dim=1)
        f1 = torch.stack([faces[:, 1], f2e[:, 0], f2e[:, 2]], dim=1)
        f2 = torch.stack([faces[:, 2], f2e[:, 1], f2e[:, 0]], dim=1)
        return torch.cat([f0, f1, f2, f2e], dim=0)

    def forward(self, meshes, feats=None):
        if not self.precomputed:
            self.__init__(meshes)
        verts = meshes.verts_padded()
        edges = self._edges.to(verts.device)
        new_verts = torch.cat([verts, verts[:, edges].mean(dim=2)], dim=1)
        new_faces = self._subdivided_faces.to(verts.device).view(1, -1, 3).expand(verts.shape[0], -1, -1)
        new_meshes = Meshes(new_verts, new_faces)
        if feats is None:
            return new_meshes
        if feats.dim() == 2:
            feats = feats.view(verts.shape[0], verts.shape[1], feats.shape[1])
        new_feats = torch.cat([feats, feats[:, edges].mean(dim=2)], dim=1)
        return new_meshes, new_feats


def mesh_face_areas_normals(verts, faces):
    tris = verts[faces]
    cross = torch.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0], dim=1)
    norm = cross.norm(dim=1, keepdim=True)
    return (norm[:, 0] / 2), cross / norm.clamp(min=1e-12)


__getattr__ = module_getattr("pytorch3d.ops")
