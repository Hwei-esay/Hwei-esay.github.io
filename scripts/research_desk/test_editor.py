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
        draft[key] = {"id":"E"+str(i+1), "quote":texts[i], "text":s}
    return p, draft


class EditorTests(TestCase):
    def setUp(self):
        self.paper, self.draft = fixture()

    def render(self, verdict="通过"):
        def complete(messages, schema):
            if schema is editor.REVIEW:
                self.assertIn("passage", messages[1]["content"])
                return json.dumps({"verdict":verdict})
            return json.dumps(self.draft)
        return editor.generate_brief(self.paper, complete)

    def test_native_article(self):
        md = self.render()
        for term in ('slug: "arxiv-2401-10101"', 'arxiv_id: "2401.10101"', 'generator: "research-desk-daily"',
                     'digest_date: "2024-01-20"', 'published: "2024-01-18"', "## 摘要",
                     "## 研究背景", "## 研究内容", "## 结果分析", "自动编写", self.paper["record_url"]):
            self.assertIn(term, md)
        self.assertEqual(md.count("[原文依据](https://arxiv.org/html/2401.10101v2#"), 3)
        self.assertNotIn(self.draft["result"]["quote"], md)
        self.paper["journal_ref"]="Unknown Journal 4 (2023)"
        self.assertIn('journal: "arXiv 作者稿"', self.render())

    def test_invented_number_or_mismatched_unit(self):
        for t in ("8 THz", "5 GHz", "−5 THz"):
            with self.subTest(t=t), self.assertRaises(editor.Rejected):
                self.draft["result"]["text"]="作者计算得到较大层间距下的剪切模频率为 "+t+"。"
                self.render()

    def test_quote_must_be_in_the_corresponding_passage(self):
        self.draft['result']['quote']=self.draft['background']['quote']
        with self.assertRaisesRegex(editor.Rejected,"逐字复制"):
            self.render()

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
            if schema is editor.DRAFT:
                self.assertIn('revision',messages[-1]['content'])
                return json.dumps(self.draft)
            return '{"verdict":"通过"}'
        self.assertIn("## 结果分析",editor.generate_brief(self.paper,complete))
        self.assertEqual(attempts,[editor.DRAFT,editor.DRAFT,editor.REVIEW])
        with patch.object(editor,"build_opener") as op:
            op.return_value.open.side_effect=OSError("service unavailable")
            with self.assertRaisesRegex(RuntimeError,"推理服务"):
                editor.generate_brief(self.paper,editor.make_client())
            self.assertEqual(op.return_value.open.call_count,1)

    def test_distinct_methods_and_results(self):
        self.draft["method"] = self.draft["result"]
        with self.assertRaisesRegex(editor.Rejected,"不同"):
            self.render()
