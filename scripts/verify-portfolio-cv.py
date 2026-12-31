#!/usr/bin/env python3
"""Read-only portfolio publication alignment check; never rewrites the CV."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

from pypdf import PdfReader

BASE = "https://manazafzal.com.au/"
FILES = {
    "homepage": ("/", "homepage.html"),
    "lab": ("/lab/", "lab.html"),
    "evidence": ("/evidence/", "evidence.html"),
    "cv": ("/cv/", "cv.html"),
    "pdf": ("/cv/Manaz-Afzal-CV.pdf", "cv-Manaz-Afzal-CV.pdf"),
}
CV_PDF = FILES["pdf"][0]
LIMIT = 4 * 1024 * 1024
# The existing reviewed CV is intentionally a selection, not the whole catalogue.
SELECTED = {
    "DataChronos", "Decision Register", "Agent Gateway", "Incident Atlas", "Release Gate",
}
CONTACT = {"manazafzal.com.au", "linkedin.com/in/manazafzal", "github.com/manazafzal"}


class Publication(HTMLParser):
    def __init__(self, data: bytes, url: str):
        super().__init__()
        self.ids: set[str] = set()
        self.links: set[str] = set()
        self.parts: list[str] = []
        self.url = url
        self.feed(data.decode("utf-8"))

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if fields.get("id"):
            self.ids.add(fields["id"])
        if tag == "a" and fields.get("href"):
            self.links.add(urljoin(self.url, fields["href"]))

    def handle_data(self, data):
        self.parts.append(data)

    @property
    def text(self):
        return " ".join(self.parts)


def link_key(url):
    if url.startswith("mailto:"):
        return None
    p = urlsplit(url)
    host = (p.hostname or "").removeprefix("www.")
    if p.scheme != "https" or not host:
        return None
    return host + p.path.rstrip("/") + (f"#{p.fragment}" if p.fragment else "")


def normalize(text):
    return re.sub(r"\s+", " ", text).casefold()


def pdf_data(raw):
    reader = PdfReader(io.BytesIO(raw), strict=True)
    uris = set()
    for page in reader.pages:
        for ref in page.get("/Annots", []):
            action = ref.get_object().get("/A", {})
            if action.get("/URI"):
                uri = link_key(str(action["/URI"]))
                if uri:
                    uris.add(uri)
    return len(reader.pages), "\n".join(page.extract_text() for page in reader.pages), uris


def verify(manifest, blobs):
    results = []
    def check(name, condition):
        results.append({"check": name, "status": "PASS" if condition else "FAIL"})

    pages = {
        key: Publication(blobs[key], urljoin(BASE, path))
        for key, (path, _) in FILES.items() if key != "pdf"
    }
    featured = manifest["featured"]
    studies = manifest["studies"]
    names = [item["name"] for item in featured]
    study_names = [item["name"] for item in studies]
    check("featured and supporting catalogue cardinality", len(names) == 6 and len(study_names) == 8
          and len(set(names + study_names)) == 14)
    check("historical featured count", sum(item["cases"] for item in featured) == 7940)
    for item in featured:
        url = urljoin(BASE, item["path"])
        home_paths = {link.split("#", 1)[0] for link in pages["homepage"].links}
        check(f"homepage: {item['name']}", item["anchor"] in pages["homepage"].ids
              and normalize(item["name"]) in normalize(pages["homepage"].text)
              and url in home_paths)
        check(f"evidence: {item['name']}", normalize(item["name"]) in normalize(pages["evidence"].text)
              and url in {link.split("#", 1)[0] for link in pages["evidence"].links})
    for item in studies:
        check(f"lab: {item['name']}", normalize(item["name"]) in normalize(pages["lab"].text)
              and urljoin(BASE, item["path"]) in pages["lab"].links)
    pdf_url = urljoin(BASE, CV_PDF)
    cv_urls = {link for key in ("homepage", "cv") for link in pages[key].links
               if urlsplit(link).path.casefold().endswith(".pdf")}
    check("single canonical CV PDF", cv_urls == {pdf_url})
    check("CV linked from both publication surfaces",
          all(pdf_url in pages[key].links for key in ("homepage", "cv")))
    count, pdf_text, pdf_links = pdf_data(blobs["pdf"])
    web_links = {link_key(link) for link in pages["cv"].links}
    check("CV has three pages", count == 3)
    check("printed and clickable portfolio/LinkedIn/GitHub URLs",
          CONTACT <= pdf_links and CONTACT <= web_links
          and all(url in normalize(pdf_text) for url in CONTACT))
    check("CV project selection agrees across formats and catalogue",
          SELECTED <= set(names)
          and {n for n in names if normalize(n) in normalize(pdf_text)} == SELECTED
          and {n for n in names if normalize(n) in normalize(pages["cv"].text)} == SELECTED)
    # Project links must correspond in both formats; permit canonical host/trailing slash.
    project_links = {url for url in pdf_links if url not in CONTACT}
    check("CV project destinations synchronised", len(project_links) == len(SELECTED) and project_links <= web_links)
    return {"schema": 1, "checks": results, "pass": sum(r["status"] == "PASS" for r in results),
            "fail": sum(r["status"] == "FAIL" for r in results),
            "cv_sha256": hashlib.sha256(blobs["pdf"]).hexdigest(),
            "scope": "Publication structure and approved selective CV alignment; not claim revalidation."}


def fetch(path):
    request = Request(urljoin(BASE, path), headers={"User-Agent": "PortfolioPublicationCheck/1.0"})
    with urlopen(request, timeout=25) as response:
        if response.status != 200 or urlsplit(response.geturl()).hostname != urlsplit(BASE).hostname:
            raise ValueError("unexpected publication response")
        content = response.read(LIMIT + 1)
        if len(content) > LIMIT:
            raise ValueError("publication exceeds size limit")
        return content


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot-dir", type=Path, help="Verify preserved local response bodies instead of live")
    parser.add_argument("--manifest", type=Path, default=Path(__file__).resolve().parents[1]/"site-manifest.json")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    try:
        manifest = json.loads(args.manifest.read_text())
        blobs = {key: (args.snapshot_dir / file).read_bytes() if args.snapshot_dir else fetch(path)
                 for key, (path, file) in FILES.items()}
        report = verify(manifest, blobs)
    except Exception as error:
        # Do not leak raw personal CV contents, URLs with credentials, or stack traces into CI.
        report = {"schema": 1, "pass": 0, "fail": 1, "error_type": type(error).__name__}
    report["mode"] = "snapshot" if args.snapshot_dir else "live"
    result = json.dumps(report, indent=2, sort_keys=True) + "\n"
    if args.output:
        args.output.write_text(result)
    print(result, end="")
    return 1 if report["fail"] else 0


if __name__ == "__main__":
    sys.exit(main())
