"use client";

import type { RefObject } from "react";
import { useFeldMarken as useMarken } from "@/core/formular/useFeldMarken";
import type { FormState } from "../_lib/formState";

const KEINE: Record<string, string> = {};

/** `core/formular/useFeldMarken` für den `FormState` dieses Moduls. */
export function useFeldMarken(state: FormState, formular?: RefObject<HTMLFormElement | null>) {
  return useMarken(state, state.ok ? KEINE : state.fieldErrors, formular);
}
