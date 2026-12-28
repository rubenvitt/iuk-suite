import { getModuleDb } from "@/core/db";
import * as schema from "./schema";

export const getDb = () => getModuleDb("wiki", schema);
export type WikiDb = ReturnType<typeof getDb>;
