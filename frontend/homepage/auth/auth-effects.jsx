import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { BorderBeam } from "./components/border-beam";
import { EyeIcon } from "./components/eye-icon";
import { RippleEffect } from "./components/ripple-button";
import { Spinner } from "./components/spinner";
import "./auth-effects.css";

const preference = window.matchMedia("(prefers-reduced-motion: reduce)");

function subscribeMotion(listener) {
  preference.addEventListener("change", listener);
  return () => preference.removeEventListener("change", listener);
}

function AuthEffects({ panel }) {
  const form = panel.querySelector(".auth-form");
  const field = form.elements.password;
  const button = form.querySelector(".auth-submit");
  function subscribeProcessing(listener) {
    form.addEventListener("auth:processing", listener);
    return () => form.removeEventListener("auth:processing", listener);
  }
  const processing = useSyncExternalStore(subscribeProcessing, () => panel.hasAttribute("data-auth-processing"));
  const reduced = useSyncExternalStore(subscribeMotion, () => preference.matches);
  const [visible, setVisible] = useState(() => field.type === "text");
  useLayoutEffect(() => {
    const toggle = ({ detail }) => setVisible(detail.show);
    field.addEventListener("auth:visibility", toggle);
    return () => field.removeEventListener("auth:visibility", toggle);
  }, [field]);

  return (
    <>
      {!reduced && createPortal(<EyeIcon open={visible} size={18} />, form.querySelector(".auth-eye-motion"))}
      {!reduced && createPortal(<RippleEffect button={button} />, button.querySelector(".auth-ripples"))}
      {processing && !reduced && createPortal(
        <BorderBeam size={68} duration={2.4} colorFrom="#fff" colorTo="#aaa" />,
        panel.querySelector(".auth-beam"),
      )}
      {processing && createPortal(<Spinner aria-hidden="true" role="presentation" />, button.querySelector(".auth-spinner"))}
    </>
  );
}

let root;
function mountEffects() {
  root?.unmount();
  root = createRoot(document.createElement("div"));
  root.render(<AuthEffects panel={document.querySelector(".auth-panel")} />);
}

mountEffects();
document.addEventListener("auth:panelchange", mountEffects);
