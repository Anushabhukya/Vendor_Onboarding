"""Drives the real app in headless Chromium, opened from disk. Run: python3 tests/browser.py [screenshot_dir]"""
import pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = (ROOT / "index.html").as_uri()
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None


def shot(page, name, full=False):
    if SHOTS:
        page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=full)


def pdfs(folder):
    return [str(f) for f in sorted((ROOT / "samples" / folder).glob("*.pdf"))]


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1360, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "fonts.g" not in m.text and "net::" not in m.text else None)
    page.route("**/fonts.googleapis.com/**", lambda r: r.abort())
    page.goto(PAGE)
    # the vendor never types: no text fields on the submission screen
    assert page.locator("main input[type=text], main input[type=email], main select, main textarea").count() == 0
    assert page.locator('[data-act="run-upload"]').is_disabled()
    assert page.locator('.scenario, [data-act="run-sample"], [data-act="load-sample"]').count() == 0
    shot(page, "1-new")

    def status():
        page.wait_for_selector(".verdict", timeout=30000)
        return page.inner_text(".case-head .chip")

    def upload(files):
        page.set_input_files("#doc-files", files)
        page.wait_for_function(f"document.querySelectorAll('.docs .file').length === {len(files)}")
        page.click('[data-act="run-upload"]')

    # happy path by uploading separate files, with the paced live view
    upload(pdfs("1-happy"))
    page.wait_for_selector(".stage.running")
    page.wait_for_timeout(2300)
    shot(page, "2-live")
    assert status() == "Approved", page.inner_text(".verdict")
    assert "Kaveri" in page.inner_text(".case-head h1")
    shot(page, "3-approved")
    page.goto(PAGE + "#new")
    page.uncheck("#pace")

    # edge 1 from submission.json, then resubmission with the corrected files
    upload_json = str(ROOT / "samples/2-incomplete/submission.json")
    page.set_input_files("#doc-files", [upload_json])
    page.wait_for_selector(".docs .file")
    page.click('[data-act="run-upload"]')
    assert status() == "Waiting on vendor", status()
    page.click('[data-act="resubmit"]')
    page.wait_for_selector("#drop")
    assert page.locator('[data-act="load-corrected"]').count() == 0
    upload(pdfs("2-incomplete-corrected"))
    assert status() == "Approved", page.inner_text(".verdict")
    shot(page, "4-resubmitted")

    # edge 2 from one combined PDF, then human review
    page.goto(PAGE + "#new")
    upload([str(ROOT / "samples/combined/3-payee.pdf")])
    assert status() == "Needs review", page.inner_text(".verdict")
    page.click('[data-act="review"][data-kind="approve"]')
    assert "name and a reason" in page.inner_text(".review .error")
    page.fill("#rv-name", "Test Reviewer")
    page.fill("#rv-note", "Please send a company account or signed authorisation.")
    page.click('[data-act="review"][data-kind="return"]')
    assert status() == "Waiting on vendor"

    # edge 3 and 4 by upload
    for folder, want in [("4-inconsistent", "Needs review"), ("5-impersonation", "Rejected")]:
        page.goto(PAGE + "#new")
        upload([str(ROOT / f"samples/combined/{folder}.pdf")])
        assert status() == want, (folder, status())
        shot(page, f"5-{folder}", full=True)

    # persistence + dashboard
    page.reload()
    page.goto(PAGE + "#dashboard")
    assert page.locator("#rows tr").count() == 5
    shot(page, "6-dashboard", full=True)
    page.click('[data-act="filter"][data-id="rejected"]')
    assert page.locator("#rows tr").count() == 1
    with page.expect_download() as dl:
        page.click('[data-act="csv"]')
    assert "CASE-0001" in pathlib.Path(dl.value.path()).read_text()
    page.click('[data-act="reset"]')
    page.click('[data-act="reset-yes"]')
    assert page.locator('[data-act="run-all"]').count() == 0

    # every case uploaded on a clean system, one combined PDF each
    for folder, want in [("1-happy", "Approved"), ("2-incomplete", "Waiting on vendor"), ("2-incomplete-corrected", "Approved"),
                         ("3-payee", "Needs review"), ("4-inconsistent", "Needs review"), ("5-impersonation", "Rejected")]:
        page.goto(PAGE + "#new")
        upload([str(ROOT / f"samples/combined/{folder}.pdf")])
        assert status() == want, (folder, status())

    # leave out the registration form, then a hostile value inside an uploaded form
    page.goto(PAGE + "#new")
    upload(pdfs("1-happy")[:0] + [f for f in pdfs("1-happy") if "registration" not in f])
    assert status() == "Waiting on vendor" and "registration form is missing" in page.inner_text(".verdict")
    page.goto(PAGE + "#new")
    page.set_input_files("#doc-files", [{"name": "form.txt", "mimeType": "text/plain",
        "buffer": b'Vendor Registration Form\nLegal Name: <img src=x onerror="window.pwned=1">\nCountry: India\n'}])
    page.wait_for_selector(".docs .file")
    page.click('[data-act="run-upload"]')
    assert status() == "Waiting on vendor"
    assert not page.evaluate("window.pwned")

    # layouts: phone width and dark theme must not scroll sideways
    page.set_viewport_size({"width": 390, "height": 844})
    page.emulate_media(color_scheme="dark")
    for h in ["new", "dashboard", "rules", "case-CASE-0001"]:
        page.goto(PAGE + "#" + h)
        over = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        assert over <= 0, (h, over)
        shot(page, f"7-phone-{h}")
    assert not errors, errors
    print("Browser test passed: upload (separate, combined, JSON), every case by upload, resubmission, review, dashboard, export, reset, phone layout. No console errors.")
    browser.close()
