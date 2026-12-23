---
name: Smart Campus
description: Monochrome interface with Inter typography and clear, high-contrast controls.
colors:
  canvas: "#000000"
  panel: "#121212"
  text: "#ffffff"
  text-muted: "#a0a0a0"
  border: "#333333"
  control-border: "#6b6b6b"
  primary: "#ededed"
  error: "#ffb4ae"
  surface-hover: "#202020"
  status-info: "#c1dcff"
  status-progress: "#ffdb9d"
  status-completed: "#bce8cb"
typography:
  headline:
    fontFamily: "Inter, -apple-system, system-ui, sans-serif"
    fontSize: "1.35rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Inter, -apple-system, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  monogram:
    fontFamily: "Inter, -apple-system, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.5
rounded:
  control: "6px"
  panel: "12px"
  circle: "50%"
spacing:
  field-gap: "0.65rem"
  field-inline: "0.85rem"
  panel-padding: "2rem"
  page-gutter: "1rem"
  workspace-sidebar-width: "14rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.canvas}"
    rounded: "{rounded.control}"
    height: "2.75rem"
  input:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "{spacing.field-gap} {spacing.field-inline}"
    height: "2.75rem"
  auth-panel:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
    padding: "{spacing.panel-padding}"
    width: "25rem"
  home-monogram:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
    typography: "{typography.monogram}"
    rounded: "{rounded.circle}"
    size: "2.75rem"
  auth-link:
    textColor: "{colors.text}"
---

# Design System: Smart Campus

## Overview

**Creative North Star: "Smart Campus Monochrome"**

Smart Campus uses black backgrounds, near-black surfaces, clear Inter typography, and an off-white primary action. Login and student registration establish the identity. Apply it as each remaining page is redesigned using the shared tokens in [campus-theme.css](backend/static/css/campus-theme.css).

The authentication layouts adapt the visual treatment of Muhammad Asif's [Modern Login & Signup reference](https://21st.dev/@pulseawan/components/modern-login-signup).

**Key Characteristics:**

- Black canvas and near-black panels defined by fine borders.
- Locally hosted Inter for headings, labels, and controls.
- Off-white action buttons, underlined white links, and muted supporting text.
- A dotted backdrop on authentication, with a static treatment for reduced motion.

## Colors

Use white for main text and focus rings, gray for secondary copy, and off-white for the main action. Panel borders are subtle. Control borders need more contrast against black fields. Reserve pale red for errors.

## Typography

Use the locally hosted Inter variable font through `--campus-font`. The authentication heading uses weight 600 and tight tracking. Supporting copy uses weight 400, action labels use 500, and the home monogram uses 700. Set mobile input text to at least 1rem.

## Layout

Login and registration share one centered form panel, up to 25rem wide. Keep a single column and at least 1rem of space between the panel and the viewport edge. The panel can move vertically with the page when its contents need more room.

Use the dotted canvas on authentication and other sparse entry pages where it leaves a clear decision area. Start information-dense screens with a plain black canvas and use panel surfaces to group related content.

## Elevation & Depth

Use the difference between the black canvas and the near-black surface, with a fine border around the panel. The auth panel has no shadow. Behind it, the dots get dimmer toward the center. The dotted canvas is decorative and stays static when reduced motion is enabled.

## Shapes

Use 6px corners on controls and 12px corners on panels. Keep the circular silhouette for the `SC` home monogram.

## Components

- **Primary action.** Use a full-width, off-white button with dark text on authentication. Hover brightens it to white. Pending actions keep their place and use a status label.
- **Field.** Use black fill, a gray outline, and a clear accessible label. On focus, show a white outline with a 3px offset. Password visibility is a separate button with a 44px touch target. On rejected sign-in credentials, the password clears and its masked dots tumble out of the field. Reduced motion preserves the error text and field outline.
- **Auth panel.** Place the home monogram, short heading, form, and alternate account link in a clear vertical order. Keep errors adjacent to the action that produced them.
- **Links.** Use underlined white text in supporting copy. The `SC` monogram returns home and has an accessible name.

## Do's and Don'ts

### Do

- **Do** use the shared Inter font and monochrome tokens on every page redesigned from now on.
- **Do** use product language and preserve account fields people need, including USN.
- **Do** make keyboard focus visible and test mobile layout with the local stub preview.

### Don't

- **Don't** include DBMS lab references, course codes, or student contributor IDs in user-facing UI.
- **Don't** offer sign-in providers or policy links the product does not support.

## Authenticated workspace

- **Shell.** Use a 14rem sidebar from 992px and an offcanvas menu below that width. Group links into Workspace and Administration. Highlight the current destination, provide a skip link, and put identity and Logout in one account menu. Use local Lucide line icons alongside text labels.
- **Density.** Use locally hosted Inter on a black canvas with flat #121212 panels and fine borders. Page headings identify the task. Use compact, tabular figures for queues and metrics. Keep the primary action beside the heading where space allows, with off-white fill and dark text. Secondary actions use a dark fill and a visible outline.
- **Responsive content.** In content areas up to 46rem wide, show complaint rows as labeled summaries with the subject link first. Stack complaint sections, administration forms, and charts as available width narrows. Keep filters labeled and bring field text to at least 1rem on phones.
- **Charts.** Use horizontal bars with full labels and expandable count lists. Use neutral fills for categories and departments. Reserve labeled semantic color for status and priority. Use a dash for unavailable measurements and preserve measured zeroes.
- **Feedback.** Keep errors and partial failures near the affected action. Keep loading, denied access, an empty queue, and an empty search result distinct. Use polite announcements for progress and successful updates. Return focus to the triggering control when a dialog closes.
- **Motion.** Keep the existing home-to-auth curtain, auth-card transitions, workspace pixel transitions, and workspace-to-home iris. Open and close the workspace account menu in 120ms. In reduced-motion mode, update workspace states immediately and preserve focus and feedback. Keep the homepage and authentication surface treatments as approved.
