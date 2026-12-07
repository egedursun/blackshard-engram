import io
import json
import struct

import cv2
import numpy as np
import torch

POSE_PARAMS = 136
INFLUENCES = 4


def _quat_to_matrix(q):
    x, y, z, w = q / np.linalg.norm(q)
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def _matrix_to_quat(r):
    t = np.trace(r)
    if t > 0:
        s = np.sqrt(1 + t) * 2
        q = [(r[2, 1] - r[1, 2]) / s, (r[0, 2] - r[2, 0]) / s, (r[1, 0] - r[0, 1]) / s, 0.25 * s]
    elif r[0, 0] > r[1, 1] and r[0, 0] > r[2, 2]:
        s = np.sqrt(1 + r[0, 0] - r[1, 1] - r[2, 2]) * 2
        q = [0.25 * s, (r[0, 1] + r[1, 0]) / s, (r[0, 2] + r[2, 0]) / s, (r[2, 1] - r[1, 2]) / s]
    elif r[1, 1] > r[2, 2]:
        s = np.sqrt(1 + r[1, 1] - r[0, 0] - r[2, 2]) * 2
        q = [(r[0, 1] + r[1, 0]) / s, 0.25 * s, (r[1, 2] + r[2, 1]) / s, (r[0, 2] - r[2, 0]) / s]
    else:
        s = np.sqrt(1 + r[2, 2] - r[0, 0] - r[1, 1]) * 2
        q = [(r[0, 2] + r[2, 0]) / s, (r[1, 2] + r[2, 1]) / s, 0.25 * s, (r[1, 0] - r[0, 1]) / s]
    q = np.array(q)
    return q / np.linalg.norm(q)


def _joint_matrix(state):
    m = np.eye(4)
    m[:3, :3] = _quat_to_matrix(state[3:7]) * state[7]
    m[:3, 3] = state[:3]
    return m


class Character:
    def __init__(self, mhr):
        ct = mhr.character_torch
        self.mhr = mhr
        self.names = [str(n) for n in ct.skeleton.joint_names]
        self.parents = ct.skeleton.joint_parents.numpy().astype(int)
        self.faces = ct.mesh.faces.numpy().astype(np.int64)
        self.uv = ct.mesh.texcoords.numpy().astype(np.float64)
        self.uv_faces = ct.mesh.texcoord_faces.numpy().astype(np.int64)
        vertex = ct.linear_blend_skinning.vert_indices_flattened.numpy()
        joint = ct.linear_blend_skinning.skin_indices_flattened.numpy()
        weight = ct.linear_blend_skinning.skin_weights_flattened.numpy()
        count = int(ct.blend_shape.base_shape.shape[0])
        weights = np.zeros((count, len(self.names)))
        np.add.at(weights, (vertex, joint), weight)
        order = np.argsort(-weights, axis=1)[:, :INFLUENCES]
        top = np.take_along_axis(weights, order, axis=1)
        self.joints4 = order.astype(np.uint16)
        self.weights4 = (top / top.sum(1, keepdims=True)).astype(np.float32)

    def pose(self, shape, scales, correctives=True):
        params = np.concatenate([np.zeros(POSE_PARAMS), scales]).astype(np.float32)
        with torch.no_grad():
            vertices, skeleton = self.mhr(torch.tensor(shape, dtype=torch.float32)[None], torch.tensor(params)[None], torch.zeros(1, 72), correctives)
        vertices = vertices[0].numpy().astype(np.float64)
        joints = np.stack([_joint_matrix(s) for s in skeleton[0].numpy().astype(np.float64)])
        return vertices, joints


def _placement(vertices_cm, height_m):
    height_cm = vertices_cm[:, 1].max() - vertices_cm[:, 1].min()
    scale = height_m / (height_cm / 100.0) / 100.0
    world = np.eye(4)
    world[:3, :3] *= scale
    world[:3, 3] = [-(vertices_cm[:, 0].max() + vertices_cm[:, 0].min()) / 2 * scale, -vertices_cm[:, 1].min() * scale, 0.0]
    return world, height_cm


