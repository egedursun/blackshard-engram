import numpy as np


class Ch:
    def __new__(cls, *args, **kwargs):
        return object.__new__(cls)

    def __setstate__(self, state):
        if isinstance(state, dict):
            self.__dict__.update(state)
        else:
            self.__dict__["x"] = state

    def __array__(self, dtype=None, copy=None):
        value = self.__dict__.get("x")
        if value is None:
            for key in ("a", "_data", "r"):
                if key in self.__dict__:
                    value = self.__dict__[key]
                    break
        array = np.asarray(value)
        return array.astype(dtype) if dtype is not None else array

    @property
    def r(self):
        return np.asarray(self)


def array(value):
    obj = Ch()
    obj.x = np.asarray(value)
    return obj
