// The client's page. Takes the token from after "#", clears it from the address bar, and asks for
// the PDF with the token in the request body. The token is never logged, stored or put in an address.
(async () => {
  const token = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  const message = document.getElementById("message");
  if (!token) {
    message.textContent = "Open the full link from your email, or ask your contact at Koya Talent for a new one.";
    return;
  }
  try {
    // The mode stays at its default: with "same-origin" the browser would send "Origin: null" from this page.
    // Cookies are left on: the app ignores them here, but Vercel's Preview protection needs its own.
    const response = await fetch("/d", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }),
      cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
    });
    if (!response.ok) {
      message.textContent = response.headers.get("content-type")?.startsWith("text/plain") ? await response.text() : "The document is unavailable just now. Try again shortly.";
      return;
    }
    const address = URL.createObjectURL(await response.blob());
    const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "Proposal.pdf");
    const download = document.getElementById("download");
    download.href = address;
    download.download = name;
    const viewer = document.createElement("iframe");
    viewer.title = name;
    viewer.src = address;
    message.textContent = name;
    download.hidden = false;
    document.body.append(viewer);
  } catch {
    message.textContent = "The document could not be loaded. Check your connection and open the link from your email again.";
  }
})();
