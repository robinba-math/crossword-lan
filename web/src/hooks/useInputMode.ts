import { useEffect, useState } from "react";

export function useInputMode() {
  const [isCoarseDevice, setIsCoarseDevice] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return (
      window.matchMedia("(pointer: coarse)").matches ||
      window.innerWidth < 768
    );
  });

  const [manualOverride, setManualOverride] = useState<boolean | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const update = () => {
      setIsCoarseDevice(mq.matches || window.innerWidth < 768);
    };
    mq.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => {
      mq.removeEventListener("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  const showVirtualKeyboard =
    manualOverride !== null ? manualOverride : isCoarseDevice;

  const toggleVirtualKeyboard = () => {
    setManualOverride((prev) => (prev === null ? !isCoarseDevice : !prev));
  };

  return {
    isCoarseDevice,
    showVirtualKeyboard,
    toggleVirtualKeyboard,
  };
}
