const menuPhoto = document.querySelector(".menu-photo-frame");
const motionAllowed = window.matchMedia("(pointer: fine) and (prefers-reduced-motion: no-preference)");

if (menuPhoto) {
  menuPhoto.addEventListener("pointermove", (event) => {
    if (!motionAllowed.matches) return;
    const bounds = menuPhoto.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width - 0.5) * 12;
    const y = ((event.clientY - bounds.top) / bounds.height - 0.5) * 12;
    menuPhoto.style.setProperty("--picture-x", x + "px");
    menuPhoto.style.setProperty("--picture-y", y + "px");
  });
  menuPhoto.addEventListener("pointerleave", () => {
    menuPhoto.style.removeProperty("--picture-x");
    menuPhoto.style.removeProperty("--picture-y");
  });
}
