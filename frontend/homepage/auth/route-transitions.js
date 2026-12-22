import { animate } from "motion/mini";

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const authRoutes = new Set(["/login", "/register"]);
const dashboardRoutes = new Set(["/complaints", "/dashboard", "/admin/rules", "/admin/models"]);
const route = url => new URL(url).pathname.replace(/\/$/, "") || "/";
const ease = "cubic-bezier(0.16, 1, 0.3, 1)";

function transitionFor(from, to) {
  if (from === to) return null;
  if (from === "/" && authRoutes.has(to)) return "curtain";
  if (authRoutes.has(from) && authRoutes.has(to)) return "auth-card";
  if (dashboardRoutes.has(from) && to === "/") return "iris";
  return "pixel";
}

// Closed cell outlines share a zero-width path to the origin, so one clip
// can reveal the page through disconnected squares without duplicating it.
function pixelFrames() {
  const cells = Array.from({ length: 70 }, (_, index) => {
    const x = index % 10 * 10;
    const y = Math.floor(index / 10) * 100 / 7;
    const wave = Math.hypot(x - 45, y - 43) + (index * 17 % 23);
    return { x, y, wave };
  }).sort((a, b) => a.wave - b.wave);
  const pixels = cells.map(({ x, y }) => {
    const bottom = y + 100 / 7;
    return `${x}% ${y}%, ${x + 10}% ${y}%, ${x + 10}% ${bottom}%, ${x}% ${bottom}%, ${x}% ${y}%, 0 0`;
  });
  const frames = ["0% { clip-path: inset(100%); }"];
  const cover = ["0% { clip-path: inset(0); }"];
  const perimeter = "0 0, 100% 0, 100% 100%, 0 100%, 0 0";
  for (let frame = 1; frame < 10; frame++) {
    const visible = pixels.slice(0, frame * 7).join(", ");
    frames.push(`${frame * 10}% { clip-path: polygon(0 0, ${visible}); }`);
    cover.push(`${frame * 10}% { clip-path: polygon(evenodd, ${perimeter}, ${visible}); }`);
  }
  frames.push("100% { clip-path: inset(0); }");
  const style = document.createElement("style");
  cover.push("100% { clip-path: inset(100%); }");
  style.textContent = `
    @keyframes route-pixel-swap { ${frames.join(" ")} }
    @keyframes route-pixel-cover { ${cover.join(" ")} }
  `;
  document.head.append(style);
}

let pixelsReady = false;
let activeView;
const root = document.documentElement;

function pageEffect(activation) {
  const from = activation?.from?.url;
  if (!from || activation.navigationType === "reload" || reducedMotion.matches) return null;
  return transitionFor(route(from), route(activation.entry.url));
}

function markViewTransition(view, type) {
  if (!view) return;
  // The browser can decline a cross-document snapshot after creating its handle.
  view.ready.catch(() => {});
  view.updateCallbackDone.catch(() => {});
  view.finished.catch(() => {});
  if (!type || type === "auth-card" || !view.types) view.skipTransition();
  else view.types.add(type);
}

function clearEntryCover() {
  delete root.dataset.routeEntry;
}

function revealWithCover(type) {
  root.dataset.routeEntry = type;
  const finish = event => {
    if (event.animationName.startsWith("route-") && event.pseudoElement === "::after") {
      clearEntryCover();
      root.removeEventListener("animationend", finish);
      root.removeEventListener("animationcancel", finish);
    }
  };
  root.addEventListener("animationend", finish);
  root.addEventListener("animationcancel", finish);
}

window.addEventListener("pageswap", event => {
  clearEntryCover();
  markViewTransition(event.viewTransition, pageEffect(event.activation));
});
window.addEventListener("pagereveal", event => {
  const type = pageEffect(window.navigation?.activation);
  const view = event.viewTransition;
  markViewTransition(view, type);
  if (!type || type === "auth-card") return;
  if (type === "pixel" && !pixelsReady) {
    pixelFrames();
    pixelsReady = true;
  }
  // A slow destination can exhaust the browser's cross-document snapshot budget.
  if (!view?.types) {
    revealWithCover(type);
    return;
  }
  activeView = view;
  const clearActiveView = () => {
    if (activeView === view) activeView = undefined;
  };
  view.finished.then(clearActiveView, clearActiveView);
  if (type === "iris") {
    view.ready.then(() => {
      const close = animate(root, { "--route-iris-out": ["150vmax", "0px"] }, { duration: 0.18, ease: "ease-in" });
      const open = animate(root, { "--route-iris-in": ["0px", "150vmax"] }, { delay: 0.18, duration: 0.28, ease });
      const cleanup = () => {
        close.stop();
        open.stop();
        root.style.removeProperty("--route-iris-out");
        root.style.removeProperty("--route-iris-in");
      };
      view.finished.then(cleanup, cleanup);
    }, () => {});
  }
});

const cardHidden = { filter: "blur(8px)", transform: "scale(0.97)", opacity: 0 };
const cardShown = { filter: "blur(0px)", transform: "scale(1)", opacity: 1 };

async function animateCard(card, frames, duration, signal, easing = ease) {
  if (signal.aborted || reducedMotion.matches) return;
  const animation = card.animate(frames, { duration, easing });
  const cancel = () => animation.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await animation.finished;
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

window.navigation?.addEventListener("navigate", event => {
  const panel = document.querySelector(".auth-panel");
  const from = panel?.dataset.authRoute;
  const to = route(event.destination.url);
  if (!event.canIntercept || event.hashChange || event.downloadRequest != null ||
      event.formData || event.navigationType === "reload" || !from ||
      transitionFor(from, to) !== "auth-card") return;

  activeView?.skipTransition();
  clearEntryCover();
  const { signal } = event;
  event.intercept({
    async handler() {
      try {
        const response = await fetch(event.destination.url, { signal });
        const page = new DOMParser().parseFromString(await response.text(), "text/html");
        const next = page.querySelector(".auth-panel");
        if (!response.ok || next?.dataset.authRoute !== to) throw new Error("Authentication page unavailable");

        signal.throwIfAborted();
        await animateCard(panel, [cardShown, cardHidden], 120, signal, "ease-in");
        signal.throwIfAborted();

        document.title = page.title;
        panel.replaceWith(next);
        document.dispatchEvent(new Event("auth:panelchange"));
        event.scroll?.();
        await animateCard(next, [cardHidden, cardShown], 230, signal);
      } catch {
        if (!signal.aborted) location.reload();
      }
    },
  });
});
