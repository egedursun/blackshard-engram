from pytorch3d.structures import Meshes
from pytorch3d._missing import module_getattr

__getattr__ = module_getattr("pytorch3d.structures.meshes")
