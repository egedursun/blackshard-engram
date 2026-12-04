from pytorch3d._missing import module_getattr

__getattr__ = module_getattr("pytorch3d.ops.interp_face_attrs")
