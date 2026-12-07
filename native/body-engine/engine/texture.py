import cv2
import numpy as np

SIZE = 2048
SHARPNESS = 16
MIN_SHARED = 2000


class UvRaster:
    def __init__(self, faces, uv, uv_faces, size=SIZE):
        self.size = size
        self.faces = faces.astype(np.int64)
        uv_faces = uv_faces.astype(np.int64)
        pixels = np.stack([uv[:, 0] * (size - 1), (1 - uv[:, 1]) * (size - 1)], 1)
        face_id = np.zeros((size, size), np.int32)
        for i, triangle in enumerate(uv_faces):
            cv2.fillConvexPoly(face_id, np.round(pixels[triangle]).astype(np.int32), int(i) + 1)
        self.inside = face_id > 0
        self.ys, self.xs = np.nonzero(face_id)
        self.face = face_id[self.ys, self.xs] - 1
        a, b, c = pixels[uv_faces[self.face, 0]], pixels[uv_faces[self.face, 1]], pixels[uv_faces[self.face, 2]]
        p = np.stack([self.xs, self.ys], 1).astype(np.float64)
        v0, v1, v2 = b - a, c - a, p - a
        den = v0[:, 0] * v1[:, 1] - v1[:, 0] * v0[:, 1]
        den[np.abs(den) < 1e-12] = 1e-12
        b1 = (v2[:, 0] * v1[:, 1] - v1[:, 0] * v2[:, 1]) / den
        b2 = (v0[:, 0] * v2[:, 1] - v2[:, 0] * v0[:, 1]) / den
        bary = np.clip(np.stack([1 - b1 - b2, b1, b2], 1), 0, 1)
        self.bary = (bary / bary.sum(1, keepdims=True)).astype(np.float32)

    def sample(self, image, frame):
        height, width = image.shape[:2]
        faces = self.faces
        mask = cv2.erode(frame["mask"], np.ones((5, 5), np.uint8)) > 0
        p = frame["vertices"] + frame["cam_t"]
        f = frame["focal"]
        uv = np.stack([f * p[:, 0] / p[:, 2] + width / 2, f * p[:, 1] / p[:, 2] + height / 2], 1)
        order = np.argsort(-p[faces, 2].mean(1))
        visible = np.zeros((height, width, 3), np.uint8)
        for i in order:
            c = int(i) + 1
            cv2.fillConvexPoly(visible, np.round(uv[faces[i]]).astype(np.int32), (c & 255, (c >> 8) & 255, (c >> 16) & 255))
        visible_id = visible[..., 0].astype(np.int64) + (visible[..., 1].astype(np.int64) << 8) + (visible[..., 2].astype(np.int64) << 16) - 1
        del visible
        bary = self.bary[:, :, None]
        tri = faces[self.face]
        pixel = (bary * uv[tri]).sum(1)
        point = (bary * p[tri]).sum(1)
        px = np.clip(np.round(pixel[:, 0]).astype(np.int64), 0, width - 1)
        py = np.clip(np.round(pixel[:, 1]).astype(np.int64), 0, height - 1)
        ok = np.zeros(len(self.face), bool)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                ok |= visible_id[np.clip(py + dy, 0, height - 1), np.clip(px + dx, 0, width - 1)] == self.face
        ok &= mask[py, px]
        normal = np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]])
        normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-12
        view = -point / np.linalg.norm(point, axis=1, keepdims=True)
        facing = np.abs((normal * view).sum(1))
        return np.where(ok, facing, 0.0).astype(np.float32), image[py, px]


def _gains(facing, colors):
    count = len(colors)
    seen = facing > 0.3
    rows, rhs = [], []
    for i in range(count):
        for j in range(i + 1, count):
            both = seen[i] & seen[j]
            if both.sum() < MIN_SHARED:
                continue
            mi = np.log(np.median(colors[i][both].astype(np.float32), 0) + 1)
            mj = np.log(np.median(colors[j][both].astype(np.float32), 0) + 1)
            row = np.zeros(count)
            row[i], row[j] = 1, -1
            rows.append(row)
            rhs.append(mj - mi)
    rows.append(np.ones(count))
    rhs.append(np.zeros(3))
    return np.exp(np.linalg.lstsq(np.array(rows), np.array(rhs), rcond=None)[0]).astype(np.float32)


def blend(raster, samples):
    facing = np.stack([s[0] for s in samples])
    colors = np.stack([s[1] for s in samples])
    gain = _gains(facing, colors)
    log_weight = np.where(facing > 0, SHARPNESS * np.log(np.maximum(facing, 1e-30)), -np.inf).astype(np.float32)
    have = (facing > 0).any(0)
    log_weight -= np.where(np.isfinite(log_weight).any(0), log_weight.max(0), 0)[None]
    total = np.zeros((facing.shape[1], 3), np.float32)
    weight = np.zeros(facing.shape[1], np.float32)
    for k in range(len(samples)):
        w = np.exp(log_weight[k])
        total += w[:, None] * (colors[k].astype(np.float32) * gain[k])
        weight += w
    texture = np.zeros((raster.size, raster.size, 3), np.uint8)
    texture[raster.ys[have], raster.xs[have]] = (total[have] / weight[have, None]).clip(0, 255).astype(np.uint8)
    holes = np.zeros((raster.size, raster.size), np.uint8)
    holes[raster.ys[~have], raster.xs[~have]] = 255
    return texture, holes, float(have.mean())


def fill(texture, holes, inside, lama_path):
    import onnxruntime as ort

    size = texture.shape[0]
    session = ort.InferenceSession(lama_path, providers=["CPUExecutionProvider"])
    small = cv2.resize(texture, (512, 512), interpolation=cv2.INTER_AREA)
    small_mask = (cv2.resize(holes, (512, 512), interpolation=cv2.INTER_NEAREST) > 0).astype(np.float32)
    x = cv2.cvtColor(small, cv2.COLOR_BGR2RGB).astype(np.float32).transpose(2, 0, 1)[None] / 255
    out = session.run(None, {"image": x, "mask": small_mask[None, None]})[0][0].transpose(1, 2, 0)
    out = out if out.max() > 2 else out * 255
    filled = cv2.resize(cv2.cvtColor(out.clip(0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR), (size, size), interpolation=cv2.INTER_CUBIC)
    final = texture.copy()
    final[holes > 0] = filled[holes > 0]
    padded = cv2.dilate(final, np.ones((5, 5), np.uint8))
    final[~inside] = padded[~inside]
    return final
