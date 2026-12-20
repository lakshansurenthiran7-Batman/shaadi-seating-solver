import subprocess, time, sys, json, os
from playwright.sync_api import sync_playwright, expect
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '-d', 'public'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
BASE = 'http://localhost:8765/'
ADM = BASE + 'admin.html'
MOCK = open('tests/portal/mock.js').read()
errors = []
def shot(p, name): p.screenshot(path=f'tests/portal/shots/{name}.png', full_page=False)
try:
  with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = br.new_context(viewport={'width': 1280, 'height': 860})
    ctx.add_init_script(MOCK)
    p = ctx.new_page()
    p.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    p.on('console', lambda m: errors.append('console: ' + m.text) if m.type in ('error', 'warning') and 'DENIED' in m.text or m.type == 'error' else None)
    def as_user(u, hash):
        p.goto(BASE + '#top'); p.evaluate(f"localStorage.setItem('mockuser','{u}')")
        p.goto((ADM if hash.startswith('admin') else BASE) + '?u=' + u + '#' + hash); p.wait_for_timeout(1200)
        login_if_needed()
    def login_if_needed():
        lb = p.locator('#view button', has_text='Log in')
        if lb.count(): lb.first.click(); p.wait_for_timeout(1500)
        if p.evaluate('location.hash') == '#signup':
            p.fill('#jn-name', 'Test Customer'); p.fill('#jn-phone', '+91 98765 43210'); p.fill('#jn-city', 'Coimbatore')
            if p.locator('#jn-ok').count(): p.check('#jn-ok')
            p.locator('#view button[type=submit]').first.click(); p.wait_for_timeout(1800)
    def toast_text():
        p.wait_for_selector('#toast.show', timeout=8000); return p.inner_text('#toast')
    p.goto(BASE); p.evaluate("localStorage.clear()")
    # 1. Owner adds a hall
    as_user('owner', 'admin-halls')
    p.wait_for_timeout(1500)
    shot(p, '01_admin_halls_starter')
    print('starter halls:', [t for t in p.locator('.hallcard h3').all_inner_texts()])
    p.goto(ADM + '#admin'); p.wait_for_timeout(1500)
    p.get_by_role('button', name='Add a new hall').first.click(); p.wait_for_timeout(1500)
    print('dashboard button opens form:', p.evaluate('location.hash'), p.locator('#hf-name').count())
    p.fill('#hf-name', 'Sri Krishna Mahal'); p.fill('#hf-city', 'Coimbatore'); p.fill('#hf-addr', 'Avinashi Road, Coimbatore'); p.fill('#hf-cap', '500')
    p.fill('#hf-tables', '50'); p.fill('#hf-full', '250000'); p.fill('#hf-half', '150000'); p.fill('#hf-adv', '20')
    p.fill('#hf-fac', 'AC, Parking for 150 cars, Dining hall for 300, Bridal room, Ramp and wide aisles'); p.fill('#hf-desc', 'A palace-style banquet hall with brass heaters by the stage.')
    p.get_by_role('button', name='Add hall').click()
    print('add hall:', toast_text())
    p.wait_for_timeout(800)
    shot(p, '02_admin_hall_saved')
    # 2. Customer books
    as_user('cust1', 'halls')
    shot(p, '03_halls')
    p.locator('a.hallcard', has_text='Sri Krishna Mahal').first.click(); p.wait_for_timeout(800)
    shot(p, '04_hall_page')
    p.get_by_role('link', name='Request a booking').click(); p.wait_for_timeout(600)
    login_if_needed()
    print('after login hash:', p.evaluate('location.hash'))
    p.fill('#bk-bride', 'Priya'); p.fill('#bk-groom', 'Karthik'); p.fill('#bk-name', 'Priya Raman'); p.fill('#bk-phone', '+91 98765 43210'); p.fill('#bk-email', 'priya@example.com')
    p.fill('#bk-date', '2027-02-14'); p.select_option('#bk-slot', 'FULL_DAY'); p.fill('#bk-guests', '320'); p.fill('#bk-req', 'Ramp for grandmother, vegetarian lunch')
    shot(p, '05_book_form')
    p.get_by_role('button', name='Send booking request').click()
    print('request:', toast_text()); p.wait_for_timeout(800)
    shot(p, '06_booking_pending')
    b1 = p.evaluate("location.hash"); print('booking 1', b1)
    # duplicate request blocked
    p.goto(BASE + '#book-' + p.evaluate("JSON.parse(localStorage.mockdb) && Object.entries(JSON.parse(localStorage.mockdb)).find(([k,v])=>k.startsWith('halls/') && JSON.stringify(v).includes('Sri Krishna Mahal'))[0].split('/')[1]")); p.wait_for_timeout(800)
    p.fill('#bk-bride', 'Priya'); p.fill('#bk-groom', 'Karthik'); p.fill('#bk-name', 'Priya'); p.fill('#bk-phone', '9876543210'); p.fill('#bk-email', 'priya@example.com'); p.fill('#bk-date', '2027-02-14'); p.fill('#bk-guests', '300')
    p.get_by_role('button', name='Send booking request').click(); p.wait_for_timeout(800)
    print('duplicate:', p.inner_text('#portal .err'))
    # 3. Second customer wants the same evening
    as_user('cust2', 'halls'); p.locator('a.hallcard', has_text='Sri Krishna Mahal').first.click(); p.wait_for_timeout(600); p.get_by_role('link', name='Request a booking').click(); p.wait_for_timeout(500); login_if_needed()
    p.fill('#bk-bride', 'Ananya'); p.fill('#bk-groom', 'Rahul'); p.fill('#bk-name', 'Arjun Mehta'); p.fill('#bk-phone', '9876500000'); p.fill('#bk-email', 'arjun@example.com'); p.fill('#bk-date', '2027-02-14'); p.select_option('#bk-slot', 'EVENING'); p.fill('#bk-guests', '200')
    p.get_by_role('button', name='Send booking request').click(); print('cust2 request:', toast_text()); p.wait_for_timeout(500)
    # 4. Owner approves the first, the second clashes
    as_user('owner', 'admin-bookings'); p.wait_for_timeout(800)
    shot(p, '07_admin_requests')
    print('requests table:', p.inner_text('#portal table')[:300].replace('\n', ' | '))
    p.locator('tr.click', has_text='Priya & Karthik').click(); p.wait_for_timeout(1000)
    p.get_by_role('button', name='Approve').first.click(); p.wait_for_timeout(300)
    p.locator('.modal').get_by_role('button', name='Approve').click()
    print('approve:', toast_text()); p.wait_for_timeout(1200)
    print('emails sent:', p.evaluate("localStorage.getItem('mockmail')"))
    shot(p, '08_admin_booking_approved')
    p.goto(ADM + '#admin-bookings'); p.wait_for_timeout(1000)
    print('clash shown:', p.locator('text=Slot already taken').count())
    p.locator('tr.click', has_text='Ananya & Rahul').click(); p.wait_for_timeout(1000)
    p.get_by_role('button', name='Approve').first.click(); p.locator('.modal').get_by_role('button', name='Approve').click()
    print('approve clash:', toast_text()); p.keyboard.press('Escape'); p.wait_for_timeout(400)
    # record advance on booking 1
    p.goto(ADM + b1); p.wait_for_timeout(1200)
    p.fill('#pay-amt', '50000'); p.select_option('#pay-method', 'UPI'); p.fill('#pay-ref', 'UPI-4471')
    p.get_by_role('button', name='Record payment').click(); print('payment:', toast_text()); p.wait_for_timeout(1200)
    print('status chip:', p.inner_text('#portal .head .chip'))
    # overpay blocked
    p.fill('#pay-amt', '999999'); p.get_by_role('button', name='Record payment').click(); print('overpay:', toast_text()); p.wait_for_timeout(400)
    shot(p, '09_admin_paid')
    # 5. Customer sees it, receipt
    as_user('cust1', b1[1:]); p.wait_for_timeout(1200)
    shot(p, '10_customer_confirmed')
    p.get_by_role('link', name='Receipt').click(); p.wait_for_timeout(1000)
    shot(p, '11_receipt')
    p.get_by_role('button', name='Download PDF').click(); p.wait_for_timeout(2500)
    print('pdf:', p.evaluate('window.__downloaded'))
    # 6. Guests: import
    bid = b1.split('booking-')[1]
    rows = ['Name,Side,Family,Phone,RSVP,Dietary,Elderly,Wheelchair,Keep apart']
    fams = [('Iyer', 'Bride', 6, 2, 1, ''), ('Raman', 'Bride', 8, 1, 0, ''), ('Nair', 'Groom', 5, 1, 0, 'A'), ('Menon', 'Groom', 4, 0, 0, 'B'), ('Pillai', 'Bride', 12, 2, 1, ''), ('Reddy', 'Groom', 7, 0, 0, '')]
    for f, side, n, el, wc, ap in fams:
        for i in range(n): rows.append(f"{f} guest {i+1},{side},{f} family,98{i:08d},{'Yes' if i % 5 else 'No'},{'Vegetarian' if i==0 else ''},{'Yes' if i < el else 'No'},{'Yes' if i < wc else 'No'},{ap}")
    for i in range(10): rows.append(f"College friend {i+1},Groom,College friends,,Yes,,No,No,")
    open('tests/portal/guests.csv', 'w').write('\n'.join(rows))
    p.goto(BASE + '#guests-' + bid); p.wait_for_timeout(1200)
    p.set_input_files('#g-import', 'tests/portal/guests.csv')
    print('import:', toast_text()); p.wait_for_timeout(1500)
    shot(p, '12_guests')
    print('guest stats:', p.inner_text('#portal .grid.g4').replace('\n', ' '))
    p.fill('#g-q', 'iyer'); p.wait_for_timeout(300); print('search rows:', p.locator('#portal table tr').count()); p.fill('#g-q', '')
    p.get_by_role('button', name='Add guest').click(); p.fill('#gf-name', 'Paati (grandmother)'); p.fill('#gf-family', 'Iyer family'); p.check('#gf-eld'); p.select_option('#gf-rsvp', 'CONFIRMED')
    p.locator('.modal').get_by_role('button', name='Add guest').click(); print('add guest:', toast_text()); p.wait_for_timeout(800)
    # 7. Seating
    p.goto(BASE + '#seating-' + bid); p.wait_for_timeout(1200)
    p.get_by_role('button', name='Seat everyone').click(); print('seat:', toast_text()); p.wait_for_timeout(1000)
    print('rules:', p.inner_text('#portal .card:last-child').replace('\n', ' | ')[:400])
    p.get_by_role('button', name='Save plan').click(); print('save:', toast_text()); p.wait_for_timeout(2500)
    shot(p, '13_seating')
    # late RSVP
    p.goto(BASE + '#guests-' + bid); p.wait_for_timeout(1200)
    print('late notice:', p.locator('text=late RSVPs').count())
    p.get_by_role('button', name='Add guest').click(); p.fill('#gf-name', 'Mehta uncle'); p.fill('#gf-family', 'Mehta family'); p.check('#gf-wc'); p.select_option('#gf-rsvp', 'CONFIRMED')
    p.locator('.modal').get_by_role('button', name='Add guest').click(); p.wait_for_timeout(800)
    p.goto(BASE + '#seating-' + bid); p.wait_for_timeout(1200)
    print('pending notice:', p.inner_text('#portal .notice') if p.locator('#portal .notice').count() else 'none')
    p.get_by_role('button', name='Fit in changes').click(); p.wait_for_timeout(2500)
    print('flow:', p.inner_text('#portal .flow').replace('\n', ' '))
    p.get_by_role('button', name='Save plan').click(); p.wait_for_timeout(2500)
    p.locator('g.t').first.click(); p.wait_for_timeout(400); shot(p, '14_table_dialog'); p.keyboard.press('Escape')
    # 8. Dashboard and admin pages
    as_user('owner', 'admin'); p.wait_for_timeout(2000)
    shot(p, '15_dashboard')
    print('dash:', p.inner_text('#portal .grid.g4').replace('\n', ' '))
    for hsh in ['admin-payments', 'admin-users', 'admin-audit', 'alerts']:
        p.goto(ADM + '#' + hsh); p.wait_for_timeout(1000); shot(p, '16_' + hsh)
    leaks = []
    for url in [ADM + '#admin', ADM + '#admin-bookings', ADM + '#admin-halls', ADM + '#admin-payments', ADM + '#admin-users', ADM + '#admin-audit', ADM + '#account', ADM + b1, BASE + '#my', BASE + '#account', BASE + '#halls']:
        p.goto(url); p.wait_for_timeout(1200)
        if p.locator('tr.click').count() and 'audit' not in url: pass
        t = p.inner_text('#portal')
        if 'Lakshan' in t or 'lakshan@' in t: leaks.append(url.split('/')[-1])
    print('owner name shown on:', leaks or 'nowhere')
    p.goto(BASE + '#account'); p.wait_for_timeout(1000); print('client site owner:', p.inner_text('#pnavr').replace('\n',' | '), '/', p.inner_text('#portal .head')[:80].replace('\n',' | '))
    p.goto(ADM + '#account'); p.wait_for_timeout(1000); print('admin site owner:', p.inner_text('#pnavr').replace('\n',' | '), '/', p.inner_text('#portal .head')[:80].replace('\n',' | '))
    p.goto(ADM + '#admin-audit'); p.wait_for_timeout(1000); print('audit sample:', p.inner_text('#portal table')[:200].replace('\n', ' | '))
    print('admin site nav:', p.inner_text('#plinks').replace('\n', ' | '))
    p.goto(ADM + '#my'); p.wait_for_timeout(800); print('admin site #my ->', p.evaluate('location.hash'))
    p.goto(BASE + '#my'); p.wait_for_timeout(1000); print('client site nav (owner):', p.inner_text('#plinks').replace('\n', ' | '))
    p.goto(BASE + '#admin'); p.wait_for_timeout(800); print('client #admin opens portal:', p.evaluate("!document.getElementById('portal').hidden"))
    p.goto(BASE + b1); p.wait_for_timeout(1200); print('client booking page has admin buttons:', p.locator('#pay-amt').count())
    as_user('cust1', 'alerts'); p.wait_for_timeout(800); print('notes:', p.inner_text('#portal main')[:400].replace('\n', ' | ')); shot(p, '17_customer_alerts')
    # customer cannot open admin
    p.goto(ADM + '#admin'); p.wait_for_timeout(1000); print('cust on admin site:', p.inner_text('#portal main')[:90].replace('\n', ' | '))
    # 9. mobile
    p.set_viewport_size({'width': 390, 'height': 844})
    for hsh in ['my', 'booking-' + bid, 'seating-' + bid, 'guests-' + bid]:
        p.goto(BASE + '#' + hsh); p.wait_for_timeout(1300); shot(p, 'm_' + hsh.split('-')[0])
    as_user('owner', 'admin'); p.wait_for_timeout(1500); shot(p, 'm_admin')
    # home page still works and Sign in opens the portal
    p.set_viewport_size({'width': 1280, 'height': 860})
    p.goto(BASE + '#top'); p.wait_for_timeout(2500); shot(p, '18_home')
    p.click('nav .si'); p.wait_for_timeout(800); print('signin ->', p.evaluate('location.hash'))
    p.click('#portal .pnav a[href="#top"]'); p.wait_for_timeout(800); print('portal hidden after Home:', p.evaluate("document.getElementById('portal').hidden"))
    br.close()
finally:
  srv.terminate()
print('\n'.join(e for e in errors if 'favicon' not in e)[:3000] or 'no errors')
