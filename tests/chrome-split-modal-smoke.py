"""Opt-in isolated Chromium test. No extension load, external traffic or vendor data."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

SHELL = Path(__file__).resolve().parents[1] / 'extension/shared-ui/split-overlay-shell.mjs'

def main():
    shell = SHELL.read_text(encoding='utf-8')
    marker = 'export function openSplitOverlayShell('
    assert shell.count(marker) == 1
    shell = shell.replace(marker, 'function openSplitOverlayShell(', 1)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), headless=True)
        print('Chromium', browser.version)
        try:
            for width, height in [(1280, 900), (390, 844)]:
                page = browser.new_page(viewport={'width': width, 'height': height})
                errors, requests = [], []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('request', lambda r: requests.append(r.url))
                page.route('**/*', lambda route: route.abort())
                try:
                    page.set_content('<button id="start">Start</button><button id="outside">Outside</button>')
                    page.evaluate('()=>{'+shell+';window.openShell=openSplitOverlayShell;window.count=0;}')
                    page.locator('#start').focus()
                    mount = '''()=>{
                        window.handle=openShell(document,{onClose:()=>count++});
                        const frame=document.createElement('iframe');
                        frame.setAttribute('sandbox','allow-scripts');
                        frame.srcdoc='<input aria-label="Inside"><button>Next</button>';
                        frame.style.cssText='width:100%;flex:1;border:0;min-height:0';
                        handle.content.append(frame);
                    }'''
                    page.evaluate(mount)
                    dialog = page.get_by_role('dialog')
                    close = dialog.get_by_role('button', name='Close', exact=True)
                    expect(dialog).to_be_visible()
                    expect(close).to_be_focused()
                    assert page.evaluate('document.querySelector("#hct-split-overlay").matches(":modal")')
                    assert page.evaluate('openShell(document)===null')
                    # Programmatic and keyboard focus must not enter the native page,
                    # including controls added while the modal is open.
                    page.evaluate('document.body.insertAdjacentHTML("beforeend", "<button id=late>Late</button>")')
                    for target in ('#start', '#outside', '#late'):
                        assert page.locator(target).evaluate('(node)=>{node.focus();return document.activeElement!==node}')
                    for key in ['Tab']*6+['Shift+Tab']*6:
                        page.keyboard.press(key)
                        assert page.evaluate('! ["start","outside","late"].includes(document.activeElement.id)')
                    frame = page.frame_locator('iframe')
                    frame.get_by_label('Inside').fill('fictional')
                    expect(frame.get_by_label('Inside')).to_have_value('fictional')
                    close.focus()
                    page.keyboard.press('Escape')
                    expect(dialog).to_have_count(0)
                    expect(page.locator('#start')).to_be_focused()
                    page.evaluate('handle.close()')
                    assert page.evaluate('count') == 1
                    page.evaluate(mount)
                    page.mouse.click(1, 1)
                    expect(dialog).to_have_count(0)
                    expect(page.locator('#start')).to_be_focused()
                    assert page.evaluate('count') == 2
                    page.evaluate(mount)
                    close.click()
                    expect(dialog).to_have_count(0)
                    expect(page.locator('#start')).to_be_focused()
                    assert page.evaluate('count') == 3
                    page.locator('#late').focus()
                    expect(page.locator('#late')).to_be_focused()
                    assert not errors, errors
                    assert not requests, requests
                    print('PASS', width, height, 'modal focus isolation, iframe input, parent Escape, backdrop, close, restoration')
                finally:
                    page.close()
        finally:
            browser.close()

if __name__ == '__main__':
    main()
