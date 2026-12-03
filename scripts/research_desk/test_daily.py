import tempfile
from pathlib import Path
import unittest

from daily import install, previous_edition, shortlist


class EditionTests(unittest.TestCase):
    def test_latest_batch_only_and_order(self):
        rows = [{"day": x, "n": n} for n, x in enumerate(["2026-12-02", "2026-12-01", "2026-12-02"])]
        self.assertEqual([r["n"] for r in shortlist(rows, "")], [0, 2])
        self.assertFalse(shortlist(rows, "2026-12-02"))
        self.assertFalse(shortlist([], ""))

    def test_publish_retry_duplicate_and_preserve_edits(self):
        with tempfile.TemporaryDirectory() as temp:
            briefs, drafts = Path(temp)/"briefs", Path(temp)/"draft"
            briefs.mkdir(); drafts.mkdir()
            f = drafts / "arxiv-2612-00001.md"
            f.write_text('---\nslug: "arxiv-2612-00001"\ngenerator: "research-desk-daily"\narxiv_id: "2612.00001"\ndigest_date: "2026-12-02"\n---\nbody')
            manual = briefs / "manual.md"
            manual.write_text("source: https://arxiv.org/abs/2612.00001v2")
            self.assertEqual(install(drafts, briefs), "superseded")
            manual.write_text("A different paper")
            self.assertEqual(install(drafts, briefs), "new")
            self.assertEqual(previous_edition(briefs), "2026-12-02")
            self.assertEqual(install(drafts, briefs), "existing")
            (briefs / f.name).write_text("人编稿")
            with self.assertRaises(ValueError):
                install(drafts, briefs)
