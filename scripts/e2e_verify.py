import os
import sys
import time
import subprocess
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
STORE_DIR = ROOT / "assets" / "store"
VERIFY_DIR = ROOT / "assets" / "verification"
STORE_DIR.mkdir(parents=True, exist_ok=True)
VERIFY_DIR.mkdir(parents=True, exist_ok=True)

DEV_PORT = 3000
PREVIEW_PORT = 4173
ADMIN_PORT = 4174

def wait_for_port(url: str, timeout: float = 20.0):
    import urllib.request
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1):
                return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"Server did not start in time: {url}")

def save_store_screenshot(page, out_path: Path):
    tmp = out_path.with_suffix(".tmp.png")
    page.screenshot(path=str(tmp), full_page=False)
    img = Image.open(tmp).convert("RGB")
    resized = img.resize((636, 1048), Image.Resampling.LANCZOS)
    resized.save(out_path, format="PNG", optimize=True)
    tmp.unlink(missing_ok=True)
    check = Image.open(out_path)
    assert check.size == (636, 1048), f"Wrong screenshot size: {check.size}"

def assert_no_horizontal_overflow(page, label: str):
    overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert overflow <= 1, f"[{label}] Horizontal overflow detected: {overflow}px"

def assert_no_forbidden_ui(page, label: str):
    imgs = page.evaluate("document.querySelectorAll('img').length")
    assert imgs == 0, f"[{label}] Found unexpected <img> elements ({imgs})"
    back_btns = page.evaluate("""
        Array.from(document.querySelectorAll('button')).filter(b => {
            const t = (b.textContent || '').trim();
            return t === '뒤로' || t === '뒤로가기' || t === '←' || t === '<' || b.getAttribute('aria-label') === '뒤로가기';
        }).length
    """)
    assert back_btns == 0, f"[{label}] Found custom back buttons ({back_btns})"
    vp = page.evaluate("document.querySelector('meta[name=\"viewport\"]')?.getAttribute('content') || ''")
    assert "user-scalable=no" in vp and "maximum-scale=1" in vp, f"[{label}] Viewport missing zoom disable: {vp}"

