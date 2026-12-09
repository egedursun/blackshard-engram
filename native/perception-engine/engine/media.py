import io
import math
from collections import deque

import av
import numpy as np
from PIL import Image


class MediaError(Exception):
    def __init__(self, kind, message):
        super().__init__(message)
        self.kind = kind


def _video_stream(container):
    for stream in container.streams.video:
        if not stream.disposition & av.stream.Disposition.attached_pic:
            return stream
    return None


def _open(path):
    try:
        return av.open(str(path))
    except (av.error.FFmpegError, OSError) as error:
        raise MediaError("unreadable", f"cannot open the file: {error}") from error


def _origin(container):
    return container.start_time / av.time_base if container.start_time is not None else 0.0


def _seconds(container, stream):
    if stream is not None and stream.duration is not None and stream.time_base is not None:
        return float(stream.duration * stream.time_base)
    if container.duration:
        return container.duration / av.time_base
    return 0.0


def probe(path):
    with _open(path) as container:
        video = _video_stream(container)
        audio = container.streams.audio[0] if container.streams.audio else None
        seconds = max(_seconds(container, video) if video is not None else 0.0, _seconds(container, audio) if audio is not None else 0.0, _seconds(container, None))
        return {"video": video is not None, "audio": audio is not None, "duration_ms": int(round(seconds * 1000))}


def upright(frame):
    image = frame.to_image()
    rotation = getattr(frame, "rotation", 0) or 0
    return image.rotate(rotation, expand=True) if rotation % 360 else image


def video_seconds(path):
    with _open(path) as container:
        stream = _video_stream(container)
        if stream is None:
            raise MediaError("no_stream", "the file has no video stream")
        return _seconds(container, stream)


def frames(path, step, start=0.0, end=None):
    with _open(path) as container:
        stream = _video_stream(container)
        if stream is None:
            raise MediaError("no_stream", "the file has no video stream")
        stream.thread_type = "AUTO"
        seconds = _seconds(container, stream)
        last = seconds if end is None else min(seconds, end)
        count = max(1, math.ceil(round(last * 1000) / round(step * 1000)))
        origin = _origin(container)
        index = max(0, int(start // step))
        if index * step > 1.0:
            container.seek(int((index * step - 1.0 + origin) / stream.time_base), stream=stream, backward=True, any_frame=False)
        for frame in container.decode(stream):
            if frame.pts is None:
                continue
            t = float(frame.pts * stream.time_base) - origin
            while index < count and t + 1e-3 >= index * step:
                yield index, upright(frame)
                index += 1
            if index >= count:
                return


def student_frame(image, side):
    buffer = io.BytesIO()
    image.resize((side, side), Image.Resampling.BICUBIC).save(buffer, format="JPEG", quality=90)
    return np.asarray(Image.open(io.BytesIO(buffer.getvalue())).convert("RGB"))


def rolling(path, wanted, lookback, side):
    targets = sorted(set(wanted))
    if not targets:
        return
    first = max(0, targets[0] - lookback)
    kept = deque(maxlen=lookback + 1)
    pending = deque(targets)
    for second, image in frames(path, 1.0, start=float(first), end=float(targets[-1] + 1)):
        kept.append((second, student_frame(image, side)))
        while pending and pending[0] <= second:
            target = pending.popleft()
            window = [array for s, array in kept if target - lookback <= s <= target]
            if window:
                yield target, window
        if not pending:
            return
    last = kept[-1] if kept else None
    while pending and last is not None:
        target = pending.popleft()
        yield target, [array for s, array in kept if target - lookback <= s <= target]


def _decoded(path, rate, start):
    with _open(path) as container:
        if not container.streams.audio:
            raise MediaError("no_stream", "the file has no audio stream")
        stream = container.streams.audio[0]
        stream.thread_type = "AUTO"
        rate = rate or stream.rate
        resampler = av.AudioResampler(format="fltp", rate=rate)
        origin = _origin(container)
        if start > 1.0:
            container.seek(int((start - 1.0 + origin) / stream.time_base), stream=stream, backward=True, any_frame=False)
        position = None
        for frame in container.decode(stream):
            if position is None:
                position = int(round((float(frame.pts * frame.time_base) - origin) * rate)) if frame.pts is not None and frame.time_base is not None else 0
            for out in resampler.resample(frame):
                samples = out.to_ndarray().mean(axis=0, dtype=np.float32)
                yield rate, position, samples
                position += len(samples)
        for out in resampler.resample(None):
            samples = out.to_ndarray().mean(axis=0, dtype=np.float32)
            yield rate, position or 0, samples
            position = (position or 0) + len(samples)


def audio_chunks(path, chunk_seconds):
    held, count, size, rate = [], 0, None, None
    for rate, _, samples in _decoded(path, None, 0.0):
        size = size or int(round(chunk_seconds * rate))
        held.append(samples)
        count += len(samples)
        if count >= size:
            joined = np.concatenate(held)
            cut = (len(joined) // size) * size
            yield rate, joined[:cut]
            held, count = [joined[cut:]], len(joined) - cut
    if count:
        yield rate, np.concatenate(held)


def audio_range(path, rate, start, end):
    begin, stop = int(round(start * rate)), int(round(end * rate))
    parts = []
    for _, position, samples in _decoded(path, rate, start):
        lo, hi = position, position + len(samples)
        if hi <= begin:
            continue
        if lo >= stop:
            break
        parts.append(samples[max(0, begin - lo): len(samples) - max(0, hi - stop)])
    return np.concatenate(parts) if parts else np.zeros(0, dtype=np.float32)
