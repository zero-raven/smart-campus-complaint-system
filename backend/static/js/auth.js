const authReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function mountAuthForm() {
  const authForm = document.querySelector(".auth-form");
  const authAction = authForm.dataset.authAction;
  const authSubmit = authForm.querySelector("[type=submit]");
  const authSubmitLabel = authSubmit.querySelector(".auth-submit-label");
  const authFeedback = authForm.querySelector(".auth-feedback");
  const passwordButton = authForm.querySelector("[aria-controls]");
  const authPassword = document.getElementById(passwordButton.getAttribute("aria-controls"));
  const authPanel = authForm.closest(".auth-panel");
  const passwordDots = authForm.querySelector(".auth-password-dots");
  let passwordShake;
  let passwordFall;
  let passwordReveal;
  let registrationRedirect;
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const idleLabel = authSubmitLabel.textContent;

  function stopPasswordReveal() {
    if (!passwordReveal) return;
    const { layer, resting, animations } = passwordReveal;
    passwordReveal = undefined;
    layer.remove();
    resting.remove();
    authPassword.classList.remove("auth-password-animating");
    animations.forEach(animation => animation.cancel());
  }

  function rollPassword(from, to, scrollLeft) {
    const style = getComputedStyle(authPassword);
    const width = parseFloat(style.width);
    const scale = authPassword.getBoundingClientRect().width / width;
    const start = parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    const end = width - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
    const value = authPassword.value;
    const parts = Intl.Segmenter
      ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value), part => part.segment)
      : Array.from(value);

    const replica = authPassword.cloneNode();
    for (const attribute of ["id", "name", "autocomplete", "required", "aria-describedby", "aria-invalid"]) {
      replica.removeAttribute(attribute);
    }
    replica.className = "auth-password-roll-input";
    replica.readOnly = true;
    replica.inert = true;

    // Measure the browser's password glyph advance using a narrow native input.
    replica.type = "password";
    replica.style.cssText = "width:1px; padding:0; border:0";
    authPassword.after(replica);
    replica.value = "x".repeat(256);
    const pitch = replica.scrollWidth / 256;
    replica.value = value;
    const maskCount = Math.round(replica.scrollWidth / pitch);
    replica.removeAttribute("style");
    replica.remove();
    if (pitch < 1 || !maskCount) return;

    const layer = document.createElement("span");
    layer.className = "auth-password-roll";
    layer.inert = true;
    layer.setAttribute("aria-hidden", "true");
    authPassword.after(layer);

    const measure = document.createElement("span");
    measure.style.cssText = "position:absolute; visibility:hidden; white-space:pre";
    measure.style.font = style.font;
    measure.style.letterSpacing = style.letterSpacing;
    measure.textContent = value;
    layer.append(measure);
    const origin = measure.getBoundingClientRect().left;
    const range = document.createRange();
    let offset = 0;
    const textSlices = parts.map(part => {
      range.setStart(measure.firstChild, offset);
      offset += part.length;
      range.setEnd(measure.firstChild, offset);
      const rect = range.getBoundingClientRect();
      return [(rect.left - origin) / scale, (rect.right - origin) / scale];
    });
    measure.remove();

    const maskSlices = Array.from({ length: maskCount }, (_, index) => [index * pitch, (index + 1) * pitch]);
    const rolls = [];
    for (const type of [from, to]) {
      const native = replica.cloneNode();
      native.type = type;
      native.value = value;
      layer.append(native);
      native.scrollLeft = scrollLeft;
      const nativeScroll = native.scrollLeft;
      native.remove();
      const slices = type === "password" ? maskSlices : textSlices;
      const visible = slices
        .map(([left, right]) => [Math.max(start, start + left - nativeScroll), Math.min(end, start + right - nativeScroll)])
        .filter(([left, right]) => right > left)
        .sort((a, b) => a[0] - b[0]);

      for (const [index, [left, right]] of visible.entries()) {
        const strip = document.createElement("span");
        strip.className = "auth-password-roll-strip";
        strip.style.clipPath = `inset(0 ${width - right}px 0 ${left}px)`;
        const copy = native.cloneNode();
        copy.value = value;
        strip.append(copy);
        layer.append(strip);
        copy.scrollLeft = nativeScroll;
        rolls.push({ strip, index, right, incoming: type === to });
      }
    }

    if (!rolls.length) {
      layer.remove();
      return;
    }
    authPassword.classList.add("auth-password-animating");
    const duration = 320;
    const lastIndex = Math.max(...rolls.map(({ index }) => index));
    const stagger = Math.min(36, 280 / Math.max(1, lastIndex));
    const lead = 16;
    const total = lead + duration + lastIndex * stagger;
    const shown = { transform: "rotateX(0deg)", opacity: 1 };
    const hidden = angle => ({ transform: `rotateX(${angle}deg)`, opacity: 0 });
    const animations = rolls.map(({ strip, index, incoming }) => {
      const first = incoming ? hidden(-90) : shown;
      const last = incoming ? shown : hidden(90);
      const startAt = lead + index * stagger;
      return strip.animate([
        { ...first, offset: 0 },
        { ...first, offset: startAt / total, easing: "cubic-bezier(0.645, 0.045, 0.355, 1)" },
        { ...last, offset: (startAt + duration) / total },
        { ...last, offset: 1 },
      ], { duration: total, fill: "both" });
    });
    // Leave unstarted glyphs on one untransformed native layer to retain their raster alignment.
    const resting = replica.cloneNode();
    resting.type = from;
    resting.value = value;
    resting.classList.add("auth-password-roll-rest");
    layer.after(resting);
    resting.scrollLeft = scrollLeft;
    const outgoing = rolls.filter(roll => !roll.incoming);
    const restFrames = outgoing.map(({ index, right }, i) => ({
      clipPath: `inset(0 0 0 ${i === outgoing.length - 1 ? width : right}px)`,
      offset: (lead + index * stagger) / total,
      easing: "step-end",
    }));
    animations.push(resting.animate([
      { clipPath: "inset(0)", offset: 0, easing: "step-end" },
      ...restFrames,
      { clipPath: "inset(0 0 0 100%)", offset: 1 },
    ], { duration: total, fill: "both" }));
    const reveal = { layer, resting, animations };
    passwordReveal = reveal;
    Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      if (passwordReveal === reveal) stopPasswordReveal();
    });
  }

  function setPasswordVisible(show, animate = false) {
    const from = authPassword.type;
    const to = show ? "text" : "password";
    const scrollLeft = authPassword.scrollLeft;
    const selection = [authPassword.selectionStart, authPassword.selectionEnd, authPassword.selectionDirection];
    if (animate && authPassword.value && !authReducedMotion.matches && authPassword.animate) {
      if (passwordReveal) passwordReveal.animations.forEach(animation => animation.reverse());
      else rollPassword(from, to, scrollLeft);
    } else {
      stopPasswordReveal();
    }
    authPassword.type = to;
    authPassword.setSelectionRange(...selection);
    authPassword.scrollLeft = scrollLeft;
    passwordButton.setAttribute("aria-pressed", String(show));
    authPassword.dispatchEvent(new CustomEvent("auth:visibility", { detail: { show } }));
  }

  passwordButton.addEventListener("click", () => {
    setPasswordVisible(authPassword.type === "password", true);
  });

  function setAuthProcessing(processing) {
    authPanel.toggleAttribute("data-auth-processing", processing);
    authSubmit.setAttribute("aria-busy", String(processing));
    authForm.dispatchEvent(new Event("auth:processing"));
  }

  function clearPasswordMotion() {
    stopPasswordReveal();
    passwordShake?.cancel();
    cancelAnimationFrame(passwordFall);
    passwordDots?.replaceChildren();
  }

  authReducedMotion.addEventListener("change", clearPasswordMotion, { signal });
  window.addEventListener("resize", clearPasswordMotion, { signal });
  authPassword.addEventListener("focus", stopPasswordReveal);
  authPassword.addEventListener("input", () => {
    stopPasswordReveal();
    authPassword.removeAttribute("aria-invalid");
    passwordDots?.lastElementChild?.remove();
  });

  function collidePasswordDots(a, b, diameter) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const distance = Math.hypot(dx, dy);
    if (distance >= diameter) return;

    const nx = distance ? dx / distance : 1;
    const ny = distance ? dy / distance : 0;
    const correction = (diameter - distance) / 2;
    a.x -= nx * correction;
    a.y -= ny * correction;
    b.x += nx * correction;
    b.y += ny * correction;

    const approach = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (approach <= 0) return;
    const impulse = approach * 0.65;
    a.vx -= impulse * nx;
    a.vy -= impulse * ny;
    b.vx += impulse * nx;
    b.vy += impulse * ny;
  }

  function dropPasswordDots(length) {
    const panel = passwordDots.getBoundingClientRect();
    const field = authPassword.getBoundingClientRect();
    const submit = authSubmit.getBoundingClientRect();
    const style = getComputedStyle(authPassword);
    const fontSize = parseFloat(style.fontSize);
    const diameter = fontSize * 0.36;
    const radius = diameter / 2;
    const wall = fontSize * 0.42;
    const advance = fontSize * 0.56;
    const textInset = parseFloat(style.paddingInlineStart) + authPassword.clientLeft;
    const availableWidth = authPassword.clientWidth - textInset - parseFloat(style.paddingInlineEnd);
    const count = Math.min(length, Math.floor(availableWidth / advance));
    const button = {
      left: submit.left - panel.left,
      right: submit.right - panel.left,
      top: submit.top - panel.top,
      bottom: submit.bottom - panel.top,
    };
    const buttonCenter = (button.left + button.right) / 2;
    const floor = panel.height - wall - 1;
    const dots = [];
    for (let index = 0; index < count; index++) {
      const node = document.createElement("span");
      node.className = "auth-password-dot";
      node.style.width = node.style.height = `${diameter}px`;
      // Paint a dummy mask with the same native password control as the real field.
      const mask = document.createElement("input");
      mask.className = "auth-password-dot-mask";
      mask.type = "password";
      mask.value = "x";
      mask.readOnly = true;
      mask.tabIndex = -1;
      mask.style.font = style.font;
      node.append(mask);
      const x = field.left - panel.left + textInset + (index + 0.5) * advance;
      const direction = x < buttonCenter ? -1 : 1;
      dots.push({
        node, x, y: field.top - panel.top + field.height / 2,
        vx: direction * (115 + Math.random() * 75), vy: -12 + Math.random() * 22,
      });
      passwordDots.append(node);
    }

    let previous = performance.now();
    let stillFrames = 0;
    function animateFall(now) {
      const elapsed = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      const steps = Math.max(1, Math.ceil(elapsed * 240));
      const dt = elapsed / steps;
      for (let index = dots.length - 1; index >= 0; index--) {
        if (!dots[index].node.isConnected) dots.splice(index, 1);
      }

      for (let step = 0; step < steps; step++) {
        for (const dot of dots) {
          const oldX = dot.x;
          const oldY = dot.y;
          dot.vy += 1300 * dt;
          dot.x += dot.vx * dt;
          dot.y += dot.vy * dt;

          const overButton = dot.x > button.left && dot.x < button.right;
          if (overButton && oldY + radius <= button.top && dot.y + radius >= button.top) {
            dot.y = button.top - radius;
            dot.vy = dot.vy > 35 ? -dot.vy * 0.42 : 0;
            // A slight crown on the button rolls slow dots toward its nearer edge.
            dot.vx = dot.vx * Math.exp(-0.65 * dt) + Math.sign(dot.x - buttonCenter) * 350 * dt;
          } else if (dot.y > button.top && dot.y < button.bottom) {
            if (oldX <= button.left - radius && dot.x > button.left - radius) {
              dot.x = button.left - radius;
              dot.vx = -Math.abs(dot.vx) * 0.45;
            } else if (oldX >= button.right + radius && dot.x < button.right + radius) {
              dot.x = button.right + radius;
              dot.vx = Math.abs(dot.vx) * 0.45;
            }
          }

          if (dot.x < wall || dot.x > panel.width - wall) {
            dot.x = Math.max(wall, Math.min(panel.width - wall, dot.x));
            dot.vx *= -0.48;
          }
          if (dot.y < wall) {
            dot.y = wall;
            dot.vy = Math.abs(dot.vy) * 0.4;
          } else if (dot.y >= floor) {
            dot.y = floor;
            dot.vy = dot.vy > 27 ? -dot.vy * 0.4 : 0;
            dot.vx *= Math.exp(-8 * dt);
          }
        }

        for (let index = 0; index < dots.length; index++) {
          for (let other = index + 1; other < dots.length; other++) {
            collidePasswordDots(dots[index], dots[other], diameter);
          }
        }
      }
      for (const dot of dots) {
        const x = Math.max(wall, Math.min(panel.width - wall, dot.x));
        const y = Math.max(wall, Math.min(floor, dot.y));
        dot.node.style.transform = `translate(${x - radius}px, ${y - radius}px)`;
      }
      const settled = dots.every(dot => dot.y > Math.max(button.bottom, floor - diameter * dots.length)
        && Math.abs(dot.vx) < 5 && Math.abs(dot.vy) < 18);
      stillFrames = settled ? stillFrames + 1 : 0;
      if (dots.length && stillFrames < 12) passwordFall = requestAnimationFrame(animateFall);
    }
    animateFall(previous);
  }

  function showRejectedPassword(length) {
    authPassword.value = "";
    setPasswordVisible(false);
    authPassword.setAttribute("aria-invalid", "true");
    if (document.activeElement === document.body || authForm.contains(document.activeElement)) {
      authPassword.focus({ preventScroll: true });
    }
    if (authReducedMotion.matches || !authPanel.animate) return;

    dropPasswordDots(length);
    const shake = [0, -5, 4, -2, 1, 0].map(x => ({ transform: `translateX(${x}px)` }));
    passwordShake = authPanel.animate(shake, { duration: 220, easing: "ease-out" });
  }

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (authSubmit.disabled) return;

    const login = authAction === "login";
    const credentials = formToObject(authForm);
    clearPasswordMotion();
    authPassword.removeAttribute("aria-invalid");
    authSubmit.disabled = true;
    authSubmitLabel.textContent = login ? "Signing in…" : "Creating account…";
    setAuthProcessing(true);
    authFeedback.textContent = "";

    try {
      const result = await apiFetch(`/auth/${authAction}`, {
        method: "POST",
        body: JSON.stringify(credentials),
        signal,
      });
      if (signal.aborted) return;
      setAuthProcessing(false);
      authSubmitLabel.textContent = idleLabel;
      if (login) {
        setTokens(result.access_token, result.refresh_token);
        window.location.assign("/complaints");
        return;
      }
      authForm.querySelector("[role=status]").textContent = "Account created. Redirecting to sign in…";
      registrationRedirect = window.setTimeout(() => window.location.assign("/login"), 750);
    } catch (error) {
      if (signal.aborted) return;
      setAuthProcessing(false);
      authFeedback.textContent = error.status === 422
        ? "Check the information you entered and try again."
        : error.status === 401
          ? "Incorrect username, email, or password."
          : error.message;
      authSubmit.disabled = false;
      authSubmitLabel.textContent = idleLabel;
      if (login && error.status === 401
          && authPassword.value === credentials.password
          && authForm.elements.username.value === credentials.username) {
        showRejectedPassword(credentials.password.length);
      }
    }
  });
  window.addEventListener("pageshow", event => {
    if (!event.persisted || authPanel.hasAttribute("data-auth-processing")) return;
    window.clearTimeout(registrationRedirect);
    authSubmit.disabled = false;
    authSubmitLabel.textContent = idleLabel;
    setAuthProcessing(false);
  }, { signal });

  return () => {
    lifecycle.abort();
    clearPasswordMotion();
    window.clearTimeout(registrationRedirect);
  };
}