def run_checks():
    env = os.environ.copy()
    env["BROWSER"] = "none"

    dev_proc = subprocess.Popen(
        ["npx", "vite", "--port", str(DEV_PORT), "--strictPort", "--host", "127.0.0.1"],
        cwd=str(ROOT), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env
    )
    preview_proc = subprocess.Popen(
        ["npx", "vite", "preview", "--port", str(PREVIEW_PORT), "--strictPort", "--host", "127.0.0.1"],
        cwd=str(ROOT), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env
    )
    admin_proc = subprocess.Popen(
        ["node", "scripts/admin-server.mjs"],
        cwd=str(ROOT), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env
    )

    errors = []
    report = []

    try:
        wait_for_port(f"http://127.0.0.1:{DEV_PORT}/")
        wait_for_port(f"http://127.0.0.1:{PREVIEW_PORT}/")
        wait_for_port(f"http://127.0.0.1:{ADMIN_PORT}/")
        report.append("서버 3개 기동 완료 (dev:3000, preview:4173, admin:4174)")

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            # 1. Store screenshots (375x618 @2x -> 636x1048 PNG, clean production preview build)
            ctx_store = browser.new_context(viewport={"width": 375, "height": 618}, device_scale_factor=2)
            page = ctx_store.new_page()
            store_errors = []
            page.on("pageerror", lambda e: store_errors.append(f"store pageerror: {e}"))

            page.goto(f"http://127.0.0.1:{PREVIEW_PORT}/", wait_until="networkidle")
            page.wait_for_selector('[data-testid="page-home"]')
            assert "제일 많이 깎아 줄까" in page.text_content('[data-testid="page-home"]')
            assert "누구나 받는" not in page.text_content('[data-testid="page-home"]')
            assert_no_forbidden_ui(page, "store-home")
            assert_no_horizontal_overflow(page, "store-home")
            save_store_screenshot(page, STORE_DIR / "screenshot-1-home.png")

            # Chicken compare (2027-01-01, no carrier -> Puradak 3,000원 확정 1위, 아래 확인된 할인 없음 번호 없음)
            page.click('[data-testid="open-category-chicken"]')
            page.wait_for_selector('[data-testid="page-compare"]')
            assert "푸라닭" in page.text_content('[data-testid="winner-brand"]')
            assert "3,000원 할인" in page.text_content('[data-testid="winner-discount"]')
            assert "16,900원" in page.text_content('[data-testid="winner-price"]')
            assert "배달앱 로그인 필요" in page.text_content('[data-testid="winner-member-req"]')
            assert "누구나 받는" not in page.text_content('[data-testid="page-compare"]')
            assert page.locator('[data-testid="unranked-section"] .rank-num').count() == 0
            save_store_screenshot(page, STORE_DIR / "screenshot-2-compare.png")

            # Puradak detail (확정 할인 + 조건이 맞으면 더 받을 수 있어요)
            page.click('[data-testid="winner-detail-btn"]')
            page.wait_for_selector('[data-testid="page-detail"]')
            assert page.locator('[data-testid="confirmed-promo-section"]').count() == 1
            assert page.locator('[data-testid="conditional-promo-section"]').count() == 1
            assert "조건이 맞으면 더 받을 수 있어요" in page.text_content('[data-testid="conditional-promo-section"]')
            save_store_screenshot(page, STORE_DIR / "screenshot-3-detail.png")

            # SKT selected -> Pizza compare (1위 피자헛 8,000원 + 회원 로그인 필요 + 2~6위 할인 + 확인된 할인 없음 피자스쿨 배달가 안내)
            page.goto(f"http://127.0.0.1:{PREVIEW_PORT}/", wait_until="networkidle")
            page.click('[data-testid="open-carrier-btn"]')
            page.wait_for_selector('[data-testid="carrier-sheet"]')
            page.click('[data-testid="carrier-option-SKT"]')
            page.click('[data-testid="open-category-pizza"]')
            page.wait_for_selector('[data-testid="page-compare"]')
            assert "피자헛" in page.text_content('[data-testid="winner-brand"]')
            assert "8,000원 할인" in page.text_content('[data-testid="winner-discount"]')
            assert "회원 로그인 필요" in page.text_content('[data-testid="winner-member-req"]')
            assert page.locator('[data-testid="discounted-list"] .brand-row').count() == 5
            assert "배달 가격은 매장마다 달라요" in page.text_content('[data-testid="price-unavailable-pizzaschool"]')
            assert "10,900원" not in page.text_content('[data-testid="brand-row-pizzaschool"]')
            assert page.locator('[data-testid="unranked-section"] .rank-num').count() == 0
            save_store_screenshot(page, STORE_DIR / "screenshot-4-carrier.png")
            ctx_store.close()
            if store_errors:
                errors.extend(store_errors)
            report.append("토스 등록용 화면 사진 4장 재촬영 완료 (636x1048 PNG, 새 할인 금액 중심 UI)")

            # 2. Full 60-combo matrix check (5 carriers x 2 order methods x 3 categories x 2 dates)
            ctx_mat = browser.new_context(viewport={"width": 375, "height": 812})
            mpg = ctx_mat.new_page()
            carriers = [("NONE", "NONE"), ("SKT", "SKT"), ("KT", "KT"), ("LGU", "LGU"), ("OTHER", "OTHER")]
            matrix_count = 0
            for date_str in ("2027-01-01", "2027-01-04"):
                for cat_id in ("chicken", "pizza", "tteokbokki"):
                    for method in ("delivery", "pickup"):
                        for carrier_param, _ in carriers:
                            mpg.goto(
                                f"http://127.0.0.1:{DEV_PORT}/compare/{cat_id}?date={date_str}&adSim=off&carrier={carrier_param}",
                                wait_until="networkidle",
                            )
                            mpg.wait_for_selector('[data-testid="page-compare"]')
                            toggle_sel = f'[data-testid="compare-toggle-{method}"]'
                            if mpg.get_attribute(toggle_sel, "aria-selected") != "true":
                                mpg.click(toggle_sel)
                                mpg.wait_for_timeout(40)

                            if cat_id == "tteokbokki":
                                exp_id, exp_disc = "동대문엽기떡볶이", "3,000원 할인"
                            elif cat_id == "chicken":
                                if carrier_param == "SKT":
                                    exp_id, exp_disc = "bhc", "4,000원 할인"
                                elif date_str == "2027-01-01":
                                    exp_id, exp_disc = "푸라닭", "3,000원 할인"
                                else:
                                    exp_id, exp_disc = None, None
                            else:
                                exp_id = "피자헛"
                                exp_disc = "10,000원 할인" if method == "pickup" else "8,000원 할인"

                            if exp_id is None:
                                assert mpg.locator('[data-testid="winner-card"]').count() == 0, f"{date_str} {cat_id} {method} {carrier_param} should have no winner"
                                assert "오늘 확인된 할인이 없어요" in mpg.text_content('[data-testid="no-discount-card"]')
                            else:
                                assert exp_id in mpg.text_content('[data-testid="winner-brand"]'), f"{date_str} {cat_id} {method} {carrier_param}: expected {exp_id}"
                                assert exp_disc in mpg.text_content('[data-testid="winner-discount"]'), f"{date_str} {cat_id} {method} {carrier_param}: expected {exp_disc}"
                            assert mpg.locator('[data-testid="unranked-section"] .rank-num').count() == 0
                            matrix_count += 1
            ctx_mat.close()
            assert matrix_count == 60
            report.append("실브라우저 전수 시험 통과: 통신사 5 × 배달/포장 × 3음식 × 날짜 2개(1/1, 1/4) = 60개 조합")

            # 3. Small (360x640) & Large (430x932) full E2E + ad states + stale + tteokbokki serving groups + pizzaschool toggle
            for vp_name, vp_size in [("small-360x640", {"width": 360, "height": 640}), ("large-430x932", {"width": 430, "height": 932})]:
                ctx = browser.new_context(viewport=vp_size, device_scale_factor=2)
                pg = ctx.new_page()
                pg_errors = []
                pg.on("pageerror", lambda e, n=vp_name: pg_errors.append(f"{n} pageerror: {e}"))
                pg.on("console", lambda m, n=vp_name: pg_errors.append(f"{n} console.{m.type}: {m.text}") if m.type == "error" else None)

                pg.goto(f"http://127.0.0.1:{DEV_PORT}/?date=2027-01-01&adSim=loaded", wait_until="networkidle")
                pg.wait_for_selector('[data-testid="page-home"]')
                assert pg.locator('[data-testid="carrier-sheet"]').count() == 0
                assert pg.locator('[data-testid^="banner-ad-"]').count() == 1
                assert_no_forbidden_ui(pg, f"{vp_name}-home")
                assert_no_horizontal_overflow(pg, f"{vp_name}-home")
                pg.screenshot(path=str(VERIFY_DIR / f"{vp_name}-home-ad-on.png"), full_page=True)

                # Tteokbokki serving group separation & badge check
                pg.click('[data-testid="open-category-tteokbokki"]')
                pg.wait_for_selector('[data-testid="page-compare"]')
                assert pg.locator('[data-testid="serving-group-solo"]').count() == 1
                assert pg.locator('[data-testid="serving-group-share"]').count() == 1
                assert pg.locator('[data-testid^="serving-badge-"]').count() == 10
                assert pg.locator('[data-testid="unranked-section"] .rank-num').count() == 0
                assert_no_forbidden_ui(pg, f"{vp_name}-tteokbokki")
                assert_no_horizontal_overflow(pg, f"{vp_name}-tteokbokki")
                if vp_name == "small-360x640":
                    pg.screenshot(path=str(VERIFY_DIR / "tteokbokki-compare.png"), full_page=True)
                pg.go_back()
                pg.wait_for_selector('[data-testid="page-home"]')

                # Pizza delivery -> pickup toggle verifies Pizza School 10,900원 hidden on delivery, shown on pickup
                pg.click('[data-testid="open-category-pizza"]')
                pg.wait_for_selector('[data-testid="page-compare"]')
                assert "배달 가격은 매장마다 달라요" in pg.text_content('[data-testid="price-unavailable-pizzaschool"]')
                assert "10,900원" not in pg.text_content('[data-testid="brand-row-pizzaschool"]')
                pg.click('[data-testid="compare-toggle-pickup"]')
                assert "10,900원" in pg.text_content('[data-testid="brand-row-pizzaschool"]')
                assert_no_horizontal_overflow(pg, f"{vp_name}-pizza")
                pg.go_back()
                pg.wait_for_selector('[data-testid="page-home"]')

                # Chicken compare with banner ad gap check + detail return interstitial + 30-min cooldown
                pg.click('[data-testid="toggle-delivery"]')
                pg.click('[data-testid="open-category-chicken"]')
                pg.wait_for_selector('[data-testid="page-compare"]')
                w_box = pg.locator('[data-testid="winner-card"]').bounding_box()
                ad_box = pg.locator('[data-testid="banner-ad-compare_mid"]').bounding_box()
                below_box = pg.locator('[data-testid="unranked-section"]').bounding_box()
                assert w_box["y"] + w_box["height"] + 20 <= ad_box["y"], f"Banner too close to winner: {w_box} vs {ad_box}"
                assert ad_box["y"] + ad_box["height"] + 20 <= below_box["y"], f"Banner too close to unranked: {ad_box} vs {below_box}"
                pg.screenshot(path=str(VERIFY_DIR / f"{vp_name}-compare-ad-on.png"), full_page=True)

                pg.click('[data-testid="winner-detail-btn"]')
                pg.wait_for_selector('[data-testid="page-detail"]')
                assert pg.locator('[data-testid="conditional-promo-section"]').count() == 1
                pg.wait_for_timeout(500)
                pg.go_back()
                pg.wait_for_selector('[data-testid="page-compare"]')
                pg.wait_for_selector('[data-testid="interstitial-sim-modal"]')
                pg.click('[data-testid="interstitial-sim-modal"] button')
                assert pg.locator('[data-testid="interstitial-sim-modal"]').count() == 0

                # Cooldown blocks 2nd interstitial
                pg.click('[data-testid="winner-detail-btn"]')
                pg.wait_for_selector('[data-testid="page-detail"]')
                pg.wait_for_timeout(500)
                pg.go_back()
                pg.wait_for_selector('[data-testid="page-compare"]')
                pg.wait_for_timeout(200)
                assert pg.locator('[data-testid="interstitial-sim-modal"]').count() == 0

                # NoFill collapses banner
                pg.goto(f"http://127.0.0.1:{DEV_PORT}/?date=2027-01-01&adSim=nofill", wait_until="networkidle")
                pg.wait_for_selector('[data-testid="page-home"]')
                assert pg.locator('[data-testid^="banner-ad-"]').count() == 0

                # 2027-01-04 chicken empty winner state
                pg.goto(f"http://127.0.0.1:{DEV_PORT}/compare/chicken?date=2027-01-04&adSim=off&carrier=NONE", wait_until="networkidle")
                pg.wait_for_selector('[data-testid="no-discount-card"]')
                assert pg.locator('[data-testid="winner-card"]').count() == 0
                assert "오늘 확인된 할인이 없어요" in pg.text_content('[data-testid="no-discount-card"]')
                if vp_name == "small-360x640":
                    pg.screenshot(path=str(VERIFY_DIR / "chicken-2027-01-04-empty.png"), full_page=True)

                # 7-day staleness boundary: 2027-01-08 (NO) vs 2027-01-09 (YES)
                pg.goto(f"http://127.0.0.1:{DEV_PORT}/compare/tteokbokki?date=2027-01-08&adSim=off&carrier=NONE", wait_until="networkidle")
                pg.wait_for_selector('[data-testid="winner-card"]')
                assert pg.locator('[data-testid="stale-badge"]').count() == 0, "Should not be stale at day 7"

                pg.goto(f"http://127.0.0.1:{DEV_PORT}/compare/tteokbokki?date=2027-01-09&adSim=off&carrier=NONE", wait_until="networkidle")
                pg.wait_for_selector('[data-testid="winner-card"]')
                assert pg.locator('[data-testid="stale-badge"]').count() >= 1, "Must be stale at day 8"
                assert "확인한 지 오래됐어요" in pg.text_content('[data-testid="stale-badge"]')
                if vp_name == "small-360x640":
                    pg.screenshot(path=str(VERIFY_DIR / "stale-badge-2027-01-09.png"), full_page=False)

                ctx.close()
                if pg_errors:
                    errors.extend(pg_errors)
                report.append(f"{vp_name}: 떡볶이 양분리·피자스쿨 배달안내·광고간격/접힘/30분쿨다운·1/4 빈상태·7일경과 배지 통과")

            # 4. Production preview build check
            ctx_prod = browser.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2)
            prod_pg = ctx_prod.new_page()
            prod_pg.goto(f"http://127.0.0.1:{PREVIEW_PORT}/", wait_until="networkidle")
            prod_pg.wait_for_selector('[data-testid="page-home"]')
            assert prod_pg.locator('[data-testid^="banner-ad-"]').count() == 0
            for cat_id in ("chicken", "pizza", "tteokbokki"):
                prod_pg.goto(f"http://127.0.0.1:{PREVIEW_PORT}/compare/{cat_id}", wait_until="networkidle")
                prod_pg.wait_for_selector('[data-testid="page-compare"]')
                assert prod_pg.locator('[data-testid^="banner-ad-"]').count() == 0
                assert_no_forbidden_ui(prod_pg, f"prod-{cat_id}")
            ctx_prod.close()
            report.append("출시 빌드(preview:4173): 광고 OFF · 딥링크 3종 · 금지 UI 0건 통과")

            # 5. Standalone Admin Panel check (확인 대기 + 직접 확인 필요 + GitHub 올리기 안내 모달)
            ctx_admin = browser.new_context(viewport={"width": 1280, "height": 900})
            ad_pg = ctx_admin.new_page()
            admin_errors = []
            ad_pg.on("pageerror", lambda e: admin_errors.append(f"admin pageerror: {e}"))
            ad_pg.on("console", lambda m: admin_errors.append(f"admin console.{m.type}: {m.text}") if m.type == "error" else None)

            ad_pg.goto(f"http://127.0.0.1:{ADMIN_PORT}/", wait_until="networkidle")
            ad_pg.wait_for_selector(".brand-card")
            assert "확인 대기" in ad_pg.text_content("#pending-heading")
            assert "직접 확인 필요" in ad_pg.text_content("#manual-heading")
            details = ad_pg.locator('[data-testid="non-discount-details"]')
            assert details.count() == 1, "Expected collapsible non-discount section"
            assert details.get_attribute("open") is None, "Non-discount section must be collapsed by default"
            assert "할인 아닐 수 있음" in details.text_content()
            ad_pg.screenshot(path=str(VERIFY_DIR / "admin-panel.png"), full_page=False)

            ad_pg.click("#btn-github-guide")
            ad_pg.wait_for_selector("#github-modal:not(.hidden)")
            ad_pg.click("#btn-close-github")
            assert ad_pg.locator("#github-modal.hidden").count() == 1

            ad_pg.click('[data-cat="pizza"]')
            assert ad_pg.locator(".brand-card").count() == 10
            ad_pg.click('[data-cat="tteokbokki"]')
            assert ad_pg.locator(".brand-card").count() == 10
            ctx_admin.close()
            if admin_errors:
                errors.extend(admin_errors)
            report.append("관리 화면(localhost:4174): 확인 대기·직접 확인 필요·GitHub 안내 모달·3개 탭 통과")

            browser.close()

    finally:
        for proc in (dev_proc, preview_proc, admin_proc):
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()

    print("=== E2E 검증 결과 ===")
    for line in report:
        print("OK:", line)
    if errors:
        print("=== 콘솔/런타임 오류 ===")
        for err in errors:
            print("ERR:", err)
        sys.exit(1)

if __name__ == "__main__":
    run_checks()
