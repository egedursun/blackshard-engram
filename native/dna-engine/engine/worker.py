import json
import os
import sys
import traceback

ENGINE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ENGINE_DIR)

_protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)
sys.stdout = sys.stderr


def emit(message):
    _protocol.write(json.dumps(message, ensure_ascii=False) + "\n")
    _protocol.flush()


def main():
    from errors import DnaError

    emit({"event": "ready"})
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        request_id = ""
        try:
            request = json.loads(line)
            request_id = request.get("id", "")
            op = request.get("op")
            if op == "shutdown":
                break
            if op == "ping":
                emit({"event": "pong", "id": request_id})
                continue

            def progress(stage, value, part=None, parts=None, _id=request_id):
                event = {"event": "progress", "id": _id, "stage": stage, "progress": round(float(value), 4)}
                if part is not None and parts:
                    event["part"], event["parts"] = int(part), int(parts)
                emit(event)

            if op == "analyze":
                import pipeline

                result = pipeline.analyze(request, progress)
            else:
                raise DnaError("bad_request", f"unknown op {op}")
            emit({"event": "done", "id": request_id, **result})
        except DnaError as error:
            emit({"event": "error", "id": request_id, "kind": error.kind, "message": str(error)})
        except Exception as error:
            emit({"event": "error", "id": request_id, "kind": "runtime", "message": f"{error}", "trace": traceback.format_exc()})
    return 0


if __name__ == "__main__":
    sys.exit(main())
