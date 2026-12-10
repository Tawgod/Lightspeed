# Test only: synthetic signed loopback HTTPS gateway, no actual PIN or device.
import sys
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    for width,height in [(1280,800),(390,844)]:
        context=browser.new_context(ignore_https_errors=True,viewport={"width":width,"height":height})
        page=context.new_page()
        errors=[]
        page.on("pageerror",lambda error: errors.append(str(error)))
        page.goto(sys.argv[1]+"/HobbyCorner/")
        expect(page.locator("#employee-pin-form")).to_be_visible()
        page.locator("#employee-pin").fill("0123")
        page.locator("#employee-pin-form button").click()
        expect(page.locator("#employee-pin-message")).to_contain_text("Signed in.")
        expect(page.locator("#employee-pin-form")).to_be_hidden()
        expect(page.locator("#employee-pin")).to_have_value("")
        expect(page.locator("#employee-signout")).to_be_visible()
        cookies=context.cookies()
        session=[x for x in cookies if x["name"]=="__Secure-hc-session"]
        assert len(session)==1 and session[0]["secure"] and session[0]["httpOnly"] and session[0]["path"]=="/HobbyCorner/" and session[0]["sameSite"]=="Strict"
        assert page.evaluate("document.cookie")=="" and page.evaluate("localStorage.length + sessionStorage.length")==0
        page.get_by_role("link",name="Employee Home").click()
        expect(page.locator("#employee-signout")).to_be_visible()
        page.locator("#employee-signout").click()
        expect(page.locator("#employee-pin-form")).to_be_visible()
        expect(page.locator("#employee-signout")).to_be_hidden()
        assert not [x for x in context.cookies() if x["name"]=="__Secure-hc-session"]
        assert not errors,errors
        context.close()
    denied=browser.new_context(ignore_https_errors=True)
    page=denied.new_page()
    page.goto(sys.argv[2]+"/HobbyCorner/")
    expect(page.locator("#employee-pin-message")).to_contain_text("unavailable")
    expect(page.locator("#employee-pin-form")).to_be_hidden()
    expect(page.locator("#employee-signout")).to_be_hidden()
    denied.close()
    browser.close()
print("PIN_BROWSER_DESKTOP_MOBILE_AND_DENIED_PASS")
