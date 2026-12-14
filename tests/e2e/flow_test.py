"""End-to-end browser test of the live flow against tests/e2e/mock-backend.mjs.

  SUPABASE_URL=http://localhost:54321 SUPABASE_ANON_KEY=test-anon-key-1234567890 npm run build
  node tests/e2e/mock-backend.mjs 54321 &   node scripts/serve.mjs 8091 &
  python3 tests/e2e/flow_test.py
Needs: pip install playwright && playwright install chromium (or set CHROME=/path/to/chrome).
"""
import asyncio, os, tempfile
from playwright.async_api import async_playwright

SITE = os.environ.get('SITE', 'http://localhost:8091/')
OWNER, TENANT, STAFF = '9876500001', '9876500002', '9876500003'


async def login(page, phone, nxt):
    await page.goto(f'{SITE}login.html?next={nxt}')
    await page.fill('#l-mobile', phone)
    await page.click('[data-send]')
    await page.fill('#l-code', '000000')
    await page.click('[data-verify]')
    await page.wait_for_selector('#code-error:not(:empty)')
    assert 'expired' in (await page.text_content('#code-error')), 'wrong OTP must be refused'
    await page.fill('#l-code', '123456')
    await page.click('[data-verify]')
    await page.wait_for_url(f'**/{nxt.split("?")[0]}*')


async def main():
    pdf = os.path.join(tempfile.gettempdir(), 'vg-doc.pdf')
    open(pdf, 'wb').write(b'%PDF-1.4 test')
    async with async_playwright() as p:
        kw = {'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}
        browser = await p.chromium.launch(**kw)
        errors = []

        async def new_page():
            ctx = await browser.new_context(viewport={'width': 390, 'height': 844}, bypass_csp=True)  # the site's CSP blocks the test tool's own eval
            page = await ctx.new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            return page

        # 1. Owner must log in before posting, then posts with documents
        owner = await new_page()
        await owner.goto(SITE + 'post.html')
        assert await owner.is_visible('[data-login-first]'), 'post page should ask for login first'
        await login(owner, OWNER, 'post.html')
        assert await owner.input_value('#p-mobile') == OWNER
        await owner.fill('#p-name', 'Asha Verma')
        await owner.click('[data-next]')
        await owner.select_option('#p-type', 'flat')
        for sel, val in [('#p-locality', 'Aliganj'), ('#p-address', 'B-12 Sector K'), ('#p-pincode', '226024'),
                         ('#p-bhk', '2'), ('#p-size', '900'), ('#p-price', '15000')]:
            await owner.fill(sel, val)
        await owner.click('[data-next]')
        for f in ['#p-deed', '#p-tax', '#p-bill']:
            await owner.set_input_files(f, pdf)
        await owner.click('[data-next]')
        await owner.check('input[name=consentTrue]')
        await owner.check('input[name=consentData]')
        await owner.click('[data-next]')
        await owner.wait_for_selector('[data-post-done]:not([hidden])')
        print('PASS owner posted listing', await owner.text_content('[data-ref]'))

        await owner.goto(SITE + 'account.html')
        await owner.wait_for_selector('[data-my-listings] li')
        assert 'Waiting for verification' in await owner.text_content('[data-my-listings]')
        print('PASS owner sees it waiting for verification')

        # 2. A non-staff user is turned away from the desk
        await owner.goto(SITE + 'admin.html')
        await owner.wait_for_selector('[data-admin-error]:not([hidden])')
        print('PASS non-staff blocked from verification desk')

        # 3. Staff approves it
        staff = await new_page()
        await login(staff, STAFF, 'admin.html')
        await staff.wait_for_selector('[data-review]')
        card = staff.locator('[data-review]').first
        await card.locator('[data-decide=approve]').click()
        await staff.wait_for_selector('[data-admin-error]:not([hidden])')
        print('PASS desk refuses a Verified badge without checks ticked')
        await card.locator('input[name^=kyc-]').check()
        await card.locator('input[name^=deed-]').check()
        await card.locator('input[name^=tax-]').check()
        await card.locator('[data-decide=approve]').click()
        await staff.wait_for_function("document.querySelector('[data-queue]').textContent.includes('Nothing waiting')")
        print('PASS staff approved the listing')

        # 4. Tenant finds it and requests a visit
        tenant = await new_page()
        await tenant.goto(SITE + 'listings.html?mode=rent&verified=1')
        await tenant.wait_for_function("document.querySelector('[data-count]').textContent.startsWith('1 home')")
        href = await tenant.get_attribute('[data-results] a.title', 'href')
        assert href.startswith('listing.html?id='), href
        print('PASS live listing replaces samples in search')
        await login(tenant, TENANT, href)
        await tenant.wait_for_selector('h1.detail-title')
        await tenant.click('.mobile-cta button')
        await tenant.fill('#c-name', 'Rahul Singh')
        await tenant.fill('#c-mobile', TENANT)
        await tenant.fill('#c-date', await tenant.eval_on_selector('#c-date', 'e => e.min'))
        await tenant.check('#contact-dialog input[name=consent]')
        await tenant.click('#contact-dialog button[type=submit]')
        await tenant.wait_for_selector('[data-contact-done]:not([hidden])')
        print('PASS tenant sent a visit request')

        # 5. Owner accepts, then both can see each other's number
        await owner.goto(SITE + 'account.html')
        await owner.wait_for_selector('[data-incoming] [data-to=accepted]')
        await owner.click('[data-incoming] [data-to=accepted]')
        await owner.wait_for_selector('[data-incoming] [data-contact]')
        await owner.click('[data-incoming] [data-contact]')
        await owner.wait_for_function("document.querySelector('[data-incoming]').textContent.includes('Rahul Singh')")
        print('PASS owner accepted and sees the tenant contact')

        await tenant.goto(SITE + 'account.html')
        await tenant.wait_for_selector('[data-outgoing] [data-contact]')
        await tenant.click('[data-outgoing] [data-contact]')
        await tenant.wait_for_function("document.querySelector('[data-outgoing]').textContent.includes('Asha Verma')")
        print('PASS tenant sees the owner contact after acceptance')

        # 6. Anonymous fraud report reaches the desk
        anon = await new_page()
        await anon.goto(SITE + 'safety.html')
        await anon.fill('#s-details', 'Someone asked me for UPI money before the visit.')
        await anon.click('[data-safety-report] button[type=submit]')
        await anon.wait_for_selector('[data-safety-done]:not([hidden])')
        await staff.reload()
        await staff.click('[data-tab=reports]')
        await staff.wait_for_function("document.querySelector('[data-reports]').textContent.includes('UPI money')")
        print('PASS anonymous report reaches the staff desk')

        assert not errors, errors
        print('ALL END-TO-END CHECKS PASSED')
        await browser.close()

asyncio.run(main())
