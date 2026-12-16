/** Device look. Separate from the `craps.v1` session record. */
export const LOOK_STORAGE_KEY = "craps.look";

export type Look = "pit-boss" | "midnight";

const LOOK_EVENT = "craps-look";

export function lookFromValue(value: string | null | undefined): Look {
  return value === "midnight" ? "midnight" : "pit-boss";
}

export function applyLook(look: Look) {
  const root = document.documentElement;
  root.classList.remove("dir-A", "dir-C");
  root.classList.add(look === "midnight" ? "dir-C" : "dir-A");
  try {
    localStorage.setItem(LOOK_STORAGE_KEY, look);
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event(LOOK_EVENT));
}

export function readLook(): Look {
  return document.documentElement.classList.contains("dir-C") ? "midnight" : "pit-boss";
}

export function subscribeLook(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== LOOK_STORAGE_KEY) return;
    const look = lookFromValue(event.newValue);
    const root = document.documentElement;
    root.classList.remove("dir-A", "dir-C");
    root.classList.add(look === "midnight" ? "dir-C" : "dir-A");
    onChange();
  };
  window.addEventListener(LOOK_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(LOOK_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** Runs before paint. Default is Pit Boss when the key is missing. */
export const LOOK_BOOT_SCRIPT = `(function(){try{var m=localStorage.getItem("${LOOK_STORAGE_KEY}")==="midnight";var r=document.documentElement;r.classList.remove("dir-A","dir-C");r.classList.add(m?"dir-C":"dir-A");}catch(e){}})();`;
