import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { Button as MovingBorderButton } from "./components/moving-border";
import { ShimmerButton } from "./components/shimmer-button";
import { Spotlight } from "./components/spotlight-new";
import SwarmCursor from "./components/SwarmCursor";
import { TextGenerateEffect } from "./components/text-generate-effect";
import { TextHoverEffect } from "./components/text-hover-effect";
import "./homepage.css";

const spotlight = {
  gradientFirst: "radial-gradient(68.54% 68.72% at 55.02% 31.46%, #ffffff42 0%, #ffffff13 50%, #ffffff00 80%)",
  gradientSecond: "radial-gradient(50% 50% at 50% 50%, #ffffff26 0%, #ffffff09 80%, transparent 100%)",
  gradientThird: "radial-gradient(50% 50% at 50% 50%, #ffffff1a 0%, #ffffff07 80%, transparent 100%)",
};

const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
const pointerPreference = window.matchMedia("(hover: hover) and (pointer: fine)");
function subscribeToMotionPreference(listener) {
  motionPreference.addEventListener("change", listener);
  return () => motionPreference.removeEventListener("change", listener);
}

function subscribeToPointerPreference(listener) {
  pointerPreference.addEventListener("change", listener);
  return () => pointerPreference.removeEventListener("change", listener);
}

function Hero({ title, description, signIn, signUp }) {
  const reduceMotion = useSyncExternalStore(subscribeToMotionPreference, () => motionPreference.matches);
  const finePointer = useSyncExternalStore(subscribeToPointerPreference, () => pointerPreference.matches);
  if (reduceMotion) {
    return (
      <>
        <h1 className="home-heading home-heading-static">{title}</h1>
        <p className="home-description">{description}</p>
        <div className="home-actions">
          <a className="home-cta home-cta-primary" href={signIn}>Sign In</a>
          <a className="home-cta home-cta-secondary" href={signUp}>Sign Up</a>
        </div>
      </>
    );
  }

  return (
    <>
      {finePointer && createPortal(
        <SwarmCursor className="home-swarm" aria-hidden="true" color="#ededed" accentColor="#a0a0a0"
          count={550} size={2.5} idle="hide" intro={false} />,
        document.body,
      )}
      <div className="home-spotlight" aria-hidden="true"><Spotlight {...spotlight} /></div>
      <h1 className="home-heading">
        <span className="sr-only">{title}</span>
        <span className="block" aria-hidden="true"><TextHoverEffect text={title} duration={0.18} /></span>
      </h1>
      <div className="home-description">
        <TextGenerateEffect words={description} duration={0.32} className="font-normal" />
      </div>
      <div className="home-actions">
        <ShimmerButton href={signIn} background="#ededed" shimmerColor="#777" borderRadius="10px"
          shimmerSize="2px" className="home-cta home-cta-primary border-0">
          Sign In
        </ShimmerButton>
        <MovingBorderButton as="a" href={signUp} borderRadius="10px" duration={2800}
          containerClassName="home-cta"
          borderClassName="bg-[radial-gradient(#fff_30%,transparent_66%)]"
          className="border-neutral-600 bg-neutral-950/90 font-medium text-neutral-100">
          Sign Up
        </MovingBorderButton>
      </div>
    </>
  );
}

const hero = document.getElementById("home-hero");
const title = hero.querySelector("h1").textContent;
const description = hero.querySelector("p").textContent;
const [signIn, signUp] = Array.from(hero.querySelectorAll("a"), link => link.getAttribute("href"));
createRoot(hero).render(<Hero title={title} description={description} signIn={signIn} signUp={signUp} />);