let unmountAuthForm = mountAuthForm();
document.addEventListener("auth:panelchange", () => {
  unmountAuthForm();
  unmountAuthForm = mountAuthForm();
});

const authGrid = document.querySelector(".auth-grid");
const authGridContext = authGrid.getContext("2d");

if (authGridContext) {
  const pitch = 10;
  const dot = 3;
  let width, height, dots, frame, lastDraw;

  function drawAuthGrid(time) {
    authGridContext.clearRect(0, 0, width, height);
    authGridContext.fillStyle = "#fff";
    for (const point of dots) {
      const shimmer = 0.5 + 0.34 * Math.sin(point.phase + time * point.speed)
        + 0.16 * Math.sin((point.x + point.y) * 0.013 - time * 0.003);
      authGridContext.globalAlpha = (0.08 + shimmer * point.brightness) * point.falloff;
      authGridContext.fillRect(point.x, point.y, dot, dot);
    }
  }

  function animateAuthGrid(time) {
    if (time - lastDraw >= 40) {
      drawAuthGrid(time);
      lastDraw = time;
    }
    frame = requestAnimationFrame(animateAuthGrid);
  }

  function syncAuthGridMotion() {
    cancelAnimationFrame(frame);
    if (!authReducedMotion.matches && !document.hidden) {
      frame = requestAnimationFrame(animateAuthGrid);
    }
  }

  function sizeAuthGrid() {
    cancelAnimationFrame(frame);
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    width = authGrid.clientWidth;
    height = authGrid.clientHeight;
    authGrid.width = Math.round(width * scale);
    authGrid.height = Math.round(height * scale);
    authGridContext.setTransform(scale, 0, 0, scale, 0, 0);
    dots = [];
    for (let y = 4; y < height; y += pitch) {
      for (let x = 4; x < width; x += pitch) {
        const distance = Math.hypot((x - width / 2) / (width / 2), (y - height / 2) / (height / 2));
        dots.push({
          x, y, phase: Math.random() * Math.PI * 2, speed: 0.003 + Math.random() * 0.004,
          brightness: Math.random() * 0.72, falloff: Math.min(1, 0.35 + distance * 0.55),
        });
      }
    }
    lastDraw = performance.now();
    drawAuthGrid(lastDraw);
    syncAuthGridMotion();
  }

  sizeAuthGrid();
  window.addEventListener("resize", sizeAuthGrid);
  document.addEventListener("visibilitychange", syncAuthGridMotion);
  authReducedMotion.addEventListener("change", sizeAuthGrid);
}
