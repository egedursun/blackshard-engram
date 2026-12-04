def __getattr__(name):
    raise RuntimeError("nvdiffrast is not available in the CPU face engine")
