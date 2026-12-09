"""Offline Chromium workflow regression. Every request is intercepted; no actual PIN or provider writes."""
import json, sys, time
from urllib.parse import urlparse, parse_qs
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect
base="https://timcorp-projects.com"
local=sys.argv[1]
pid="10000000-0000-4000-8000-000000000001"
cid="10000000-0000-4000-8000-000000000002"
created="10000000-0000-4000-8000-000000000003"
d={"productId":pid,"variantId":None,"name":"Fixture product","sku":"0007","retail":{"amount":"0.00","currency":"USD","basis":"price_excluding_tax"},"identifiers":[{"kind":"CUSTOM","value":"0007"}],"description":"Original","brandId":None,"categoryId":None,"supplierLinks":[]}
customer={"customerId":cid,"first_name":"Fixture","last_name":"Customer","email":"fixture@example.invalid","phone":"5550100"}
receipts={}
calls=[]
unknown=False
def envelope(data,complete=False):
    return {"version":"hc.alpha.read/1","readOnly":True,"revision":"hc-live-catalog-2026-10-v1","complete":complete,"observedAt":"2026-12-09T22:00:00.000Z","data":data}
def member(row):
    return {k:row[k] for k in ["productId","variantId","name"]}
new=None
def dispatch(route):
    global new,unknown
    req=route.request
    u=urlparse(req.url)
    path=u.path
    if path=="/HobbyCorner/private/session":
        now=int(time.time()*1000)
        return route.fulfill(status=200,json={"status":"AUTHENTICATED","session":{"employeeId":"42","tools":["products","orders","scanner"],"idleUntil":now+600000,"expiresAt":now+900000}})
    if "/api/hc/v1/" in path:
        api=path.split("/api/hc/v1/")[1]
        if api=="catalog/lookup":
            return route.fulfill(status=200,json=envelope({"status":"CANDIDATES","complete":False,"candidates":[member(d)]}))
        if api=="catalog/selection":
            q=parse_qs(u.query,keep_blank_values=True)
            row=new if q["productId"][0]==created else d
            assert q["variantId"]==[""]
            return route.fulfill(status=200,json=envelope({"status":"VERIFIED_SELECTION","complete":True,"candidates":[member(row)]},True))
        if api.startswith("products/"):
            row=new if api.endswith(created) else d
            return route.fulfill(status=200,json=envelope(row))
        if api=="customers/search":
            return route.fulfill(status=200,json=envelope([customer]))
        if api=="customers/"+cid:
            return route.fulfill(status=200,json=envelope(customer,True))
        if api=="mutations":
            assert req.method=="POST"
            q=json.loads(req.post_data)
            assert set(q)=={"operation","requestId","input"}
            calls.append(q)
            if q["operation"]=="product.retail":
                assert q["input"]=={"productId":pid,"variantId":None,"before":d["retail"]["amount"],"value":q["input"]["value"]}
                d["retail"]["amount"]=q["input"]["value"]
                target=pid
            elif q["operation"]=="product.create":
                assert q["input"]["sku"]=="0008"
                new={"productId":created,"variantId":None,"name":q["input"]["name"],"sku":"0008"}
                target=created
            else:
                raise AssertionError(q["operation"])
            r={"state":"verified","retryAllowed":False,"result":{"requestId":q["requestId"],"providerId":target,"revision":"alpha2-"+"a"*64}}
            receipts[q["requestId"]]=r
            if unknown:
                unknown=False
                return route.fulfill(status=503,json={"status":"UNAVAILABLE"})
            return route.fulfill(status=200,json=r)
        if api.startswith("mutations/"):
            r=receipts[api.split("/")[1]]
            return route.fulfill(status=200,json=r)
        raise AssertionError("Unexpected fixture API "+api)
    if u.netloc!="timcorp-projects.com":
        return route.abort()
    try:
        with urlopen(local+path,timeout=5) as response:
            route.fulfill(status=response.status,headers=dict(response.headers),body=response.read())
    except Exception:
        route.abort()
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    ctx=browser.new_context(viewport={"width":1280,"height":900})
    page=ctx.new_page()
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("dialog",lambda d:d.accept())
    ctx.route("**/*",dispatch)
    page.goto(base+"/HobbyCorner/tools/product-manager/")
    expect(page.locator("[data-hc-tool-session] [role=status]")).to_have_text("Tool access assigned")
    expect(page.locator("#alphaWriteStatus")).to_contain_text("Live individual product changes")
    page.locator("#alphaQuery").fill("0007")
    page.locator("#alphaNamespace").select_option("SKU")
    page.locator("#alphaExact").click()
    page.locator("#alphaRows").get_by_role("button",name="Select",exact=True).click()
    expect(page.locator("#alphaDetails")).to_contain_text("Incomplete envelope")
    retail=page.locator("#alphaRows tr").locator("td").filter(has_text="USD 0.00")
    retail.get_by_role("button",name="Edit",exact=True).click()
    page.locator("#alphaEditDialog").get_by_label("New retail").fill("1.25")
    page.locator("#alphaEditDialog").get_by_role("button",name="Review & save").click()
    expect(page.locator("#alphaWriteStatus")).to_contain_text("Saved and independently verified")
    expect(page.locator("#alphaRows")).to_contain_text("USD 1.25")
    assert len(calls)==1
    unknown=True
    retail=page.locator("#alphaRows tr").locator("td").filter(has_text="USD 1.25")
    retail.get_by_role("button",name="Edit",exact=True).click()
    page.locator("#alphaEditDialog").get_by_label("New retail").fill("2.50")
    page.locator("#alphaEditDialog").get_by_role("button",name="Review & save").click()
    expect(page.locator("#alphaWriteStatus")).to_contain_text("Outcome unconfirmed")
    assert len(calls)==2
    page.reload()
    expect(page.locator("#alphaWriteStatus")).to_contain_text("Check original receipt before another write")
    page.get_by_role("button",name="Check original receipt",exact=True).click()
    expect(page.locator("#alphaWriteStatus")).to_contain_text("Saved and independently verified")
    assert len(calls)==2
    page.goto(base+"/HobbyCorner/tools/special-orders/")
    page.get_by_role("button",name="New order",exact=True).click()
    expect(page.locator("#alphaFindCustomer")).to_be_enabled()
    page.locator("#customerSearch").fill("Fixture")
    page.locator("#alphaFindCustomer").click()
    page.locator("#customerResults").get_by_role("button").click()
    expect(page.locator("#selectedCustomer")).to_contain_text(cid)
    page.locator("#newProductSearch").fill("0007")
    page.locator("#alphaFindProduct").click()
    page.locator("#newProductResults").get_by_role("button").click()
    expect(page.locator("#selectedProduct")).to_contain_text(pid)
    page.locator("#hc-order-new-product").click()
    form=page.locator("#scanner-create-form")
    form.locator("[name=name]").fill("Fixture created product")
    form.locator("[name=sku]").fill("0008")
    form.locator("[name=retail]").fill("0.00")
    form.get_by_role("button",name="Review and create in Lightspeed").click()
    expect(page.locator("#selectedProduct")).to_contain_text(created)
    expect(page.locator("#alphaSaveOrder")).to_be_disabled()
    assert len(calls)==3
    assert not errors,errors
    ctx.close()
    browser.close()
print("NATIVE_PM_PARTIAL_WRITE_UNKNOWN_RECEIPT_AND_ORDERS_SELECTION_CREATE_PASS")
