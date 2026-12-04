/** Keep the app and its dialogs above mobile browser chrome and the virtual keyboard. */
export function startBrowserViewport() {
  const viewport = window.visualViewport;
  const update = () => {
    document.documentElement.style.setProperty("--app-height", `${viewport?.height ?? window.innerHeight}px`);
    document.documentElement.style.setProperty("--viewport-top", `${viewport?.offsetTop ?? 0}px`);
  };
  update();
  viewport?.addEventListener("resize", update);
  viewport?.addEventListener("scroll", update);
  window.addEventListener("resize", update);
}
