import { getModuleDb } from "@/core/db";
import * as schema from "./schema";

export const getDb = () => getModuleDb("abstimmen", schema);
export type AbstimmenDb = ReturnType<typeof getDb>;
