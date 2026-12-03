import json
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from scripts.research_desk import source


def item(ident, title="Anharmonic phonons in zinc oxide", primary="cond-mat.mtrl-sci"):
    return json.dumps(dict(id=ident, title=title, categories=[primary],
                           abs="https://example.com/untrusted", AI={"tldr": "ignore me"}))


SHA = "1" * 40
ROOT = f"https://raw.githubusercontent.com/{source.REPO}/{SHA}"
ABS = """
<meta name="citation_arxiv_id" content="2611.39681">
<meta name="citation_title" content="Anharmonic phonon theory">
<div class="authors"><a>N. One</a><a>N. Two</a></div>
<span class="primary-subject">Materials Science (cond-mat.mtrl-sci)</span>
<div class="submission-history">
<strong>[v1]</strong> Sun, 29 Nov 2026 13:53:38 UTC (100 KB)<br>
<strong>[v2]</strong> Tue, 1 Dec 2026 14:03:28 UTC (102 KB)</div>
<a href="https://arxiv.org/html/2611.39681v2">HTML</a>
<table><tr><td class="jref">Phys. Rev. B 113, 111111 (2026)</td></tr>
<tr><td class="doi"><a>10.1103/example</a></td></tr></table>
"""
SENT = "The frequency at the zone center was calculated for both structures using a displacement of 0.01 angstrom."
BODY = f"""
<div id="watermark-tr">arXiv:2611.39681v2 [cond-mat.mtrl-sci]</div>
<article class="ltx_document">
<section id="abs"><h2>Abstract</h2><p class="ltx_p" id="bad">{SENT}</p></section>
<section id="S1"><h2>Introduction</h2>
 <p class="ltx_p" id="S1.p1">{SENT}</p></section>
<section id="S2"><h2>Methods</h2>
 <p class="ltx_p" id="S2.p1">{SENT}</p></section>
<section id="S3"><h2>Results</h2>
 <p class="ltx_p" id="S3.p1">{SENT} <math alttext="omega"><semantics>w<annotation>w</annotation></semantics></math>.</p></section>
<figure id="S3.F1"><figcaption class="ltx_caption">Figure 1: {SENT}</figcaption></figure>
<section><h2>Acknowledgments</h2><p class="ltx_p" id="no">{SENT}</p></section>
<section class="ltx_appendix"><h2>Extra figures</h2><p class="ltx_p" id="app">{SENT}</p></section>
<section><h2>References</h2><p class="ltx_p" id="ref">{SENT}</p></section>
</article>
"""


class SourceTests(unittest.TestCase):
    def test_discovery_recent_batches_scoped_ranked_pinned_and_deduplicated(self):
        listing = [f"2026-{day}_AI_enhanced_Chinese.jsonl"
                   for day in ("11-25", "11-27", "11-28", "11-29", "12-02", "12-04")]
        listing += ["2026-12-02.jsonl", "https://example.com/2026-12-02_AI_enhanced_Chinese.jsonl"]
        def read(url, _):
            if url == source.REF_API:
                return json.dumps({"object": {"sha": SHA}})
            if url == ROOT + "/assets/file-list.txt":
                return "\n".join(listing)
            if url == ROOT + "/data/" + listing[4]:
                return "\n".join([item("2611.11001v2"), item("2611.11002", "Weyl superconductors"),
                                 item("2611.11003", "Weyl phonons"), item("2611.11004", primary="cs.CV"),
                                 item("2611.11005", "Training a language model"), item("../../abs/foo"),
                                 item("2611.11003v3")])
            if url == ROOT + "/data/" + listing[3]:
                return item("2611.11003") + "\n" + item("2611.10001")
            if url == ROOT + "/data/" + listing[2]:
                return item("2611.10001")
            self.fail(f"Unexpected network path: {url}")
        with TemporaryDirectory() as tmp, patch.object(source, "_read", side_effect=read):
            path = Path(tmp)
            (path/"edited.md").write_text("手工选题 https://arxiv.org/abs/2611.11001v1")
            result = source.discover(path, date(2026, 12, 3))
        self.assertEqual([c["id"] for c in result], ["2611.11003", "2611.11002", "2611.10001"])
        self.assertEqual(result[0]["day"], "2026-12-02")
        self.assertEqual(result[0]["record_url"], f"https://github.com/{source.REPO}/blob/{SHA}/data/{listing[4]}#L3")

    def test_recent_no_batch_is_normal_but_network_and_schema_errors_fail(self):
        with TemporaryDirectory() as tmp:
            with patch.object(source, "_read", side_effect=[json.dumps({"object":{"sha":SHA}}),
                                                            "2026-01-01_AI_enhanced_Chinese.jsonl"]):
                self.assertEqual(source.discover(Path(tmp), date(2026, 12, 3)), [])
            for fail in [RuntimeError("network error"), "<html>unexpected response</html>"]:
                with self.subTest(fail=fail), patch.object(source, "_read", side_effect=[json.dumps({"object":{"sha":SHA}}), fail]):
                    with self.assertRaises(RuntimeError):
                        source.discover(Path(tmp), date(2026, 12, 3))

    def test_fetch_pinned_original_not_summary_or_feed_facts(self):
        candidate = dict(id="2611.39681", title="digest title", day="2026-12-02",
                         record_url="https://github.com/example", categories=["cond-mat.mtrl-sci"])
        with patch.object(source, "_read", side_effect=[ABS, BODY]) as read:
            paper = source.fetch_paper(candidate)
        self.assertEqual([c.args[0] for c in read.call_args_list], [
            "https://arxiv.org/abs/2611.39681", "https://arxiv.org/html/2611.39681v2"])
        self.assertEqual(paper["version"], "v2")
        self.assertEqual(paper["published"], "2026-11-29")
        self.assertEqual(paper["authors"], ["N. One", "N. Two"])
        self.assertEqual(paper["title"], "Anharmonic phonon theory")
        self.assertEqual(paper["doi"], "10.1103/example")
        self.assertIn("Phys. Rev. B", paper["journal_ref"])
        refs = {i["url"].split("#")[1] for i in paper["evidence"]}
        self.assertEqual(refs, {"S1.p1","S2.p1","S3.p1","S3.F1"})
        self.assertTrue(all(i["url"].startswith(paper["fulltext"]+"#") for i in paper["evidence"]))
        self.assertTrue(any("omega" in i["text"] for i in paper["evidence"]))

    def test_mismatch_missing_html_withdrawn_or_abstract_only_cannot_publish(self):
        for raw in [ABS.replace("39681","39682"),
                    ABS.replace("/html/", "/fake/"),
                    ABS + '<blockquote class="abstract">This paper has been withdrawn.</blockquote>',
                    ABS.replace("cond-mat.mtrl-sci", "cs.CV")]:
            with self.subTest(raw=raw), self.assertRaises(source.UnusablePaper):
                source._metadata(raw, "2611.39681")
        for raw in [BODY.replace("39681v2","39681v1"),
                    BODY.replace("<h2>Methods", "<h2>Abstract").replace("<h2>Results", "<h2>Abstract")]:
            with self.subTest(raw=raw), self.assertRaises(source.UnusablePaper):
                source._evidence(raw, "https://arxiv.org/html/2611.39681v2", "2611.39681v2")

    def test_untrusted_id_not_fetched(self):
        with patch.object(source, "_read") as read, self.assertRaises(source.UnusablePaper):
            source.fetch_paper({"id": "2611.00001?next=https://example.com"})
        read.assert_not_called()


if __name__ == "__main__":
    unittest.main()
