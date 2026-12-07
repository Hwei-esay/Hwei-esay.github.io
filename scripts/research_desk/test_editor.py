"""Offline behavioral checks: every published claim needs a real primary-text anchor."""
import json
from unittest import TestCase
from unittest.mock import patch
from scripts.research_desk import editor


def fixture():
    base = "https://arxiv.org/html/2401.10101v2"
    texts = [
        "The dependence of the calculated phonon frequency on the layer spacing remains unclear.",
        "We compared two layered structures using density functional theory at the same pressure of 4 GPa.",
        "The calculated frequency of the shear mode decreases from 6 THz to 5 THz with increasing layer spacing.",
    ]
    p = dict(id="2401.10101", version="v2", published="2024-01-18", day="2024-01-20",
             categories=["cond-mat.mtrl-sci"], authors=["An Author"], title="Interlayer vibrations in a model crystal",
             fulltext=base, source=base.replace("/html/", "/abs/"),
             record_url="https://github.com/huangpipip/daily-arXiv-ai-enhanced/blob/"+"a"*40+"/data/2024-01-20_AI_enhanced_Chinese.jsonl#L2",
             evidence=[dict(id=f"E{i}", section=sec, text=t, url=f"{base}#S{i}.p1")
                       for i,(sec,t) in enumerate(zip(("Introduction", "Methods", "Results"), texts),1)])
    draft = dict(title="计算表明层间距增大时剪切模频率降低", category="理论计算",
                 summary="作者计算比较了两种层状结构。在所考察的条件下，层间距增大伴随剪切模频率降低。")
    for i,(key,s) in enumerate(zip(editor.SECTIONS, (
        "在层状晶体中，目前还不清楚声子频率会怎样随层间距改变。",
        "作者利用密度泛函理论，在同一压力下比较两种层状结构。",
        "层间距增大时，模型中剪切模的频率从 6 THz 降至 5 THz。"))):
        draft[key] = {"id":f"E{i+1}-1", "text":s}
    return p, draft


