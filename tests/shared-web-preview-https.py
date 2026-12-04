"""Read-only commissioned preview checks. No authentication, package bytes or live data."""
from playwright.sync_api import sync_playwright, expect
ORIGIN = "https://hc-january-portal-fixture-preview.up.railway.app"
BASE = ORIGIN + "/HobbyCorner"
with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox"])
    try:
        for width in (1280,390):
            page=browser.new_page(viewport={"width":width,"height":800})
            unexpected,errors=[],[]
            page.on("request",lambda req: unexpected.append(req.url) if not req.url.startswith(BASE+"/") else None)
            page.on("pageerror",lambda err: errors.append(str(err)))
            assert page.request.get(BASE+"/health").status==200
            assert page.request.get(BASE+"/health").text()=="fictional-preview-only"
            redirect=page.request.get(BASE+"?check=1",max_redirects=0)
            assert redirect.status==308 and redirect.headers["location"]=="/HobbyCorner/?check=1"
            assert page.request.get(ORIGIN+"/timeclock/").status==404
            response=page.goto(BASE+"/")
            assert response.status==200
            assert response.headers["cache-control"]=="no-store"
            assert page.get_by_text("FICTIONAL DATA ONLY — ISOLATED PREVIEW.",exact=True).is_visible()
            assert page.get_by_role("heading",name="Store Operations Dashboard",exact=True).is_visible()
            assert page.get_by_role("heading",name="Quick Actions",exact=True).is_visible()
            assert page.get_by_role("heading",name="Priority Review",exact=True).is_visible()
            page.get_by_role("navigation").get_by_role("link",name="Employee Home",exact=True).click()
            page.wait_for_url(BASE+"/employee/")
            expect(page.get_by_role("heading",name="Employee Home",exact=True)).to_be_visible(timeout=15000)
            for label in ("My Timeclock","My Schedule","My PTO","My Pay History"):
                assert page.get_by_role("main").get_by_role("heading",name=label,exact=True).is_visible()
            assert page.get_by_role("main").get_by_text("Priority Review",exact=True).count()==0
            page.wait_for_load_state("load")
            assert page.evaluate("getComputedStyle(document.querySelector('.topbar')).backgroundColor")=="rgb(16, 44, 73)"
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), page.evaluate("({width:innerWidth,scroll:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(e=>({tag:e.tagName,text:e.textContent.slice(0,100),href:e.getAttribute('href'),class:e.className,right:e.getBoundingClientRect().right,parent:e.parentElement?.className,display:getComputedStyle(e).display,whiteSpace:getComputedStyle(e).whiteSpace,wrap:getComputedStyle(e).overflowWrap}))})")
            directory=page.request.get(BASE+"/portal-api/v1/routes")
            assert directory.status==200 and directory.headers["cache-control"]=="no-store"
            rows={r["id"]:r for r in directory.json()["routes"]}
            expected={"settings":"dfd1ae6756cb3e196fe193f7cbb9b4321be4e913","products":"cf3d9f164c793d7f4fb9f96883813008468a3c42","orders":"f007f44c90b07c084d5f71d3bbeaa82941962cf0","receiving":"f007f44c90b07c084d5f71d3bbeaa82941962cf0","timeclock":"c89c8007ae7fcfa8ff164a47b8158a98acecec09","attendance":"c89c8007ae7fcfa8ff164a47b8158a98acecec09","inventory":"bb15e4222ed447a2ccf8ad84d7b898e5b515a582"}
            for key,rev in expected.items():
                row=rows[key]
                assert row["state"]=="interactive-preview" and row["navigable"] and row["sourceRevision"]==rev
                assert row["previewUrl"]==BASE+row["path"] and not row["productionActivated"]
                response=page.request.get(BASE+row["path"])
                assert response.status==200 and 'sandbox="allow-scripts"' in response.text()
            contract=page.request.get(BASE+"/portal-api/v1/settings/contract")
            assert contract.status==200 and contract.headers["cache-control"]=="no-store"
            data=contract.json()
            assert data["schema"]=="hc.settings/1" and data["mode"]=="fictional-only"
            assert data["operational"] is False and data["previewSendAllowed"] is False and data["configurationEndpoint"] is None
            assert data["settingsPath"]=="/HobbyCorner/admin/settings/" and data["testPath"]=="/HobbyCorner/admin/settings/?tab=test"
            assert data["resolver"]["parameters"]==["snapshot","tool","event","expectedRevision"]
            assert data["resolver"]["precedence"]==["event","tool","global"]
            assert page.request.head(BASE+"/portal-api/v1/settings/contract").status==200
            assert page.request.post(BASE+"/portal-api/v1/settings/contract").status==405
            assert page.request.get(BASE+"/portal-api/v1/settings").status==404
            for source in ("special-orders","preorders","purchasing","receiving","gw-preorders"):
                summary=page.request.get(BASE+"/portal-api/v1/dashboard/summary/"+source)
                assert summary.status==503 and summary.json()["status"]=="unavailable"
            page.get_by_role("navigation").get_by_role("link",name="Inventory Counting",exact=True).click()
            page.wait_for_url(BASE+"/tools/inventory-counting/")
            f=page.frame_locator("iframe")
            expect(f.locator("#storageStatus")).to_contain_text("Refresh discards counts")
            f.locator("#code").fill("001234")
            f.get_by_role("button",name="Count",exact=True).click()
            expect(f.locator("#entries")).to_contain_text("Model kit")
            f.locator("#code").fill("001234")
            f.locator("#code").press("Enter")
            expect(f.locator("#entries tr")).to_have_count(2)
            f.locator("#source").select_option("Employee B")
            f.locator("#qty").fill("2")
            f.locator("#code").fill("000042")
            f.get_by_role("button",name="Count",exact=True).click()
            expect(f.locator("#entries")).to_contain_text("Blue paint")
            f.locator("#consolidate").click()
            expect(f.locator("#openingRows")).to_contain_text("Model kit")
            f.locator("#finalize").click()
            f.locator("#finalize").click()
            expect(f.locator("#finalStatus")).to_contain_text("Finalized")
            expect(f.locator("#scan button")).to_be_disabled()
            page.reload()
            expect(f.locator("#entries tr")).to_have_count(0)
            page.get_by_role("navigation").get_by_role("link",name="Timeclock",exact=True).click()
            f=page.frame_locator("iframe")
            expect(f.get_by_role("heading",name="Your recorded time",exact=True)).to_be_visible()
            before=page.locator("iframe").bounding_box()
            page.get_by_role("button",name="Hide navigation",exact=True).click()
            expect(page.get_by_role("button",name="Show navigation",exact=True)).to_have_attribute("aria-expanded","false")
            expect(page.get_by_role("navigation")).to_have_count(0)
            after=page.locator("iframe").bounding_box()
            if width==1280: assert after["width"]>=before["width"]+200
            else: assert after["y"]<before["y"]
            expect(f.get_by_role("heading",name="Your recorded time",exact=True)).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.reload()
            expect(page.get_by_role("button",name="Show navigation",exact=True)).to_be_visible()
            page.get_by_role("button",name="Show navigation",exact=True).click()
            expect(page.get_by_role("navigation")).to_be_visible()
            expect(page.get_by_role("button",name="Hide navigation",exact=True)).to_have_attribute("aria-expanded","true")
            f.get_by_role("button",name="Report",exact=True).first.click()
            f.get_by_label("What needs correction?").fill("Fictional HTTPS test correction")
            f.get_by_role("button",name="Send request",exact=True).click()
            expect(f.get_by_text("Demo correction request submitted.")).to_be_visible()
            page.get_by_role("navigation").get_by_role("link",name="Timeclock Administration",exact=True).click()
            f=page.frame_locator("iframe")
            expect(f.get_by_role("heading",name="Attendance records",exact=True)).to_be_visible()
            f.get_by_role("button",name="+ Add entry").click()
            f.locator("[data-tc=editor]").get_by_label("Reason (required)").fill("Fictional HTTPS test entry")
            f.get_by_role("button",name="Review entry",exact=True).click()
            f.get_by_role("button",name="Save entry",exact=True).click()
            expect(f.get_by_text("Attendance saved to fictional memory.")).to_be_visible()
            f.locator("[data-tab=audit]").click()
            expect(f.get_by_text("Fictional HTTPS test entry",exact=True)).to_be_visible()
            page.get_by_role("navigation").get_by_role("link",name="Downloads",exact=True).click()
            assert page.get_by_text("Employee PIN sign-in required.").is_visible()
            assert page.get_by_role("button",name="Download Chrome Addon").is_disabled()
            assert page.get_by_text("SHA-256",exact=True).count()==0
            for path in ("/login","/api/hc/v1/products","/downloads/chrome-addon/example.zip"):
                result=page.request.get(BASE+path)
                assert result.status==503
                assert result.headers["cache-control"]=="no-store"
                assert "content-disposition" not in result.headers
            assert page.request.head(BASE+"/downloads/chrome-addon/example.zip").status==503
            assert page.request.get(BASE+"/portal-assets/portal.css").status==200
            assert page.request.get(BASE+"/portal-assets/example.zip").status==404
            assert not page.context.cookies() and not unexpected and not errors,(unexpected,errors)
            page.wait_for_load_state("load")
            assert page.evaluate("getComputedStyle(document.querySelector('.topbar')).backgroundColor")=="rgb(16, 44, 73)"
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), page.evaluate("({width:innerWidth,scroll:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(e=>({tag:e.tagName,text:e.textContent.slice(0,100),href:e.getAttribute('href'),class:e.className,right:e.getBoundingClientRect().right,parent:e.parentElement?.className,display:getComputedStyle(e).display,whiteSpace:getComputedStyle(e).whiteSpace,wrap:getComputedStyle(e).overflowWrap}))})")
            page.close()
            print(f"PASS deployed HTTPS {width}px: store dashboard, personal employee home, seven exact interactive routes, Count Test6 scan/finalize/reset, collapsible navigation, Timeclock review/save, settings contract, summary denial, PIN gate, denied API/package, assets, redirects, no cookies")
    finally:
        browser.close()
