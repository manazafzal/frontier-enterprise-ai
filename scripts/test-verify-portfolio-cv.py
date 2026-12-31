"""Offline structural regressions for the public publication alignment checker."""
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

DIR = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("publication", DIR / "verify-portfolio-cv.py")
assert spec and spec.loader
publication = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publication)
MANIFEST = json.loads((DIR.parent / "site-manifest.json").read_text())


def html(body):
    return f"<html><body>{body}</body></html>".encode()


def page_links(entries, ids=False):
    return "".join(
        f'<section id="{e.get("anchor", e["id"])}"><a href="{e["path"]}">{e["name"]}</a></section>'
        if ids else f'<a href="{e["path"]}">{e["name"]}</a>'
        for e in entries
    )


class AlignmentTest(unittest.TestCase):
    def setUp(self):
        self.contacts = set(publication.CONTACT)
        self.project_links = {f"manazafzal.com.au/project/{i}" for i in range(5)}
        self.project_links.remove("manazafzal.com.au/project/4")
        self.project_links.add("manazafzal.com.au#chronicle")
        self.pdf_text = " ".join(sorted(publication.SELECTED | self.contacts))
        cv_links = "".join(f'<a href="https://{u}">{u}</a>' for u in sorted(self.contacts | self.project_links))
        pdf = f'<a href="{publication.CV_PDF}">CV</a>'
        self.blobs = {
            "homepage": html(page_links(MANIFEST["featured"], ids=True) + pdf),
            "lab": html(page_links(MANIFEST["studies"])),
            "evidence": html(page_links(MANIFEST["featured"])),
            "cv": html(self.pdf_text + cv_links + pdf),
            "pdf": b"test-pdf",  # Extractor is mocked; real PDFs are exercised by the live command.
        }

    def report(self, *, count=3, pdf_links=None, pdf_text=None):
        if pdf_links is None:
            pdf_links = self.contacts | self.project_links
        if pdf_text is None:
            pdf_text = self.pdf_text
        with patch.object(publication, "pdf_data", return_value=(count, pdf_text, pdf_links)):
            return publication.verify(MANIFEST, self.blobs)

    def test_aligned(self):
        self.assertEqual(self.report()["fail"], 0)

    def test_second_cv(self):
        self.blobs["homepage"] += b'<a href="/cv/another.pdf">Other CV</a>'
        self.assertGreater(self.report()["fail"], 0)

    def test_missing_project(self):
        self.blobs["lab"] = html("Incomplete")
        self.assertEqual(self.report()["fail"], 8)

    def test_unlinked_pdf(self):
        self.assertGreater(self.report(pdf_links=set())["fail"], 0)

    def test_wrong_page_count(self):
        self.assertGreater(self.report(count=4)["fail"], 0)

    def test_incorrect_selected_projects(self):
        self.assertGreater(self.report(pdf_text="ProofWeave")["fail"], 0)

    def test_anchor_fragment_is_not_discarded(self):
        self.assertEqual(publication.link_key("https://manazafzal.com.au/#chronicle"), "manazafzal.com.au#chronicle")
        missing = (self.contacts | self.project_links) - {"manazafzal.com.au#chronicle"}
        self.assertGreater(self.report(pdf_links=missing)["fail"], 0)


if __name__ == "__main__":
    unittest.main()
