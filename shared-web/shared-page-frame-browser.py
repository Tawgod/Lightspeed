"""Isolated browser presentation test. No live PIN, customer or provider requests."""
import sys
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

base="https://timcorp-projects.com"
local=sys.argv[1]
paths=["/","/employee/","/downloads/","/tools/inventory-counting/","/tools/product-manager/","/tools/special-orders/","/tools/preorders/","/tools/receiving/","/tools/gw-preorders/","/tools/product-scanner/","/tools/labels/","/tools/rewards/","/tools/split-recall/","/admin/settings/"]

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    for width,height in [(1280,800),(390,844)]:
        ctx=browser.new_context(viewport={"width":width,"height":height})
        page=ctx.new_page()
        errors=[]
        page.on("pageerror", lambda e: errors.append(str(e)))
        state={"signed":False,"checks":0,"login":0,"logout":0}
        def dispatch(route):
            import json,time
            url=route.request.url
            path=url.removeprefix(base)
            if path=="/HobbyCorner/private/session" or path in ["/HobbyCorner/private/session/login","/HobbyCorner/private/session/logout"]:
                if path.endswith("/login"):
                    assert route.request.method=="POST"
                    assert json.loads(route.request.post_data)=={"pin":"0123"}
                    state["login"]+=1
                    state["signed"]=True
                elif path.endswith("/logout"):
                    assert route.request.method=="POST"
                    state["logout"]+=1
                    state["signed"]=False
                    return route.fulfill(status=200,json={"status":"LOGGED_OUT"})
                else: state["checks"]+=1
                now=int(time.time()*1000)
                if state["signed"]:
                    return route.fulfill(status=200,json={"status":"AUTHENTICATED","session":{"employeeId":"42","tools":["products","scanner","count","downloads"],"idleUntil":now+60000,"expiresAt":now+120000}})
                return route.fulfill(status=401,json={"status":"SESSION_REQUIRED"})
            # No protected data requests; only static reviewed pages/assets from the local listener.
            if "/api/" in path: return route.fulfill(status=403,json={"status":"DENIED"})
            try:
                with urlopen(local+path,timeout=5) as response:
                    route.fulfill(status=response.status,headers=dict(response.headers),body=response.read())
            except Exception:
                route.abort()
        ctx.route(base+"/**",dispatch)
        ctx.route("**/*",lambda route: route.fallback() if route.request.url.startswith(base+"/") else route.abort())
        for path in paths:
            before=state["checks"]
            page.goto(base+"/HobbyCorner"+path,wait_until="load")
            expect(page.locator(".hc-global-header")).to_have_count(1)
            expect(page.locator("#hc-shared-sidebar a")).to_have_count(14)
            expect(page.locator("#employee-pin-form")).to_be_visible()
            expect(page.locator(".hc-global-header #employee-pin")).to_be_visible()
            expect(page.locator("#hc-shared-sidebar a[aria-current=page]")).to_have_attribute("href","/HobbyCorner"+path)
            assert state["checks"]==before+1,(path,state)
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth+2"),path
        page.goto(base+"/HobbyCorner/tools/product-manager/")
        expect(page.locator("#employee-pin-form")).to_be_visible()
        toggle=page.locator("#hc-nav-toggle")
        if toggle.get_attribute("aria-expanded")=="true": toggle.click()
        expect(page.locator("#hc-shared-sidebar")).to_be_hidden()
        page.locator(".hc-brand").click()
        expect(page.locator("#hc-shared-sidebar")).to_be_hidden()
        page.locator("#hc-nav-toggle").click()
        expect(page.locator("#hc-shared-sidebar")).to_be_visible()
        page.locator("#hc-shared-sidebar a[href='/HobbyCorner/tools/product-manager/']").click()
        expect(page.locator("#hc-shared-sidebar")).to_be_visible()
        expect(page.locator("#employee-pin-form")).to_be_visible()
        before=state["checks"]
        page.locator("#employee-pin").fill("0123")
        page.locator("#employee-pin-form button").click()
        expect(page.locator("#employee-signout")).to_be_visible()
        expect(page.locator("[data-hc-tool-session] [role=status]")).to_have_text("Tool access assigned")
        expect(page.locator("[data-hc-alpha-catalog] [data-lookup]")).to_be_enabled()
        assert state["checks"]==before and state["login"]==1
        expect(page.locator("#employee-pin")).to_have_value("")
        page.locator("#hc-shared-sidebar a[href='/HobbyCorner/tools/product-scanner/']").click()
        expect(page.locator("#employee-signout")).to_be_visible()
        expect(page.locator("[data-hc-tool-session] [role=status]")).to_have_text("Tool access assigned")
        page.locator("#employee-signout").click()
        expect(page.locator("#employee-pin-form")).to_be_visible()
        expect(page.locator("[data-hc-alpha-catalog] [data-lookup]")).to_be_disabled()
        assert state["logout"]==1
        assert page.evaluate("Object.keys(sessionStorage).every(k=>k==='hc.shared.sidebar.collapsed.v1')")
        assert not errors,errors
        ctx.close()
    browser.close()
print("SHARED_FRAME_ALL_PAGES_DESKTOP_MOBILE_PIN_AND_COLLAPSE_PASS")