class EditorTests(TestCase):
    def setUp(self):
        self.paper, self.draft = fixture()

    def render(self, verdict="通过", basis="计算或推导"):
        def complete(messages, schema):
            if schema is editor.REVIEW:
                self.assertIn("passage", messages[1]["content"])
                return json.dumps({"basis":basis, "verdict":verdict})
            return json.dumps(self.draft)
        return editor.generate_brief(self.paper, complete)

    def test_native_article(self):
        md = self.render()
        for term in ('slug: "arxiv-2401-10101"', 'arxiv_id: "2401.10101"', 'generator: "research-desk-daily"',
                     'digest_date: "2024-01-20"', 'published: "2024-01-18"', "## 摘要",
                     "## 研究背景", "## 研究内容", "## 结果分析", "自动编写", self.paper["record_url"]):
            self.assertIn(term, md)
        self.assertEqual(md.count("[原文依据](https://arxiv.org/html/2401.10101v2#"), 3)
        self.assertNotIn(self.paper["evidence"][2]["text"], md)
        self.paper["journal_ref"]="Unknown Journal 4 (2023)"
        self.assertIn('journal: "arXiv 作者稿"', self.render())

    def test_invented_number_or_mismatched_unit(self):
        for t in ("8 THz", "5 GHz", "−5 THz"):
            with self.subTest(t=t), self.assertRaises(editor.Rejected):
                self.draft["result"]["text"]="作者计算得到较大层间距下的剪切模频率为 "+t+"。"
                self.render()

    def test_quote_is_copied_by_program_from_valid_id_only(self):
        item = self.paper["evidence"][2]
        intro = "A long figure caption separates different temperature ranges, avoiding confusion between results for different samples."
        original = item["text"]
        item["text"] = intro + " " + original
        self.draft["result"]["id"] = "E3-2"
        def complete(messages, schema):
            user = json.loads(messages[-1]["content"])
            if schema is editor.REVIEW:
                self.assertEqual(user["sections"]["result"]["quote"], original)
                self.assertEqual(user["sections"]["result"]["passage"], item["text"])
                return '{"basis":"计算或推导","verdict":"通过"}'
            ids = schema["properties"]["result"]["properties"]["id"]["enum"]
            self.assertIn("E3-2", ids)
            self.assertEqual(next(e["text"] for e in user["evidence"] if e["id"]=="E3-2"),original)
            return json.dumps(self.draft)
        self.assertIn(item["url"], editor.generate_brief(self.paper,complete))
        self.draft["method"]["id"]="E3-1"
        with self.assertRaisesRegex(editor.Rejected,"不同"):
            self.render()
        self.draft["result"]["id"]="E99-1"
        with self.assertRaisesRegex(editor.Rejected,"结果分析的正文证据编号无效"):
            self.render()

    def test_scientific_notation_and_line_wraps_become_safe_literal_text(self):
        # Common notation in the rejected 2612.06166 / 2612.04868 candidates.
        text = "**WTe$_2$** 样品在 17 K 和\n297 K 的声子测量中表现出差异。"
        self.assertEqual(editor._safe_prose(text, 15, 180, "摘要"),
                         "WTe₂ 样品在 17 K 和 297 K 的声子测量中表现出差异。")
        raw = r"模型在 [001] 方向预测 Josephson $\pi$ 结在温度 T < 10 K 时行为不同。"
        self.assertIn("[001] 方向预测 Josephson π 结", editor._safe_prose(raw, 20, 180, "摘要"))
        self.assertEqual(editor._safe_prose(r"研究者考察了 \(T_{d}\) 相的低温电导。", 10, 100,"方法"),
                         "研究者考察了 T_d 相的低温电导。")

    def test_failure_diagnostics_identify_field_and_codepoint_without_logging_model_text(self):
        for payload in ("<svg/onload=PRIVATE_SNIPPET>", r"\unknown{PRIVATE_SNIPPET}", "\u202ePRIVATE_SNIPPET"):
            self.draft["summary"]="研究者在模型中比较了两种层状晶体的声子频率。" + payload
            with self.assertRaisesRegex(editor.Rejected, r"初稿：摘要：.*U\+[0-9A-F]+.*返修：摘要") as caught:
                self.render()
            self.assertNotIn("PRIVATE_SNIPPET",str(caught.exception))

    def test_tex_math_spacing_survives_unit_comparison(self):
        editor._validate_numbers("剪切模的频率为 5.2 THz。", r"we obtain 5.2\,\mathrm{THz}")
        with self.assertRaises(editor.Rejected):
            editor._validate_numbers("剪切模的频率为 5.2 GHz。", r"we obtain 5.2\,\mathrm{THz}")

    def test_no_model_links_or_markup(self):
        for injected in ('[投稿](https://evil.invalid)', '<img src=x>', '\n---', '{:onclick=bad}'):
            self.draft["background"]["text"]="从模型预言出发，需要辨别的是材料层间距变化引起的振动。" + injected
            with self.subTest(injected=injected), self.assertRaises(editor.Rejected):
                self.render()
        self.paper,self.draft=fixture()
        self.paper["title"]='Frequency ](javascript:alert(1)) <img> {{stuff}}'
        self.assertNotIn('<img>', self.render().split('**原始论文**')[1])
        self.assertIn(r'Frequency \](javascript', self.render())

    def test_external_or_abstract_evidence_rejected(self):
        for field, value in [('section','Abstract'),('url','https://evil.invalid/#s')]:
            self.paper,self.draft=fixture()
            self.paper['evidence'][1][field]=value
            with self.assertRaises(editor.Rejected):
                self.render()
        self.paper,self.draft=fixture()
        self.paper["record_url"]=self.paper["record_url"].replace("2024-01-20","2024-01-19")
        with self.assertRaises(editor.Rejected):
            self.render()

    def test_title_and_review_gate(self):
        with self.assertRaisesRegex(editor.Rejected,'实验与理论混淆'):
            self.render("实验与理论混淆")
        self.draft['title']="材料的声子频率会怎样变化？"
        with self.assertRaisesRegex(editor.Rejected,'标题'):
            self.render()

    def test_only_one_revision_and_service_failure_not_skipped(self):
        attempts=[]
        def complete(messages,schema):
            attempts.append(schema)
            if len(attempts)==1:
                return '{}'
            if schema is not editor.REVIEW:
                self.assertIn('revision',messages[-1]['content'])
                return json.dumps(self.draft)
            return '{"basis":"计算或推导","verdict":"通过"}'
        self.assertIn("## 结果分析",editor.generate_brief(self.paper,complete))
        self.assertEqual([s is editor.REVIEW for s in attempts], [False,False,True])
        with patch.object(editor,"build_opener") as op:
            op.return_value.open.side_effect=OSError("service unavailable")
            with self.assertRaisesRegex(RuntimeError,"推理服务"):
                editor.generate_brief(self.paper,editor.make_client())
            self.assertEqual(op.return_value.open.call_count,1)

    def test_distinct_methods_and_results(self):
        self.draft["method"] = self.draft["result"]
        with self.assertRaisesRegex(editor.Rejected,"不同"):
            self.render()

    def test_theory_framing_of_first_published_brief(self):
        # First run, arXiv:2611.41036v1: its Fig. 3 is a calculated spatial map.
        title = "Dissipation fingerprints of chiral topological superconductors"
        self.paper["title"] = title
        self.paper["evidence"][0]["text"] = (
            "A half-quantized electrical conductance plateau alone does not distinguish the relevant phases.")
        bad = [
            ("title", "空间分辨的能量耗散作为拓扑超导体的指纹", "指纹"),
            ("title", "静态涡旋改变拓扑超导体边缘的耗散分布", "手性"),
            ("result", "通过扫描涡旋分布的器件，研究发现远离涡旋的区域几乎检测不到耗散。", "实测依据"),
            ("background", "半量子化电导率 plateau 本身并不能区分这两种可能的超导相。", "电导"),
            ("background", "半量子化电导率平台本身并不能区分这两种可能的超导相。", "电导"),
        ]
        for key, wording, err in bad:
            with self.subTest(key=key, wording=wording):
                part, field = (self.draft, key) if key == "title" else (self.draft[key], "text")
                previous = part[field]
                part[field] = wording
                with self.assertRaisesRegex(editor.Rejected, err):
                    self.render()
                part[field] = previous

    def test_theory_requires_visible_basis_and_a_computational_method(self):
        self.draft["title"] = "层间距增大时剪切模频率降低"
        self.draft["summary"] = "作者比较了两种层状结构。在相同压力下，层间距增大伴随剪切模频率降低。"
        with self.assertRaisesRegex(editor.Rejected, "理论性质"):
            self.render()
        self.draft["summary"] = "计算表明层间距增大时剪切模的频率降低，作者比较了相同压力下的两种结构。"
        self.draft["background"]["text"] = "前人曾在样品上实测到层间振动，但层间距的影响仍不清楚。"
        self.assertIn("前人", self.render())
        self.draft["method"]["text"] = "研究者比较了两种结构中层间距与剪切模频率的对应关系。"
        with self.assertRaisesRegex(editor.Rejected, "求解"):
            self.render()

    def test_misclassification_cannot_bypass_modality_gate(self):
        self.draft["category"] = "实验进展"
        with self.assertRaisesRegex(editor.Rejected, "不属于实验进展"):
            self.render(basis="计算或推导")
