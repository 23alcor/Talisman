import hashlib
import sqlite3
import unittest

from context import ContextIndex


def note(path, title, body):
    return {"path": path, "title": title, "body": body, "hash": hashlib.sha256(body.encode()).hexdigest(), "updated_at": "2026-11-27T10:00"}


def fixture():
    return [
        note("Projects/Portfolio/Portfolio.md", "Portfolio", "---\ntype: project\n---\nPersonal website. [[Palette]]"),
        note("Projects/Portfolio/Palette.md", "Palette", "Current website background is ivory #F4F0E8."),
        note("Projects/Batcave/Batcave.md", "Batcave", "---\ntype: project\n---\nDashboard website. [[Dashboard palette]]"),
        note("Projects/Batcave/Palette.md", "Dashboard palette", "Dashboard background is charcoal #18181B."),
        note("Sessions/Session.md", "Session", '---\nproject: "[[Portfolio]]"\n---\nUse Fraunces for headlines.'),
    ]


class Tests(unittest.TestCase):
    def setUp(self):
        self.cache = sqlite3.connect(":memory:")
        self.index = ContextIndex(self.cache)
        self.notes = fixture()
        self.index.update(self.notes, "revision1")

    def tearDown(self):
        self.index.db.close()
        self.cache.close()

    def test_scope_before_search_limit_and_exact_project_membership(self):
        self.notes += [note(f"Archive/{i}.md", f"Archive {i}", "Website background background background.") for i in range(1000)]
        self.index.update(self.notes, "revision2")
        results = self.index.search("website background", ["Projects/Portfolio/Portfolio.md"])
        self.assertIn("Projects/Portfolio/Palette.md", results)
        self.assertNotIn("Projects/Batcave/Palette.md", results)
        self.assertIn("Sessions/Session.md", self.index.scoped(["Projects/Portfolio/Portfolio.md"]))

    def test_unknown_tags_and_ambiguous_untagged_projects(self):
        def no_model(*args):
            self.fail("invalid tags do not need inference")
        self.assertEqual(self.index.context({"query": "color", "tag": "Unknown"}, no_model)["status"], "invalid_tag")
        def route(*args):
            return {"hubs": ["h0", "h1"], "terms": "website background"}
        result = self.index.context({"query": "What background does my website use?"}, route)
        self.assertEqual(result["status"], "ambiguous")
        self.assertEqual(len(result["choices"]), 2)

    def test_a_hub_in_a_shared_folder_does_not_claim_other_projects(self):
        self.notes.append(note("Projects/Career.md", "Career", "---\ntype: area\n---\nJob search and interviews."))
        self.index.update(self.notes, "revision2")
        self.assertNotIn("Projects/Portfolio/Palette.md", self.index.scoped(["Projects/Career.md"]))
        self.assertIn("Projects/Portfolio/Palette.md", self.index.scoped(["Projects/Portfolio/Portfolio.md"]))

    def test_model_cannot_invent_nodes_or_source_text(self):
        def unknown(*args):
            return {"status": "found", "nodes": ["made-up"]}
        with self.assertRaises(ValueError):
            self.index.context({"query": "background", "tag": "Portfolio"}, unknown)
        def select(system, data, budget):
            return {"status": "found", "nodes": [next(i for i, n in data["notes"].items() if "ivory" in n["text"])]}
        result = self.index.context({"query": "background", "tag": "Portfolio"}, select)
        source = result["sources"][0]
        self.assertIn(source["excerpt"], self.index.notes[source["path"]]["body"])
        self.assertEqual(result["cursor"], source["path"])
        self.assertEqual(result["tag"], "Projects/Portfolio/Portfolio.md")

    def test_only_affected_hub_is_invalidated_and_reads_do_not_modify_source_dates(self):
        calls = []
        def summarize(system, data, budget):
            calls.append(data["project"])
            return {"description": "Design and development topics"}
        while self.index.refresh_one(summarize):
            pass
        self.assertEqual(len(calls), 2)
        self.notes[1] = note(self.notes[1]["path"], "Palette", "Current website background is sage.")
        self.index.update(self.notes, "revision2")
        while self.index.refresh_one(summarize):
            pass
        self.assertEqual(calls[-1], "Portfolio")
        self.assertEqual(len(calls), 3)
        self.assertFalse(any(d["stale"] for d in self.index.directory()))


if __name__ == "__main__":
    unittest.main()
