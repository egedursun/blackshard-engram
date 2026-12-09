import io

import numpy as np
import torch
from PIL import Image

from media_probe import frames_every

SIDE = 256


def frames_of(path):
    images, seconds = frames_every(path, 1.0)
    arrays = []
    for image in images:
        buffer = io.BytesIO()
        image.resize((SIDE, SIDE), Image.Resampling.BICUBIC).save(buffer, format="JPEG", quality=90)
        arrays.append(np.asarray(Image.open(io.BytesIO(buffer.getvalue())).convert("RGB")))
    return torch.from_numpy(np.stack(arrays)).permute(0, 3, 1, 2).contiguous(), seconds
