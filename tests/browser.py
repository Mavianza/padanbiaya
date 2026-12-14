"""Tes integrasi browser pada paket offline dengan Vue lokal."""

import csv
import io
import json
import os
from pathlib import Path
import unittest
from playwright.sync_api import expect, sync_playwright

PAGE = (Path(__file__).resolve().parents[1] / "index.html").as_uri()


class BrowserFlow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        engine = sync_playwright().start()
        cls.addClassCleanup(engine.stop)
        cls.browser = engine.chromium.launch(
            executable_path=os.environ.get("PADANBIAYA_CHROMIUM") or None,
            args=["--no-sandbox"],
        )
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        context = self.browser.new_context(offline=True, viewport={"width": 1366, "height": 768}, accept_downloads=True)
        self.addCleanup(context.close)
        self.page = context.new_page()
        self.page.set_default_timeout(6000)
        self.errors, self.external = [], []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.on("request", lambda r: self.external.append(r.url)
                     if r.url.startswith(("http:", "https:")) else None)
        self.page.goto(PAGE)
        expect(self.page.get_by_role("heading", name="Temukan penugasan optimum.")).to_be_visible()
        self.assertEqual(self.page.evaluate("Vue.version"), "3.5.24")

    def tearDown(self):
        self.assertEqual(self.errors, [])
        self.assertEqual(self.external, [])

    def button(self, label):
        return self.page.get_by_role("button", name=label, exact=True)

    def capture(self, name):
        folder = os.environ.get("PADANBIAYA_SHOTS")
        if folder:
            Path(folder).mkdir(parents=True, exist_ok=True)
            self.page.screenshot(path=Path(folder) / name, full_page=True, quality=84)

    def solve(self, total):
        self.button("Hitung optimum").click()
        expect(self.page.locator("#result-total")).to_have_text(str(total))
        expect(self.page.locator("#dual-bound")).to_have_text(str(total))
        expect(self.page.locator("#gap")).to_have_text("0")
        expect(self.button("CSV hasil")).to_be_enabled()

    def download(self, label, expected_name):
        with self.page.expect_download() as waiting:
            self.button(label).click()
        download = waiting.value
        self.assertEqual(download.suggested_filename, expected_name)
        return download.path().read_bytes()

    def upload(self, content, name="model.json"):
        self.page.locator("#model-file").set_input_files({
            "name": name, "mimeType": "application/json", "buffer": content,
        })

    def assert_dual_report(self, report):
        m, r = report["model"], report["result"]
        self.assertTrue(report["proof"]["valid"])
        n, k = len(m["rows"]), len(m["columns"])
        self.assertEqual(len(r["assignment"]), n)
        self.assertEqual(len(set(r["assignment"])), n)
        offset = max([0] + [v for row in m["costs"] for v in row if v is not None]) if m["objective"] == "max" else 0
        self.assertEqual(r["offset"], offset)
        cost = [[None if v is None else offset - v if m["objective"] == "max" else v for v in row] for row in m["costs"]]
        self.assertTrue(all(v <= 0 for v in r["v"]))
        for i in range(n):
            for j in range(k):
                if cost[i][j] is not None:
                    slack = cost[i][j] - r["u"][i] - r["v"][j]
                    self.assertGreaterEqual(slack, 0)
                    self.assertEqual(report["reducedCosts"][i][j], slack)
                    if r["assignment"][i] == j:
                        self.assertEqual(slack, 0)
        self.assertEqual(sum(r["u"]) + sum(r["v"]), sum(cost[i][j] for i, j in enumerate(r["assignment"])))
        self.assertEqual(r["total"], sum(m["costs"][i][j] for i, j in enumerate(r["assignment"])))

    def test_normal_minimum_and_actual_downloads(self):
        expect(self.page.locator("#empty-result")).to_be_visible()
        expect(self.button("CSV hasil")).to_be_disabled()
        self.capture("awal.jpg")
        self.button("Hitung optimum").focus()
        self.page.keyboard.press("Enter")
        expect(self.page.locator("#result-total")).to_have_text("13")
        expect(self.page.locator("#matrix td.picked")).to_have_count(4)
        expect(self.page.locator("#pair-rows tr")).to_have_count(4)
        expect(self.page.locator("#dual-bound")).to_have_text("13")
        expect(self.page.locator("#gap")).to_have_text("0")
        self.capture("hasil.jpg")
        self.assertLessEqual(self.button("Hitung optimum").evaluate("(e)=>e.getBoundingClientRect().bottom"), 768)
        csv_bytes = self.download("CSV hasil", "padanbiaya-hasil.csv")
        rows = list(csv.DictReader(io.StringIO(csv_bytes.decode("utf-8-sig"))))
        self.assertEqual(len(rows), 4)
        self.assertEqual(sum(int(r["nilai"]) for r in rows), 13)
        self.assertEqual(len(set(r["tugas"] for r in rows)), 4)
        report = json.loads(self.download("Bukti JSON", "padanbiaya-bukti.json"))
        self.assert_dual_report(report)
        self.page.get_by_text("Potensial u, v dan matriks slack", exact=True).click()
        expect(self.page.locator(".slack-table .slack-picked")).to_have_count(4)
        self.page.locator(".trace summary").click()
        expect(self.page.locator("#trace-steps > div")).to_have_count(4)

    def test_maximum_edit_validation_and_persistence(self):
        self.solve(13)
        self.page.get_by_label("Tujuan", exact=True).select_option("max")
        expect(self.button("CSV hasil")).to_be_disabled()
        self.solve(36)
        expect(self.page.locator(".certificate")).to_contain_text("Batas atas dual")
        self.assert_dual_report(json.loads(self.download("Bukti JSON", "padanbiaya-bukti.json")))
        self.capture("maksimum.jpg")
        self.page.locator("#cell-1-1").fill("1e2")
        expect(self.button("CSV hasil")).to_be_disabled()
        expect(self.page.locator("#input-error")).to_contain_text("integer")
        self.button("Hitung optimum").click()
        expect(self.page.locator("#editor-status")).to_contain_text("Baris 1, kolom 1")
        expect(self.page.locator("#empty-result")).to_be_visible()
        self.page.reload()
        expect(self.page.get_by_label("Tujuan", exact=True)).to_have_value("max")
        expect(self.page.locator("#cell-1-1")).to_have_value("9")
        expect(self.page.locator("#editor-status")).to_contain_text("dipulihkan")
        self.solve(36)

    def test_infeasible_hall_report_and_repair(self):
        self.button("Contoh buntu").click()
        self.button("Hitung optimum").click()
        expect(self.page.locator("#infeasible-title")).to_have_text("Penugasan tidak layak")
        expect(self.page.locator("#witness-rows")).to_have_text("2")
        expect(self.page.locator("#witness-columns")).to_have_text("1")
        expect(self.page.locator("#deficit")).to_contain_text("Kekurangan 1 tugas")
        expect(self.button("CSV hasil")).to_be_disabled()
        expect(self.page.locator("#matrix td.picked")).to_have_count(0)
        self.capture("buntu.jpg")
        report = json.loads(self.download("Bukti JSON", "padanbiaya-bukti.json"))
        witness = report["result"]["witness"]
        allowed = {j for i in witness["rows"] for j, v in enumerate(report["model"]["costs"][i]) if v is not None}
        self.assertEqual(allowed, set(witness["columns"]))
        self.assertGreater(len(witness["rows"]), len(allowed))
        self.page.locator("#cell-2-2").fill("2")
        expect(self.button("Bukti JSON")).to_be_disabled()
        self.solve(8)

    def test_import_atomic_and_model_backup(self):
        self.solve(13)
        self.upload(b'{"version":1, "costs":[[5]]}', "rusak.json")
        expect(self.page.locator("#editor-status")).to_contain_text("Impor gagal")
        expect(self.page.locator("#result-total")).to_have_text("13")
        expect(self.button("CSV hasil")).to_be_enabled()
        self.upload(b"\xff", "encoding.json")
        expect(self.page.locator("#editor-status")).to_contain_text("UTF-8")
        expect(self.page.locator("#result-total")).to_have_text("13")
        model = {"version": 1, "objective": "min", "rows": ["P1", "P2"],
                 "columns": ["A", "B", "C"], "costs": [[1, 2, None], [1, 100, 90]]}
        self.upload(json.dumps(model).encode(), "contoh-baru.json")
        expect(self.page.locator("#editor-status")).to_contain_text("Model diimpor")
        expect(self.page.locator("#empty-result")).to_be_visible()
        expect(self.page.get_by_label("Personel", exact=True)).to_have_value("2")
        self.assertEqual(json.loads(self.download("Unduh model", "padanbiaya-model.json")), model)
        self.solve(3)

    def test_resize_and_mobile_layout(self):
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.solve(13)
        self.capture("ponsel.jpg")
        for width in (390, 320):
            self.page.set_viewport_size({"width": width, "height": 844})
            self.assertLessEqual(self.page.evaluate("document.documentElement.scrollWidth"), width)
            self.assertGreater(self.page.locator(".matrix-wrap").evaluate("(e)=>e.scrollWidth"), width)
            expect(self.page.locator("#result-total")).to_have_text("13")
        self.page.get_by_label("Tugas", exact=True).select_option("6")
        expect(self.page.locator("#cell-1-6")).to_have_value("X")
        expect(self.page.locator("#cell-1-2")).to_have_value("2")
        expect(self.button("CSV hasil")).to_be_disabled()
        self.page.locator(".matrix-wrap").evaluate("(e)=>{e.scrollLeft=e.scrollWidth}")
        self.page.locator("#cell-1-6").fill("999")
        expect(self.page.locator("#cell-1-6")).to_have_value("999")
        self.solve(13)

    def test_storage_unavailable_still_solves_and_downloads(self):
        self.page.add_init_script(
            "Storage.prototype.getItem=function(){throw new Error('blocked')};"
            "Storage.prototype.setItem=function(){throw new Error('blocked')};"
        )
        self.page.reload()
        self.solve(13)
        expect(self.page.locator("#editor-status")).to_contain_text("Penyimpanan lokal tidak tersedia")
        self.assert_dual_report(json.loads(self.download("Bukti JSON", "padanbiaya-bukti.json")))


if __name__ == "__main__":
    unittest.main(verbosity=2)
