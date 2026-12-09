import av


def streams_of(path):
    with av.open(str(path)) as container:
        video = [s for s in container.streams.video if not s.disposition & av.stream.Disposition.attached_pic]
        seconds = container.duration / av.time_base if container.duration else 0.0
        return {"video": bool(video), "audio": bool(container.streams.audio), "seconds": seconds}


def upright(frame):
    image = frame.to_image()
    rotation = getattr(frame, "rotation", 0) or 0
    return image.rotate(rotation, expand=True) if rotation % 360 else image


def frames_every(path, step):
    with av.open(str(path)) as container:
        stream = next(s for s in container.streams.video if not s.disposition & av.stream.Disposition.attached_pic)
        stream.thread_type = "AUTO"
        seconds = float(stream.duration * stream.time_base) if stream.duration else container.duration / av.time_base
        wanted = [i * step for i in range(max(1, -(-int(seconds * 1000) // int(step * 1000))))]
        picked = []
        for frame in container.decode(stream):
            if frame.pts is None:
                continue
            t = float(frame.pts * stream.time_base)
            while wanted and t + 1e-3 >= wanted[0]:
                picked.append(upright(frame))
                wanted.pop(0)
            if not wanted:
                break
        return picked, seconds
