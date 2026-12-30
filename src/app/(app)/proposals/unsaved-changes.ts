import { useEffect } from "react";

/** The parts of the browser's Navigation API used here. TypeScript does not describe it yet. */
type NavigateEvent = Event & { navigationType: string; destination: { sameDocument: boolean } };
const navigationApi = () => (window as unknown as { navigation?: EventTarget }).navigation;
const question = "You have unsaved changes. Leave this page? Your text stays in this tab for up to 12 hours, in case you come back.";

/** Asks before leaving by refresh, closing the tab, a link, or the browser's Back button. */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      const sameTab = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
      if (!(link instanceof HTMLAnchorElement) || !sameTab || link.target === "_blank") return;
      // Links to a field on this page do not leave it. Links to other sites trigger the browser's own warning.
      if (link.origin !== location.origin || (link.pathname === location.pathname && link.hash)) return;
      if (!window.confirm(question)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    // Announces Back and Forward before they happen. A popstate listener is too late: Next.js has
    // already changed the page. Where the browser cannot stop it, the text is still kept in the tab.
    const onNavigate = (event: Event) => {
      const { navigationType, destination, cancelable } = event as NavigateEvent;
      if (navigationType === "traverse" && destination.sameDocument && cancelable && !window.confirm(question)) event.preventDefault();
    };
    const navigation = navigationApi();

    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("click", onClick, true);
    navigation?.addEventListener("navigate", onNavigate);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("click", onClick, true);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [active]);
}
