import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { BorderBeam } from "./components/border-beam";
import { EyeIcon } from "./components/eye-icon";
import { RippleEffect } from "./components/ripple-button";
import { Spinner } from "./components/spinner";
import { TextRoll } from "./components/text-roll";
import "./auth-effects.css";

const form = document.querySelector(".auth-form");
const panel = form.closest(".auth-panel");
const field = form.elements.password;
const button = form.querySelector(".auth-submit");
const beam = panel.querySelector(".auth-beam");
const spinner = button.querySelector(".auth-spinner");
const ripples = button.querySelector(".auth-ripples");
const eye = form.querySelector(".auth-eye-motion");
const roll = form.querySelector(".auth-password-roll");
const preference = window.matchMedia("(prefers-reduced-motion: reduce)");

function subscribeProcessing(listener) {
  form.addEventListener("auth:processing", listener);
  return () => form.removeEventListener("auth:processing", listener);
}

function subscribeMotion(listener) {
  preference.addEventListener("change", listener);
  return () => preference.removeEventListener("change", listener);
}

function AuthEffects() {
  const processing = useSyncExternalStore(subscribeProcessing, () => panel.hasAttribute("data-auth-processing"));
  const reduced = useSyncExternalStore(subscribeMotion, () => preference.matches);
  const [visible, setVisible] = useState(() => field.type === "text");
  const [transition, setTransition] = useState(null);

  useLayoutEffect(() => {
    let cleanup;
    function finish() {
      window.clearTimeout(cleanup);
      field.classList.remove("auth-roll-active");
      setTransition(null);
    }
    function toggle({ detail: { show, animate, scrollLeft } }) {
      setVisible(show);
      if (!animate || reduced || !field.value) {
        finish();
        return;
      }
      window.clearTimeout(cleanup);
      field.classList.add("auth-roll-active");
      setTransition({ value: field.value, show, scrollLeft });
      // Dimi's 450 ms flip plus a 45 ms stagger, capped at eight characters.
      cleanup = window.setTimeout(finish, 480 + Math.min(field.value.length - 1, 8) * 45);
    }
    field.addEventListener("auth:visibility", toggle);
    field.addEventListener("input", finish);
    form.addEventListener("auth:processing", finish);
    if (reduced) finish();
    return () => {
      window.clearTimeout(cleanup);
      field.classList.remove("auth-roll-active");
      field.removeEventListener("auth:visibility", toggle);
      field.removeEventListener("input", finish);
      form.removeEventListener("auth:processing", finish);
    };
  }, [reduced]);

  return (
    <>
      {!reduced && createPortal(<EyeIcon open={visible} size={18} />, eye)}
      {!reduced && transition && createPortal(
        <TextRoll initialText={transition.value} rollingText={"•".repeat(transition.value.length)}
          scrollLeft={transition.scrollLeft} isRolling={!transition.show} />,
        roll,
      )}
      {!reduced && createPortal(<RippleEffect button={button} />, ripples)}
      {processing && !reduced && createPortal(
        <BorderBeam size={68} duration={2.4} colorFrom="#fff" colorTo="#aaa" />,
        beam,
      )}
      {processing && createPortal(<Spinner aria-hidden="true" role="presentation" />, spinner)}
    </>
  );
}

createRoot(document.createElement("div")).render(<AuthEffects />);
