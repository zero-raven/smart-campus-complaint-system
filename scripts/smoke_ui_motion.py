"""Browser smoke against the running local stub. Requires Playwright and Chrome."""

from uuid import uuid4

from playwright.sync_api import TimeoutError as BrowserTimeout
from playwright.sync_api import expect, sync_playwright


BASE = "http://127.0.0.1:8001"
PASSWORD = "PreviewOnly123"


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", ignore_default_args=["--disable-back-forward-cache"])
        context = browser.new_context(ignore_https_errors=True, reduced_motion="no-preference")
        context.add_init_script("""
            addEventListener("animationstart", event => {
              if (event.pseudoElement === "::after" && document.documentElement.dataset.routeEntry) {
                window.routeEffects = [document.documentElement.dataset.routeEntry];
              }
            });
            addEventListener("pagereveal", ({viewTransition}) => {
              window.routeEffects = [];
              window.hasTransition = Boolean(viewTransition);
              viewTransition?.ready.then(() => {
                window.routeEffects = [...viewTransition.types];
              }, error => window.transitionError = error.message);
            });
        """)
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda error: page_errors.append(str(error)))

        def transition(effect):
            try:
                page.wait_for_function("type => window.routeEffects?.join() === type", arg=effect, timeout=6000)
            except BrowserTimeout as error:
                info = page.evaluate("() => [hasTransition, routeEffects, window.transitionError]")
                raise AssertionError(f"Expected {effect} at {page.url}, got {info}") from error
            page.wait_for_function("!document.documentElement.matches(':active-view-transition, [data-route-entry]')")
            print(f"{effect}: {page.url}", flush=True)

        def auth_panel(path):
            expect(page.locator(".auth-panel")).to_have_attribute("data-auth-route", path)
            page.wait_for_function("!document.querySelector('.auth-panel').getAnimations().length")

        def reveal(field):
            field.fill(PASSWORD)
            original = field.bounding_box()
            toggle = page.get_by_role("button", name="Show password")
            toggle.click()
            expect(field).to_have_attribute("type", "text")
            expect(field).to_have_value(PASSWORD)
            assert field.bounding_box() == original
            page.wait_for_function("""() => {
              const roll = document.querySelector(".auth-password-roll");
              if (!roll) return false;
              const starts = roll.getAnimations({subtree: true})
                .filter(animation => animation.effect.target.matches(".auth-password-roll-strip"))
                .map(animation => animation.effect.getKeyframes()[1].offset);
              return new Set(starts).size > 1;
            }""")
            expect(page.locator(".auth-password-roll")).to_have_count(0)
            toggle.click()
            expect(field).to_have_attribute("type", "password")
            expect(field).to_have_value(PASSWORD)
            assert field.bounding_box() == original

        page.goto(f"{BASE}/")
        page.wait_for_function("window.routeEffects !== undefined")
        page.wait_for_timeout(500)
        page.locator(".home-nav a[href='/login']").click()
        auth_panel("/login")
        transition("curtain")
        reveal(page.locator("#password"))

        page.evaluate("window.grid = document.querySelector('.auth-grid')")
        page.locator(".auth-switch a").click()
        auth_panel("/register")
        reveal(page.locator("#reg-password"))
        page.locator(".auth-switch a").click()
        auth_panel("/login")
        page.go_back(wait_until="commit")
        auth_panel("/register")
        page.go_forward(wait_until="commit")
        auth_panel("/login")
        assert page.evaluate("window.grid === document.querySelector('.auth-grid')")

        page.locator("#username").fill("demo_admin")
        page.locator("#password").fill("incorrect")
        def while_request_pending(route):
            expect(page.locator(".auth-spinner")).to_be_visible()
            expect(page.locator(".auth-beam")).to_be_visible()
            route.continue_()

        page.route("**/api/v1/auth/login", while_request_pending)
        page.route("**/api/v1/auth/register", while_request_pending)
        with page.expect_response("**/api/v1/auth/login") as rejection:
            page.locator("#login-btn").click()
        assert rejection.value.status == 401
        expect(page.locator("#login-msg")).to_contain_text("Incorrect", timeout=1500)
        expect(page.locator(".auth-spinner")).to_be_hidden()
        expect(page.locator(".auth-beam")).to_be_hidden()
        expect(page.locator(".auth-password-dot").first).to_be_visible()
        expect(page.locator("#password")).to_have_value("")

        page.locator("#password").fill(PASSWORD)
        page.evaluate("""() => {
            const nativeAnimate = Element.prototype.animate;
            Element.prototype.animate = function (frames, options) {
              if (this.matches(".auth-panel") && options?.duration === 220) {
                sessionStorage.setItem("shookOnSuccess", "true");
              }
              return nativeAnimate.call(this, frames, options);
            };
        }""")
        with page.expect_response("**/api/v1/auth/login") as success:
            page.locator("#login-btn").click()
        assert success.value.status == 200
        page.wait_for_url("**/complaints", wait_until="commit", timeout=2500)
        assert not page.evaluate("sessionStorage.getItem('shookOnSuccess')")
        page.wait_for_function("window.routeEffects !== undefined")
        page.wait_for_function("!document.documentElement.matches(':active-view-transition')")
        page.locator('#workspace-nav a[href="/complaints/new"]').click()
        page.wait_for_url("**/complaints/new", wait_until="commit")
        transition("pixel")

        for path in ("/complaints", "/dashboard", "/admin/rules", "/admin/models"):
            if not page.url.endswith(path):
                page.locator(f"#workspace-nav a[href='{path}']").click()
                page.wait_for_url(f"**{path}", wait_until="commit")
                transition("pixel")
            page.locator(".workspace-sidebar .workspace-brand").click()
            page.wait_for_url(f"{BASE}/", wait_until="commit")
            transition("iris")
            page.go_back(wait_until="commit")
            page.wait_for_url(f"**{path}", wait_until="commit")
            transition("pixel")

        page.get_by_role("button", name="User menu").click()
        page.get_by_role("link", name="Logout").click()
        page.wait_for_url(f"{BASE}/", wait_until="commit")
        transition("iris")
        page.locator(".home-nav a[href='/register']").click()
        auth_panel("/register")
        transition("curtain")

        username = f"preview_{uuid4().hex[:8]}"
        page.locator("#full_name").fill("Preview Student")
        page.locator("#reg-username").fill(username)
        page.locator("#email").fill(f"{username}@example.edu")
        page.locator("#reg-password").fill(PASSWORD)
        with page.expect_response("**/api/v1/auth/register") as registration:
            page.locator("#register-btn").click()
        assert registration.value.status == 201
        expect(page.locator("#register-msg + [role=status]")).to_contain_text("Account created", timeout=1500)
        expect(page.locator(".auth-spinner")).to_be_hidden()
        expect(page.locator(".auth-beam")).to_be_hidden()
        auth_panel("/login")
        assert not page_errors, page_errors

        mobile = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
        mobile.goto(f"{BASE}/")
        mobile.locator(".home-nav a[href='/login']").click()
        expect(mobile.locator(".auth-panel")).to_have_attribute("data-auth-route", "/login")
        assert mobile.evaluate("!document.documentElement.matches(':active-view-transition')")
        mobile.evaluate("window.grid = document.querySelector('.auth-grid')")
        mobile.locator(".auth-switch a").click()
        expect(mobile.locator(".auth-panel")).to_have_attribute("data-auth-route", "/register")
        assert mobile.evaluate("window.grid === document.querySelector('.auth-grid')")
        assert mobile.evaluate("document.documentElement.scrollWidth === innerWidth")
        mobile.locator("#reg-password").fill(PASSWORD)
        expect(mobile.locator(".eye-slash")).to_be_visible()
        mobile.get_by_role("button", name="Show password").click()
        expect(mobile.locator(".eye-slash")).to_be_hidden()
        expect(mobile.locator("#reg-password")).to_have_attribute("type", "text")
        expect(mobile.locator(".auth-password-roll")).to_have_count(0)
        print("Authentication and route transitions passed against the local stub.")


if __name__ == "__main__":
    main()

