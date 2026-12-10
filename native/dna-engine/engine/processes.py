import os
import subprocess
import sys

from errors import DnaError

_job = None


def _windows_job():
    global _job
    if _job is not None:
        return _job
    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    class BasicLimits(ctypes.Structure):
        _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64), ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t), ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD), ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD), ("SchedulingClass", wintypes.DWORD)]

    class IoCounters(ctypes.Structure):
        _fields_ = [(name, ctypes.c_uint64) for name in ("ReadOperationCount", "WriteOperationCount", "OtherOperationCount", "ReadTransferCount", "WriteTransferCount", "OtherTransferCount")]

    class ExtendedLimits(ctypes.Structure):
        _fields_ = [("BasicLimitInformation", BasicLimits), ("IoInfo", IoCounters), ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]

    job = kernel32.CreateJobObjectW(None, None)
    limits = ExtendedLimits()
    limits.BasicLimitInformation.LimitFlags = 0x2000
    kernel32.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits))
    _job = (kernel32, job)
    return _job


def _bind(process):
    if sys.platform == "win32":
        kernel32, job = _windows_job()
        handle = kernel32.OpenProcess(0x0001 | 0x0100, False, process.pid)
        if handle:
            kernel32.AssignProcessToJobObject(job, handle)
            kernel32.CloseHandle(handle)
        return
    watcher = f"while kill -0 {os.getpid()} 2>/dev/null && kill -0 {process.pid} 2>/dev/null; do sleep 2; done; if kill -0 {process.pid} 2>/dev/null; then kill -TERM {process.pid}; sleep 5; kill -KILL {process.pid} 2>/dev/null; fi"
    subprocess.Popen(["/bin/sh", "-c", watcher], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def run(command, label, cwd=None):
    flags = {"creationflags": 0x08000000 | 0x00004000} if sys.platform == "win32" else {}
    process = subprocess.Popen(command, cwd=cwd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace", **flags)
    _bind(process)
    stdout, stderr = process.communicate()
    if process.returncode != 0:
        text = (stderr or stdout or "").strip()
        raise DnaError(label, text.splitlines()[-1] if text else f"{label} stopped")
    return stdout
