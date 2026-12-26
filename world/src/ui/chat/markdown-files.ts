import { createContext } from "react";
import type { FileRef } from "./files";

export const Files = createContext<readonly FileRef[]>([]);
