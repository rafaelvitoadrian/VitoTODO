import { useEffect } from "react";
import { MainApp } from "./components/MainApp";
import { ReminderPopupApp } from "./components/ReminderPopupApp";
import { TrayPanelApp } from "./components/TrayPanelApp";

export function App() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view") ?? "main";

  useEffect(() => {
    if (view === "tray") document.title = "Panel Tray VitoTodo";
    else if (view === "popup") document.title = "Pengingat VitoTodo";
    else document.title = "VitoTodo";
  }, [view]);

  if (view === "tray") return <TrayPanelApp />;
  if (view === "popup") return <ReminderPopupApp />;
  return <MainApp showRecurrence={true} />;
}
