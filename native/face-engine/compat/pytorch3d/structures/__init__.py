import torch

from pytorch3d._missing import module_getattr


class Meshes:
    def __init__(self, verts, faces, textures=None):
        if isinstance(verts, (list, tuple)):
            verts = torch.stack(list(verts), dim=0)
        if isinstance(faces, (list, tuple)):
            faces = torch.stack(list(faces), dim=0)
        if verts.dim() == 2:
            verts = verts[None]
        if faces.dim() == 2:
            faces = faces[None]
        if faces.shape[0] == 1 and verts.shape[0] > 1:
            faces = faces.expand(verts.shape[0], -1, -1)
        self._verts = verts
        self._faces = faces.long()
        self._edges = None
        self._faces_to_edges = None

    def __len__(self):
        return self._verts.shape[0]

    def __getitem__(self, index):
        if isinstance(index, int):
            return Meshes(self._verts[index:index + 1], self._faces[index:index + 1])
        raise TypeError("Meshes supports integer indexing only")

    @property
    def device(self):
        return self._verts.device

    def verts_list(self):
        return list(self._verts.unbind(0))

    def faces_list(self):
        return list(self._faces.unbind(0))

    def verts_padded(self):
        return self._verts

    def faces_padded(self):
        return self._faces

    def verts_packed(self):
        return self._verts.reshape(-1, self._verts.shape[-1])

    def faces_packed(self):
        offsets = torch.arange(len(self), device=self._faces.device).view(-1, 1, 1) * self._verts.shape[1]
        return (self._faces + offsets).reshape(-1, 3)

    def _compute_edges(self):
        if self._edges is not None:
            return
        faces = self.faces_packed()
        count = faces.shape[0]
        v0, v1, v2 = faces.chunk(3, dim=1)
        edges = torch.cat([torch.cat([v1, v2], 1), torch.cat([v2, v0], 1), torch.cat([v0, v1], 1)], dim=0)
        edges, _ = edges.sort(dim=1)
        total = self.verts_packed().shape[0]
        hashed = total * edges[:, 0] + edges[:, 1]
        unique, inverse = torch.unique(hashed, return_inverse=True)
        self._edges = torch.stack([unique // total, unique % total], dim=1)
        self._faces_to_edges = inverse.reshape(3, count).t()

    def edges_packed(self):
        self._compute_edges()
        return self._edges

    def faces_packed_to_edges_packed(self):
        self._compute_edges()
        return self._faces_to_edges

    def laplacian_packed(self):
        verts = self.verts_packed()
        count = verts.shape[0]
        e0, e1 = self.edges_packed().unbind(1)
        idx = torch.cat([torch.stack([e0, e1], 1), torch.stack([e1, e0], 1)], 0).t()
        ones = torch.ones(idx.shape[1], dtype=torch.float32, device=verts.device)
        adjacency = torch.sparse_coo_tensor(idx, ones, (count, count))
        degree = torch.sparse.sum(adjacency, dim=1).to_dense()
        d0 = degree[e0]
        d1 = degree[e1]
        d0 = torch.where(d0 > 0.0, 1.0 / d0, d0)
        d1 = torch.where(d1 > 0.0, 1.0 / d1, d1)
        lap = torch.sparse_coo_tensor(idx, torch.cat([d0, d1]), (count, count))
        diag = torch.arange(count, device=verts.device)
        eye = torch.sparse_coo_tensor(torch.stack([diag, diag]), torch.ones(count, device=verts.device), (count, count))
        return (lap - eye).coalesce()


__getattr__ = module_getattr("pytorch3d.structures")
