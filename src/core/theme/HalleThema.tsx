"use client";

import { ConfigProvider } from "antd";
import { useThemeMode } from "./AntdProvider";

/**
 * antd in der „Halle“ (IDA-491): Technikcheck und Mangel melden der Fahrzeuge, die Gerätewartung am Telefon
 * (IDA-520). Blau als Primäraktion, Archivo, runde Ecken. Dieselben Werte wie `--fz-prim` in
 * `fahrzeuge/_ui/check/check.module.css` und `--gw-prim` in `wartung/_ui/wartung.module.css`. Bediendichte und alles Übrige erbt vom Suite-Theme.
 */
export function HalleThema({ children }: { children: React.ReactNode }) {
  const dunkel = useThemeMode().mode === "dark";
  const prim = dunkel
    ? { colorPrimary: "#2f6bff", colorPrimaryHover: "#4a7fff", colorPrimaryActive: "#1f5eff" }
    : { colorPrimary: "#1f5eff", colorPrimaryHover: "#1a51dd", colorPrimaryActive: "#1444c4" };
  const rand = dunkel ? "#6d747e" : "#828a90";
  const feld = { activeBorderColor: prim.colorPrimary, hoverBorderColor: prim.colorPrimary, colorBorder: rand };
  return (
    <ConfigProvider
      theme={{
        cssVar: { key: "iuk-halle" },
        token: { fontFamily: "var(--font-archivo), system-ui, sans-serif", borderRadius: 14, borderRadiusLG: 18, borderRadiusSM: 10, ...(dunkel ? { colorBgContainer: "#171a1f" } : {}) },
        components: { Button: { ...prim, primaryColor: "#ffffff" }, Input: feld, Select: feld },
      }}
    >
      {children}
    </ConfigProvider>
  );
}
