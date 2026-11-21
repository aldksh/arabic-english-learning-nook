import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

const KEY = "doctor.dark";
const Ctx = createContext<{ dark: boolean; setDark: (v: boolean) => void } | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [dark, setDarkState] = useState(false);
  useEffect(() => {
    setDarkState(window.localStorage.getItem(KEY) === "1");
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  const setDark = useCallback((v: boolean) => {
    setDarkState(v);
    window.localStorage.setItem(KEY, v ? "1" : "0");
  }, []);
  return <Ctx.Provider value={{ dark, setDark }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTheme must be used inside ThemeProvider");
  return v;
}
