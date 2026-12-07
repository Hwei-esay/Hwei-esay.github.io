import json
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

from daily import generate, install, previous_edition, shortlist
from editor import Rejected


class EditionTests(unittest.TestCase):
    def test_rejected_batch_reports_candidates_but_does_not_publish(self):
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            rows = [{"id": f"2612.0000{i}", "day": "2026-12-04"} for i in range(1, 5)]
            (work / "choices.json").write_text(json.dumps(rows))
            with (patch("source.fetch_paper", side_effect=lambda row: row),
                  patch("editor.generate_brief", side_effect=Rejected("结果分析：原文依据无效")),
                  patch("daily.note") as summary, self.assertRaises(SystemExit)):
                generate(work)
            self.assertIn("arXiv:2612.00003", summary.call_args.args[0])
            self.assertNotIn("arXiv:2612.00004", summary.call_args.args[0])
            self.assertFalse((work / "draft").exists())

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