def build_glb(character, shape, scales, texture_bgr, height_m, path):
    vertices_cm, joints_cm = character.pose(shape, scales)
    world, model_height_cm = _placement(vertices_cm, height_m)
    inverse = np.linalg.inv(world)
    vertices = (np.c_[vertices_cm, np.ones(len(vertices_cm))] @ world.T)[:, :3]
    joints = np.einsum("ij,njk,kl->nil", world, joints_cm, inverse)
    faces, uv, uv_faces = character.faces, character.uv, character.uv_faces

    face_normal = np.cross(vertices[faces[:, 1]] - vertices[faces[:, 0]], vertices[faces[:, 2]] - vertices[faces[:, 0]])
    normals = np.zeros_like(vertices)
    for k in range(3):
        np.add.at(normals, faces[:, k], face_normal)
    normals /= np.linalg.norm(normals, axis=1, keepdims=True) + 1e-12

    pairs = np.stack([faces.reshape(-1), uv_faces.reshape(-1)], 1)
    unique, inverse_index = np.unique(pairs, axis=0, return_inverse=True)
    source_vertex, source_uv = unique[:, 0], unique[:, 1]
    positions = vertices[source_vertex].astype(np.float32)
    indices = inverse_index.reshape(-1).astype(np.uint32)

    attributes = [
        (positions, 5126, "VEC3", True),
        (normals[source_vertex].astype(np.float32), 5126, "VEC3", False),
        (np.stack([uv[source_uv, 0], 1.0 - uv[source_uv, 1]], 1).astype(np.float32), 5126, "VEC2", False),
        (character.joints4[source_vertex], 5123, "VEC4", False),
        (character.weights4[source_vertex], 5126, "VEC4", False),
    ]
    ok, jpeg = cv2.imencode(".jpg", texture_bgr, [cv2.IMWRITE_JPEG_QUALITY, 92])
    if not ok:
        raise RuntimeError("texture encoding failed")

    blob = io.BytesIO()
    views, accessors = [], []

    def view(data, target=None):
        while blob.tell() % 4:
            blob.write(b"\0")
        entry = {"buffer": 0, "byteOffset": blob.tell(), "byteLength": len(data)}
        blob.write(data)
        if target:
            entry["target"] = target
        views.append(entry)
        return len(views) - 1

    def accessor(array, component, kind, target=None, bounds=False):
        entry = {"bufferView": view(array.tobytes(), target), "componentType": component, "count": int(array.shape[0]), "type": kind}
        if bounds:
            entry["min"] = array.min(0).tolist()
            entry["max"] = array.max(0).tolist()
        accessors.append(entry)
        return len(accessors) - 1

    names = ["POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0"]
    primitive = {name: accessor(array, component, kind, 34962, bounds) for name, (array, component, kind, bounds) in zip(names, attributes)}
    index_accessor = accessor(indices, 5125, "SCALAR", 34963)
    inverse_bind = accessor(np.stack([np.linalg.inv(j).T.reshape(-1) for j in joints]).astype(np.float32), 5126, "MAT4")
    image_view = view(jpeg.tobytes())

    parents = character.parents
    nodes = []
    for j, name in enumerate(character.names):
        p = parents[j]
        local = joints[j] if p < 0 else np.linalg.inv(joints[p]) @ joints[j]
        scale = np.linalg.norm(local[:3, 0])
        node = {"name": name, "translation": local[:3, 3].tolist(), "rotation": _matrix_to_quat(local[:3, :3] / scale).tolist()}
        if abs(scale - 1) > 1e-6:
            node["scale"] = [float(scale)] * 3
        children = [k for k in range(len(parents)) if parents[k] == j]
        if children:
            node["children"] = children
        nodes.append(node)
    roots = [j for j in range(len(parents)) if parents[j] < 0]
    nodes.append({"name": "body", "mesh": 0, "skin": 0})

    while blob.tell() % 4:
        blob.write(b"\0")
    binary = blob.getvalue()
    document = {
        "asset": {"version": "2.0", "generator": "BlackShard body engine"},
        "scene": 0,
        "scenes": [{"nodes": roots + [len(nodes) - 1]}],
        "nodes": nodes,
        "skins": [{"joints": list(range(len(parents))), "inverseBindMatrices": inverse_bind, "skeleton": roots[0]}],
        "meshes": [{"name": "body", "primitives": [{"attributes": primitive, "indices": index_accessor, "material": 0}]}],
        "materials": [{"name": "body", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0.0, "roughnessFactor": 0.85}}],
        "textures": [{"source": 0, "sampler": 0}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
        "images": [{"bufferView": image_view, "mimeType": "image/jpeg"}],
        "buffers": [{"byteLength": len(binary)}],
        "accessors": accessors,
        "bufferViews": views,
    }
    header = json.dumps(document, separators=(",", ":")).encode()
    header += b" " * ((4 - len(header) % 4) % 4)
    tmp = path + ".tmp"
    with open(tmp, "wb") as handle:
        handle.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(header) + 8 + len(binary)))
        handle.write(struct.pack("<II", len(header), 0x4E4F534A))
        handle.write(header)
        handle.write(struct.pack("<II", len(binary), 0x004E4942))
        handle.write(binary)
    return tmp, model_height_cm
